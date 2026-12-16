// Dynamic device media scanner with a lightweight change watcher.
//
// Priority order:
//   1. Native Android (Capacitor) — walk standard MediaStore-visible
//      directories on the device (DCIM, Pictures, Movies, Download) using
//      @capacitor/filesystem. Files are exposed to the WebView through
//      Capacitor.convertFileSrc() so <img>/<video> can display them without
//      copying bytes.
//   2. Chromium desktop / dev preview — File System Access API.
//   3. Other browsers — <input webkitdirectory> fallback.
//
// Everything is 100% local: no file bytes ever leave the device.

import { useStableStoreSelector } from "./store-selector";
import { notifyStoreListeners } from "./store-notify";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { dropThumbnails } from "./thumbnails";
import { processInBatches } from "./scan-batching";
import { decodeBase64BlobInBatches } from "./base64-batching";
import { createNativeMediaChunkRead, NATIVE_MEDIA_CHUNK_BYTES } from "./native-media-chunks";
import { groupMediaItems, groupMediaItemsInBatches } from "./media-grouping";
import { createRemovalMatcher } from "./media-removal-match";
import { normalizeNativeMedia, createNativeMediaDeduplicator, publicMediaRowKey } from "./native-media-normalize";
import { classifyNativeRows } from "./native-scan-status";
import { reconcileNativeAlbumsInBatches } from "./native-media-reconcile";
import { mayStartDeferredScan } from "./foreground-scan-policy";
import { createBoundedSnapshotReader } from "./single-flight-refresh";
import { collectNativeMediaPages, createBoundedMediaPageReader } from "./native-media-pages";
import { createPublicMediaPullReader } from "./public-media-pull";

const pullPublicMedia = createPublicMediaPullReader(async (request) =>
  (await import("./native-vault")).SecureVault.readPublicMediaPage(request),
);

export type ScannedItem = {
  id: string;
  name: string;
  kind: "image" | "video";
  file: File | null;
  url: string;
  mtime: number;
  size: number;
  path: string;
  // Present on native Android scans — points at the raw file:// URI so we
  // can lazily read bytes when the Vault or Share API needs a real File.
  nativeUri?: string;
  // MediaStore's recorded MIME is more reliable than a file extension.
  nativeMime?: string;
};
export type ScannedAlbum = {
  id: string;
  name: string;
  items: ScannedItem[];
};

type State = {
  albums: ScannedAlbum[];
  scanning: boolean;
  scanned: boolean;
  mediaPermission: "unknown" | "prompt" | "granted" | "partial" | "denied";
  nativeScanUnavailable?: boolean;
};

let state: State = { albums: [], scanning: false, scanned: false, mediaPermission: "unknown" };
// The standalone Android bundle must never invoke a browser directory
// picker just because its native platform/bridge is temporarily unavailable.
const androidBuild = import.meta.env.VITE_CAPACITOR_BUILD === "1";
let mediaRequestedAutomatically = false;
// One OS dialog is one transaction, even if a gallery scan and a user
// tap request access concurrently. Never interpret a busy dialog as a result.
let activePermissionRequest: Promise<{ state: string }> | null = null;
function requestNativeMediaAccess(reselect = false): Promise<{ state: string }> {
  if (activePermissionRequest) return activePermissionRequest;
  const task = (async () => {
    const { SecureVault } = await import("./native-vault");
    if (typeof document !== "undefined" && document.visibilityState === "hidden")
      throw new Error("Media permission activity unavailable");
    return SecureVault.requestMediaPermission(reselect ? { reselect: true } : undefined);
  })();
  activePermissionRequest = task;
  const release = () => { if (activePermissionRequest === task) activePermissionRequest = null; };
  void task.then(release, release);
  return task;
}
let mediaAccessVersion = 0;
// A confirmed deletion invalidates any older MediaStore query, independently
// of the permission version (which is also used during permission prompts).
let nativeIndexRevision = 0;
let mediaAccessChanging = false;
// A formerly full grant can also narrow in Android Settings while hidden.
let mediaAccessNeedsRefresh = false;
const isMediaPermissionState = (value: unknown): value is Exclude<State["mediaPermission"], "unknown"> =>
  value === "granted" || value === "partial" || value === "denied" || value === "prompt";
let listeners: (() => void)[] = [];
const emit = () => notifyStoreListeners(listeners);
const set = (s: Partial<State>) => { state = { ...state, ...s }; emit(); };

const IMG = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i;
const VID = /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i;

export function guessMimeFromName(name: string): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
    webp: "image/webp", heic: "image/heic", heif: "image/heif", avif: "image/avif",
    bmp: "image/bmp",
    mp4: "video/mp4", mov: "video/quicktime", m4v: "video/x-m4v",
    webm: "video/webm", mkv: "video/x-matroska", "3gp": "video/3gpp",
    avi: "video/x-msvideo",
  };
  return map[ext] ?? "application/octet-stream";
}
/** Prefer the real Android MediaStore type when it is meaningful.
 * The extension remains the fallback for missing or generic MIME. */
export function mediaMime(item: Pick<ScannedItem, "name" | "nativeMime">): string {
  const reported = item.nativeMime?.trim().toLowerCase() ?? "";
  return reported && reported !== "application/octet-stream"
    ? reported : guessMimeFromName(item.name);
}

const guessMime = guessMimeFromName;

/** MediaStore providers sometimes omit MIME; keep known photo/video files
 * available by their extension without accepting unknown binary formats. */
export function inferNativeMediaKind(mime: string | null | undefined, name: string): ScannedItem["kind"] | null {
  const mimeValue = mime?.trim().toLowerCase() ?? "";
  if (mimeValue.startsWith("image/")) return "image";
  if (mimeValue.startsWith("video/")) return "video";
  // Explicitly reported documents are not photos even if an OEM gives
  // them an incorrect .jpg display name.
  if (mimeValue && mimeValue !== "application/octet-stream") return null;
  if (IMG.test(name)) return "image";
  if (VID.test(name)) return "video";
  return null;
}

/**
 * Lazily materialise a native-scanned item into a real File object.
 * Never retain a large decoded video in gallery album state: after a share
 * or encrypted import, caching the whole media file can keep hundreds of MB
 * alive indefinitely. Small photos remain cached for convenient reuse.
 */
// Share and Safe import may request the SAME native video at the same time.
// One in-flight read/decode per item avoids duplicate full-size base64 copies
// in the WebView. The promise is discarded after completion or failure;
// large decoded Files are never kept alive by this map.
const materializing = new WeakMap<ScannedItem, { accessVersion: number; task: Promise<File> }>();
// Limit complete native read/decode operations, not merely cached results.
// The bridge returns full base64 payloads, so parallel large reads otherwise
// multiply peak memory even if no File is retained in the cache.
// Large or unknown-size reads reserve the entire two-unit budget. Even
// one complete native base64 response can be large; do not overlap two
// large responses or let small reads continually bypass a waiting video.
const LARGE_NATIVE_READ_BYTES = 32 * 1024 * 1024;
let activeMaterializations = 0;
type MaterializationWaiter = { weight: number; resume: () => void };
const materializationQueue: MaterializationWaiter[] = [];
function drainMaterializationQueue() {
  while (materializationQueue.length > 0) {
    const next = materializationQueue[0];
    if (activeMaterializations + next.weight > 2) return;
    materializationQueue.shift();
    activeMaterializations += next.weight;
    next.resume();
  }
}
async function withNativeMaterialization<T>(size: number, work: () => Promise<T>): Promise<T> {
  const weight = !Number.isFinite(size) || size <= 0 || size >= LARGE_NATIVE_READ_BYTES ? 2 : 1;
  if (materializationQueue.length > 0 || activeMaterializations + weight > 2) {
    if (materializationQueue.length >= 16) throw new Error("Media reader busy");
    await new Promise<void>((resolve, reject) => {
      const waiter: MaterializationWaiter = {
        weight,
        resume: () => { clearTimeout(timer); resolve(); },
      };
      const timer = setTimeout(() => {
        const index = materializationQueue.indexOf(waiter);
        if (index >= 0) materializationQueue.splice(index, 1);
        reject(new Error("Media reader busy"));
        // Expiration of a heavy head waiter may unblock a smaller one.
        drainMaterializationQueue();
      }, 60_000);
      materializationQueue.push(waiter);
    });
  } else activeMaterializations += weight;
  try { return await work(); }
  finally {
    activeMaterializations -= weight;
    drainMaterializationQueue();
  }
}
const cachedNativeFiles = new Map<ScannedItem, number>();
const invalidatedNativeFiles = new WeakSet<ScannedItem>();
const MAX_NATIVE_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_NATIVE_CACHE_ITEMS = 32;
let cachedNativeBytes = 0;

function releaseNativeFile(item: ScannedItem) {
  const bytes = cachedNativeFiles.get(item);
  if (bytes !== undefined) {
    cachedNativeBytes -= bytes;
    cachedNativeFiles.delete(item);
    item.file = null;
  }
}

function invalidateNativeFile(item: ScannedItem) {
  if (!item.nativeUri) return;
  invalidatedNativeFiles.add(item);
  releaseNativeFile(item);
  item.file = null;
}

function retainNativeFile(item: ScannedItem, file: File) {
  if (invalidatedNativeFiles.has(item)) return;
  releaseNativeFile(item);
  item.file = file;
  cachedNativeFiles.set(item, file.size);
  cachedNativeBytes += file.size;
  while (cachedNativeBytes > MAX_NATIVE_CACHE_BYTES ||
         cachedNativeFiles.size > MAX_NATIVE_CACHE_ITEMS) {
    const oldest = cachedNativeFiles.keys().next().value;
    if (!oldest) break;
    releaseNativeFile(oldest);
  }
}

export async function materializeFile(item: ScannedItem, options?: { fresh?: boolean; assertCurrent?: () => void }): Promise<File> {
  const fresh = options?.fresh === true && !!item.nativeUri;
  let readExpired = false;
  const readAccessVersion = mediaAccessVersion;
  // A caller-specific Safe session must never cancel a shared preview read.
  const assertCurrent = () => {
    if (readExpired) throw new Error("Media read timed out");
    if (invalidatedNativeFiles.has(item)) throw new Error("Media no longer available");
    if (item.nativeUri && ((androidBuild && !Capacitor.isNativePlatform()) ||
        (typeof document !== "undefined" && document.visibilityState === "hidden") ||
        mediaAccessChanging || mediaAccessNeedsRefresh || readAccessVersion !== mediaAccessVersion))
      throw new Error("Media access changed");
    if (fresh) options?.assertCurrent?.();
  };
  assertCurrent();
  if (item.file && !fresh) {
    const bytes = cachedNativeFiles.get(item);
    if (bytes !== undefined) {
      cachedNativeFiles.delete(item);
      cachedNativeFiles.set(item, bytes);
    }
    return item.file;
  }
  const pending = materializing.get(item);
  if (pending && !fresh && pending.accessVersion === readAccessVersion) return pending.task;
  if (!item.nativeUri) {
    throw new Error("Cannot read this file — no native URI available");
  }
  let rejectDeadline!: (error: Error) => void;
  const deadline = new Promise<never>((_resolve, reject) => { rejectDeadline = reject; });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retireChunks: ((error: unknown) => void) | undefined;
  const physical = withNativeMaterialization(item.size, async (): Promise<File> => {
  // Queued work may have lost permission or its Safe session before admission.
  assertCurrent();
  // Start the logical deadline only after admission. Large/unknown media
  // get more time; a late response cannot decode, cache or authorize a move.
  // The physical slot is retained until the real operation settles.
  const readLimit = item.size > 0 && Number.isFinite(item.size)
    ? Math.min(600_000, 120_000 + Math.floor(item.size / (1024 * 1024)) * 1000)
    : 600_000;
  timer = setTimeout(() => {
    readExpired = true;
    const error = new Error("Media read timed out");
    retireChunks?.(error);
    rejectDeadline(error);
  }, readLimit);
  const expectedSize = fresh && item.size > 0 ? item.size : undefined;
  let bytes: Blob;
  // Shipped Android uses one opened provider stream and explicit bounded
  // replies. Never fall back to an unbounded read after a failed page.
  const large = !Number.isFinite(item.size) || item.size <= 0 || item.size >= LARGE_NATIVE_READ_BYTES;
  if (androidBuild && large) {
    bytes = await pullPublicMedia(item.nativeUri!, expectedSize, assertCurrent);
  } else if (large && typeof Filesystem.readFileInChunks === "function") {
    const stream = createNativeMediaChunkRead(
      callback => Filesystem.readFileInChunks({path: item.nativeUri!, chunkSize: NATIVE_MEDIA_CHUNK_BYTES}, callback),
      assertCurrent, expectedSize,
    );
    retireChunks = stream.retire;
    try { bytes = await stream.task; }
    finally { retireChunks = undefined; }
  } else {
    const res = await Filesystem.readFile({ path: item.nativeUri! });
    assertCurrent();
    const payload: unknown = res.data;
    if (typeof payload !== "string" && !(payload instanceof Blob))
      throw new Error("Invalid Android media data");
    if (fresh && payload instanceof Blob &&
        (payload.size === 0 || (expectedSize !== undefined && payload.size !== expectedSize)))
      throw new Error("Media changed or incomplete read");
    bytes = typeof payload === "string"
      ? await decodeBase64BlobInBatches(payload, 256 * 1024, assertCurrent, expectedSize) : payload;
  }
  assertCurrent();
  const file = new File([bytes], item.name, { type: mediaMime(item), lastModified: item.mtime });
  // A destructive Safe move requires a fresh, complete source read. If
  // MediaStore reports a known size and the provider returns different
  // bytes, refuse the move rather than encrypting a truncated replacement.
  // Unknown metadata size remains supported, but never move empty media.
  if (fresh && (file.size === 0 || (item.size > 0 && file.size !== item.size)))
    throw new Error("Media changed or incomplete read");
  // Unknown-sized and large native media are deliberately NOT cached.
  // This does not remove the current File from its caller; it just releases
  // the gallery's long-lived reference once the operation finishes.
  const MAX_CACHED_MEDIA_BYTES = 8 * 1024 * 1024;
  // Preview reads may tolerate provider size changes, but such bytes
  // must not become a durable cache entry for an older metadata revision.
  if (!fresh && item.size > 0 && file.size === item.size &&
      file.size <= MAX_CACHED_MEDIA_BYTES) {
    retainNativeFile(item, file);
  }
  return file;
  });
  const task = Promise.race([physical, deadline]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
  // A Safe move must read the original row without reusing a cached preview.
  // A cloned row would evade permission invalidation and LRU cleanup.
  if (fresh) return task;
  materializing.set(item, { accessVersion: readAccessVersion, task });
  try {
    return await task;
  } finally {
    // Failed reads must be retryable, and completed large videos must not
    // remain referenced by a settled promise in long-lived gallery state.
    if (materializing.get(item)?.task === task) materializing.delete(item);
  }
}

// Retained handle for event-driven re-scan (native OS MediaStore observer analog).
let watchedHandle: FileSystemDirectoryHandle | null = null;
let fsObserver: { disconnect(): void } | null = null;
let listenersAttached = false;
let rescanInFlight = false;
let rescanQueued = false;

function albumKey(path: string): string {
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return parts[parts.length - 1] || parts[0] || "Root";
}

function toItem(file: File, path: string): ScannedItem | null {
  const isImg = IMG.test(file.name);
  const isVid = VID.test(file.name);
  if (!isImg && !isVid) return null;
  return {
    id: `${path}:${file.size}:${file.lastModified}`,
    name: file.name,
    kind: isVid ? "video" : "image",
    file,
    url: URL.createObjectURL(file),
    mtime: file.lastModified,
    size: file.size,
    path,
  };
}


function revokeObjectUrls(items: readonly ScannedItem[]) {
  // Only browser-created blob: URLs hold native resources. Never revoke
  // a capacitor:// or file:// URI belonging to the actual Android gallery.
  for (const item of items) {
    if (item.url.startsWith("blob:")) URL.revokeObjectURL(item.url);
  }
}
function revokeAll() {
  for (const album of state.albums) revokeObjectUrls(album.items);
}

/** Drop only the thumbnails no longer present in the NEXT album list. */
function dropRemovedThumbnails(nextAlbums: readonly ScannedAlbum[]) {
  // Avoid allocating a flattened array and a temporary tuple per photo.
  const next = new Map<string, ScannedItem>();
  for (const album of nextAlbums)
    for (const item of album.items) next.set(item.id, item);
  const removed: string[] = [];
  for (const album of state.albums) {
    for (const item of album.items) {
      const replacement = next.get(item.id);
      if (!replacement || (item.nativeUri && replacement !== item)) {
        invalidateNativeFile(item);
        removed.push(item.id);
      }
    }
  }
  dropThumbnails(removed);
}

async function walkDir(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  out: { item: ScannedItem; path: string }[],
): Promise<boolean> {
  let complete = true;
  const entries = (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries();
  for await (const [name, handle] of entries) {
    const path = `${prefix}/${name}`;
    if (handle.kind === "file") {
      try {
        const f = await (handle as FileSystemFileHandle).getFile();
        const item = toItem(f, path);
        if (item) out.push({ item, path });
      } catch {
        // An unreadable supported file is not proof that it was deleted.
        if (IMG.test(name) || VID.test(name)) complete = false;
      }
    } else if (handle.kind === "directory") {
      await new Promise((r) => setTimeout(r, 0));
      if (!await walkDir(handle as FileSystemDirectoryHandle, path, out)) complete = false;
    }
  }
  return complete;
}

async function rescanHandle(handle: FileSystemDirectoryHandle) {
  if (rescanInFlight) { rescanQueued = true; return; }
  rescanInFlight = true;
  const collected: { item: ScannedItem; path: string }[] = [];
  let adopted = false;
  try {
    const complete = await walkDir(handle, handle.name, collected);
    // An older folder observer can finish after the user has replaced the
    // directory grant. Its results must never overwrite the newer gallery.
    // A partial walk is not an authoritative deletion snapshot. Keep the
    // existing view and its URLs; retry on the next normal watcher event.
    if (watchedHandle !== handle || !complete) return;
    const nextIds = new Set(collected.map((c) => c.item.id));
    const currentIds = new Set(state.albums.flatMap((a) => a.items.map((i) => i.id)));
    const changed =
      nextIds.size !== currentIds.size ||
      [...nextIds].some((id) => !currentIds.has(id));
    if (changed) {
      // Reusing unchanged items also reuses their live blob: URLs. Revoking
      // every displayed URL on each new photo used to break an OPEN viewer
      // and force all existing thumbnails to reload unnecessarily.
      const previous = new Map(state.albums.flatMap(album =>
        album.items.map(item => [item.id, item] as const)));
      for (const entry of collected) {
        const old = previous.get(entry.item.id);
        if (!old || old.path !== entry.item.path) continue;
        // A fresh scan generated a temporary URL, but the original still
        // points to the same file revision and is used by active viewers.
        if (entry.item.url.startsWith("blob:")) URL.revokeObjectURL(entry.item.url);
        entry.item = old;
      }
      const nextAlbums = groupMediaItems(collected);
      const retainedUrls = new Set(collected.map(entry => entry.item.url));
      // Only URLs which have actually disappeared may be revoked.
      for (const old of previous.values()) {
        if (old.url.startsWith("blob:") && !retainedUrls.has(old.url)) {
          URL.revokeObjectURL(old.url);
        }
      }
      adopted = true;
      dropRemovedThumbnails(nextAlbums);
      set({ albums: nextAlbums, scanned: true });
    }
  } catch {
    // An interrupted directory traversal is not necessarily a revoked
    // grant. Keep the watcher only when the browser confirms permission;
    // otherwise require an explicit selection instead of endless retries.
    let grantStillValid = false;
    if (watchedHandle === handle) {
      try {
        const queryable = handle as FileSystemDirectoryHandle & {
          queryPermission?: (options: { mode: "read" }) => Promise<string>;
        };
        grantStillValid = (await queryable.queryPermission?.({ mode: "read" })) === "granted";
      } catch { /* cannot establish permission */ }
    }
    if (watchedHandle === handle && !grantStillValid) {
      watchedHandle = null;
      try { fsObserver?.disconnect(); } catch { /* obsolete observer */ }
      fsObserver = null;
    }
  } finally {
    // Every unchanged scan previously leaked one Blob URL per photo on
    // focus/pageshow. Partial/failed walks leaked them too. Cleanup only
    // temporary URLs; the displayed album URLs must remain usable.
    if (!adopted) revokeObjectUrls(collected.map(({ item }) => item));
    rescanInFlight = false;
    if (rescanQueued) {
      rescanQueued = false;
      // A rejected directory permission invalidates the old handle.
      // Never queue another read of that revoked directory indefinitely.
      if (watchedHandle) void rescanHandle(watchedHandle);
    }
  }
}

// Event-driven watcher. Prefers the native FileSystemObserver API
// (Chromium 129+; Android Chromium/WebView) — the same change stream that
// backs Android's MediaStore ContentObserver in the packaged shell. Falls
// back to visibility/focus/pageshow events so re-entering the app after
// capturing a photo triggers an immediate re-scan, with NO timers.
type FSObserverRecord = { changedHandle: FileSystemHandle };
type FSObserverCtor = new (
  cb: (records: FSObserverRecord[]) => void,
) => { observe(h: FileSystemHandle, opts?: { recursive?: boolean }): Promise<void>; disconnect(): void };

function startWatch(handle: FileSystemDirectoryHandle) {
  if (fsObserver) { try { fsObserver.disconnect(); } catch { /* observer may already be disconnected */ } fsObserver = null; }
  watchedHandle = handle;

  const Ctor = (globalThis as unknown as { FileSystemObserver?: FSObserverCtor }).FileSystemObserver;
  if (Ctor) {
    try {
      const obs = new Ctor(() => {
        if (fsObserver === obs && watchedHandle === handle) void rescanHandle(handle);
      });
      fsObserver = obs;
      void obs.observe(handle, { recursive: true }).catch(() => {
        // FileSystemObserver is optional; window focus remains a fallback.
        if (fsObserver === obs) {
          fsObserver = null;
          try { obs.disconnect(); } catch { /* optional observer */ }
        }
      });
    } catch {
      fsObserver = null;
    }
  }

  if (!listenersAttached && typeof window !== "undefined") {
    listenersAttached = true;
    const trigger = () => {
      if (document.visibilityState !== "visible") return;
      if (watchedHandle) void rescanHandle(watchedHandle);
    };
    document.addEventListener("visibilitychange", trigger);
    window.addEventListener("focus", trigger);
    window.addEventListener("pageshow", trigger);
  }
}

async function scanWithPicker(): Promise<boolean> {
  const anyWin = window as unknown as {
    showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
  };
  if (!anyWin.showDirectoryPicker) return false;
  let root: FileSystemDirectoryHandle;
  try {
    root = await anyWin.showDirectoryPicker();
  } catch {
    return true;
  }
  set({ scanning: true });
  const collected: { item: ScannedItem; path: string }[] = [];
  let published = false;
  try {
    const complete = await walkDir(root, root.name, collected);
    if (!complete) {
      // A first partial selection is not an authoritative library either.
      // Retain the previous snapshot and recover on the next normal event.
      set({ scanning: false, scanned: true });
      startWatch(root);
      return true;
    }
    const nextAlbums = groupMediaItems(collected);
    dropRemovedThumbnails(nextAlbums);
    revokeAll();
    published = true;
    set({ albums: nextAlbums, scanning: false, scanned: true });
    startWatch(root);
  } catch {
    // Revoked browser folder permission cannot strand the loading spinner
    // or erase a previously displayed album.
    set({ scanning: false, scanned: true });
  } finally {
    if (!published) revokeObjectUrls(collected.map(({ item }) => item));
  }
  return true;
}

function scanWithInput(): Promise<void> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.style.display = "none";
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      const collected: { item: ScannedItem; path: string }[] = [];
      let published = false;
      try {
        if (files.length === 0) return;
        set({ scanning: true });
        await new Promise(resolve => setTimeout(resolve, 0));
        for (const f of files) {
          const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
          const item = toItem(f, path);
          if (item) collected.push({ item, path });
        }
        const nextAlbums = groupMediaItems(collected);
        dropRemovedThumbnails(nextAlbums);
        revokeAll();
        published = true;
        set({ albums: nextAlbums, scanning: false, scanned: true });
      } catch {
        set({ scanning: false, scanned: true });
      } finally {
        if (!published) revokeObjectUrls(collected.map(({ item }) => item));
        input.remove();
        resolve();
      }
    };
    input.oncancel = () => { input.remove(); resolve(); };
    try {
      document.body.appendChild(input);
      input.click();
    } catch {
      // Some restricted browser contexts reject programmatic file input
      // activation synchronously. Do not leave an orphan picker or promise.
      input.remove();
      resolve();
    }
  });
}

// ── Native (Capacitor / Android) MediaStore-style scan ────────────────
//
// The Android MediaStore is folder-oriented; competing gallery apps such
// as Google Photos, MIUI Gallery and Samsung Gallery all group content by
// the *parent folder name* of each file (Camera, Screenshots, WhatsApp
// Images, …). We mirror that behaviour by walking the standard media
// roots on external storage and keying every album by the immediate
// parent directory name.

type NativeFileEntry = { name: string; type: string; size?: number; mtime?: number; uri?: string };

const SCAN_TAG = "[GalleryScan]";

type RootReport = { root: string; ok: boolean; items: number; error?: string };
type WalkCtx = { out: { item: ScannedItem; path: string }[]; errors: string[] };

export type ScanStatus = "success" | "empty" | "permission_denied" | "unavailable";
export type ScanResult = {
  status: ScanStatus;
  albums: ScannedAlbum[];
  errors: string[];
  roots: RootReport[];
};

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Recursively lists one directory. Throws only for the root (so the caller can classify it). */
async function walkNative(path: string, ctx: WalkCtx, isRoot: boolean): Promise<void> {
  let entries: NativeFileEntry[] = [];
  try {
    const res = await Filesystem.readdir({ path, directory: Directory.ExternalStorage });
    entries = res.files as unknown as NativeFileEntry[];
  } catch (e) {
    if (isRoot) throw e;
    const msg = `${path}: ${errText(e)}`;
    ctx.errors.push(msg);
    console.debug(SCAN_TAG, "skip subfolder", msg);
    return;
  }
  for (const entry of entries) {
    const childPath = `${path}/${entry.name}`;
    if (entry.type === "directory") {
      // Skip Android system junk folders that never contain user media.
      if (entry.name.startsWith(".")) continue;
      await walkNative(childPath, ctx, false);
      continue;
    }
    const isImg = IMG.test(entry.name);
    const isVid = VID.test(entry.name);
    if (!isImg && !isVid) continue;
    let uri = entry.uri;
    if (!uri) {
      try {
        const g = await Filesystem.getUri({ path: childPath, directory: Directory.ExternalStorage });
        uri = g.uri;
      } catch (e) {
        ctx.errors.push(`${childPath}: ${errText(e)}`);
        continue;
      }
    }
    const url = Capacitor.convertFileSrc(uri);
    const item: ScannedItem = {
      id: `${childPath}:${entry.size ?? 0}:${entry.mtime ?? 0}`,
      name: entry.name,
      kind: isVid ? "video" : "image",
      file: null,
      url,
      mtime: entry.mtime ?? 0,
      size: entry.size ?? 0,
      path: childPath,
      nativeUri: uri,
    };
    ctx.out.push({ item, path: childPath });
  }
}

const isPermissionError = (m: string) => /permission|denied|EACCES|not allowed|security/i.test(m);
const isMissingError = (m: string) => /does not exist|not found|ENOENT|no such/i.test(m);

// Only read-only snapshots get a logical timeout. A permission dialog is
// a side-effecting user interaction and must not be automatically retried.
const readMediaPermission = createBoundedSnapshotReader(
  async () => (await import("./native-vault")).SecureVault.checkMediaPermission(), 5000,
);
const readMediaIndex = createBoundedSnapshotReader(
  async () => (await import("./native-vault")).SecureVault.getMediaItems(), 120_000,
);
const readMediaPage = createBoundedMediaPageReader(async (request) =>
  (await import("./native-vault")).SecureVault.getMediaPage(request),
);

/** Permission refusal and a broken native bridge are different outcomes.
 * A temporary bridge failure must not erase previously displayed albums. */
async function ensureMediaPermission(version: number): Promise<"allowed" | "denied" | "unavailable"> {
  let requestedHere = false;
  const current = () => version === mediaAccessVersion && !mediaAccessChanging;
  const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
  const applyPermission = (st: Exclude<State["mediaPermission"], "unknown">) => {
    if (((state.mediaPermission === "granted" || state.mediaPermission === "partial") &&
         st !== state.mediaPermission) || st === "denied") {
      mediaAccessNeedsRefresh = true;
      dropRemovedThumbnails([]);
      set({ albums: [], mediaPermission: st });
    } else set({ mediaPermission: st });
  };
  try {
    let st = (await readMediaPermission())?.state;
    if (!current()) return "unavailable";
    if (!visible()) { mediaAccessNeedsRefresh = true; return "unavailable"; }
    if (!isMediaPermissionState(st)) return "unavailable";
    // A confirmed loss of access is authoritative before a new dialog.
    // Never retain old previews while waiting for a new permission receipt.
    applyPermission(st);
    if (!visible()) { mediaAccessNeedsRefresh = true; return "unavailable"; }
    if (st === "prompt" && !mediaRequestedAutomatically) {
      mediaRequestedAutomatically = true;
      requestedHere = true;
      st = (await requestNativeMediaAccess())?.state as typeof st;
      if (!current()) return "unavailable";
      if (!isMediaPermissionState(st)) {
        mediaRequestedAutomatically = false;
        return "unavailable";
      }
      // Do not publish a completed permission dialog while backgrounded.
      // Its real grant will be read on the next visible scan.
      if (!visible()) { mediaAccessNeedsRefresh = true; return "unavailable"; }
      applyPermission(st);
    }
    console.info(SCAN_TAG, "media permission:", st);
    // A prompt is not denial, but a previous grant may have disappeared.
    if (st === "granted" || st === "partial") return "allowed";
    return st === "denied" ? "denied" : "unavailable";
  } catch (e) {
    // No Android permission decision was received: keep the previous
    // permission state and photos, and let the next foreground scan retry.
    if (requestedHere && current()) mediaRequestedAutomatically = false;
    console.warn(SCAN_TAG, "permission check unavailable");
    return "unavailable";
  }
}

async function runNativeScan(version: number, indexRevision: number): Promise<ScanResult> {
  const assertCurrent = () => {
    if (version !== mediaAccessVersion || mediaAccessChanging || indexRevision !== nativeIndexRevision ||
        (typeof document !== "undefined" && document.visibilityState === "hidden"))
      throw new Error("MediaStore scan superseded");
  };
  const permission = await ensureMediaPermission(version);
  if (permission === "unavailable") {
    return { status: "unavailable", albums: [], errors: ["media permission bridge unavailable"], roots: [] };
  }
  if (permission === "denied") {
    return { status: "permission_denied", albums: [], errors: ["media permission not granted"], roots: [] };
  }
  assertCurrent();
  const entries: { item: ScannedItem; path: string }[] = [];
  let invalidRows = 0;
  const acceptUri = createNativeMediaDeduplicator();
  const acceptedRows = new Map<string, ScannedItem>();
  const ambiguousRows = new Set<string>();
  const consumeRows = (rows: unknown[]) => processInBatches(rows, (raw) => {
    const media = normalizeNativeMedia(raw);
    if (!media) { invalidRows++; return; }
    const kind = inferNativeMediaKind(media.mime, media.name);
    if (!kind) return;
    // Extension-based fallback for a generic MIME must also agree with
    // the typed provider collection. Do not reserve a corrupt alias.
    if ((media.uri.includes("/images/media/") && kind !== "image") ||
        (media.uri.includes("/video/media/") && kind !== "video")) {
      invalidRows++;
      return;
    }
    // An already accepted alias needs no second bridge URL conversion.
    // Do not reserve a row before its first successful conversion.
    const rowKey = publicMediaRowKey(media.uri)!;
    if (acceptUri.has(media.uri)) {
      // Two individually valid aliases with incompatible media kinds
      // cannot safely identify one row. Do not authorize either one.
      const prior = acceptedRows.get(rowKey)!;
      // Known contradictory revisions cannot authorize cached bytes or
      // destructive operations. Missing metadata (zero) is not a conflict.
      if (prior.kind !== kind ||
          (prior.size > 0 && media.size > 0 && prior.size !== media.size) ||
          (prior.mtime > 0 && media.mtime > 0 && prior.mtime !== media.mtime)) {
        ambiguousRows.add(rowKey);
        invalidRows++;
      } else {
        // Keep the strongest evidence even if the first provider alias
        // omitted metadata; a third alias must not mask a known conflict.
        if (prior.size === 0) prior.size = media.size;
        if (prior.mtime === 0) prior.mtime = media.mtime;
        // Publish the strongest agreed revision as well as checking it.
        // Preserve the first exact provider URI and its converted URL.
        prior.id = prior.nativeUri + ":" + prior.size + ":" + prior.mtime;
      }
      return;
    }
    // A provider-specific URI conversion failure must not abort every
    // other photo in the scan. Do not reserve the ID until conversion works.
    let url: string;
    try {
      url = Capacitor.convertFileSrc(media.uri);
      if (typeof url !== "string" || !url.trim()) throw new Error("Media URL unavailable");
    } catch { invalidRows++; return; }
    if (!acceptUri(media.uri)) return;
    const folder = media.relativePath.replace(/^\/+|\/+$/g, "") || "Pictures";
    const path = folder + "/" + media.name;
    const item: ScannedItem = {
      id: media.uri + ":" + media.size + ":" + media.mtime,
      name: media.name, kind, file: null,
      url, nativeMime: media.mime,
      mtime: media.mtime, size: media.size, path, nativeUri: media.uri,
    };
    acceptedRows.set(rowKey, item);
    entries.push({ path, item });
  }, 256, assertCurrent);
  // The shipped Android bridge supports the bounded snapshot protocol.
  // Keep the existing browser/dev compatibility path; no runtime fallback
  // to an unbounded full scan if an actual Android page fails.
  const response = androidBuild
    ? await collectNativeMediaPages(readMediaPage, assertCurrent, 120_000, consumeRows)
    : await readMediaIndex();
  assertCurrent();
  // Native permission is checked before and after the provider query. An
  // explicit access change can also invalidate this entire JS operation.
  if (version !== mediaAccessVersion || mediaAccessChanging)
    return { status: "unavailable", albums: [], errors: [], roots: [] };
  // A reported access change without a valid grant is not an authoritative
  // media snapshot. Invalidate cached files as well as the displayed rows.
  if ((response?.permissionChanged !== undefined && typeof response.permissionChanged !== "boolean") ||
      (response?.permissionChanged === true && !isMediaPermissionState(response.permissionState)) ||
      (response?.permissionState !== undefined && !isMediaPermissionState(response.permissionState))) {
    mediaAccessNeedsRefresh = true;
    dropRemovedThumbnails([]);
    set({ albums: [], mediaPermission: "unknown" });
    throw new Error("Invalid MediaStore permission receipt");
  }
  if (response?.permissionState !== undefined) {
    const reported = response.permissionState;
    if (response.permissionChanged === true || reported !== state.mediaPermission) {
      // Native can report an access/lifecycle change while the coarse
      // permission label remains full. Retire old row objects and their
      // pending/cached bytes even in that case; a fresh index must replace them.
      mediaAccessNeedsRefresh = true;
      dropRemovedThumbnails([]);
      set({ albums: [], mediaPermission: reported });
      return { status: reported === "denied" ? "permission_denied" : "unavailable",
        albums: [], errors: ["media permission changed during query"], roots: [] };
    }
  }
  // A failed bridge response is not proof that all photos were deleted.
  if (!response || !Array.isArray(response.items))
    throw new Error("Android returned an invalid media list");
  if (!androidBuild) await consumeRows(response.items);
  assertCurrent();
  const nativeSkippedRows = response.skippedRows === undefined ? 0 :
    typeof response.skippedRows === "number" ? response.skippedRows : NaN;
  const admitted = ambiguousRows.size === 0 ? entries :
    entries.filter(entry => !ambiguousRows.has(publicMediaRowKey(entry.item.nativeUri!)!));
  const status = classifyNativeRows(
    "rowCount" in response && typeof response.rowCount === "number"
      ? response.rowCount : response.items.length,
    invalidRows, admitted.length, nativeSkippedRows,
  );
  return { status, albums: status === "unavailable" ? [] : await groupMediaItemsInBatches(admitted, 256, assertCurrent),
    errors: status === "unavailable" ? ["Android returned only malformed media rows"] : [],
    roots: [{ root: "MediaStore", ok: status !== "unavailable", items: admitted.length }] };
}

let lastScanResult: ScanResult | null = null;
export const getLastScanResult = () => lastScanResult;

let activeScanPromise: Promise<boolean> | null = null;
let activeBrowserPicker: Promise<void> | null = null;

async function scanNative(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  if (activeScanPromise) return activeScanPromise;

  activeScanPromise = (async () => {
    if (state.scanning) return true;
    if (mediaAccessChanging) return true;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      mediaAccessNeedsRefresh = true;
      return true;
    }
    const version = mediaAccessVersion;
    const indexRevision = nativeIndexRevision;
    set({ scanning: true });
    let res: ScanResult;
    try {
      res = await runNativeScan(version, indexRevision);
      if (res.status === "success" || res.status === "empty") {
        res = {...res, albums: await reconcileNativeAlbumsInBatches(state.albums, res.albums, () => {
          if (version !== mediaAccessVersion || mediaAccessChanging || indexRevision !== nativeIndexRevision ||
              (typeof document !== "undefined" && document.visibilityState === "hidden"))
            throw new Error("MediaStore reconciliation superseded");
        })};
      }
    } catch (e) {
      res = { status: "unavailable", albums: [], errors: [errText(e)], roots: [] };
    }
    // A query started before the user changed access cannot republish the old grant.
    if (version !== mediaAccessVersion || mediaAccessChanging) {
      set({ scanning: false });
      return true;
    }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      mediaAccessNeedsRefresh = true;
      set({ scanning: false });
      return true;
    }
    if (indexRevision !== nativeIndexRevision) {
      // Never resurrect a confirmed removal from an older MediaStore result.
      // Request one fresh scan after this single-flight query has completed.
      pendingAfterScan = true;
      set({ scanning: false });
      return true;
    }
    lastScanResult = res;
    console.info(SCAN_TAG, `scan ${res.status}: ${res.albums.length} album(s), ${res.errors.length} error(s)`);
    
    // A successful MediaStore query returning zero rows really means the
    // currently authorized media set is empty; don't keep stale photos.
    const genuineEmpty = res.status === "empty";

    // SAFEGUARD: Never wipe existing albums on a subsequent empty or partial scan result
    if (res.status === "success" || res.status === "empty") {
      const albums = res.albums;
      mediaAccessNeedsRefresh = false;
      if (albums !== state.albums) dropRemovedThumbnails(albums);
      set({ albums, scanning: false, scanned: true, nativeScanUnavailable: false });
    } else if (res.status === "permission_denied") {
      mediaAccessNeedsRefresh = false;
      dropRemovedThumbnails([]);
      set({ albums: [], scanning: false, scanned: true, nativeScanUnavailable: false });
    } else {
      // Partial-to-partial selection may change outside the app.
      // A failed query cannot validate the previous authorized set.
      if (state.mediaPermission === "partial") {
        dropRemovedThumbnails([]);
        set({ albums: [], scanning: false, scanned: true, nativeScanUnavailable: true });
      } else {
        console.warn(SCAN_TAG, `keeping ${state.albums.length} existing album(s) — status: ${res.status}, genuineEmpty: ${genuineEmpty}`);
        set({ scanning: false, scanned: true, nativeScanUnavailable: true });
      }
    }
    return true;
  })();

  try {
    return await activeScanPromise;
  } finally {
    activeScanPromise = null;
  }
}

// ── Coalesced automatic rescans (focus / visibilitychange / pageshow) ──
const RESCAN_DEBOUNCE_MS = 600;
let rescanTimer: ReturnType<typeof setTimeout> | null = null;
let pendingAfterScan = false;

export const deviceScan = {
  /** Retire only deferred scan admission when its lifecycle owner unmounts.
   * An already-running provider operation retains its normal safety checks. */
  cancelDeferredRescan() {
    if (rescanTimer !== null) clearTimeout(rescanTimer);
    rescanTimer = null;
    pendingAfterScan = false;
  },
  /** Android may replace selected photos while the gallery is backgrounded
   * without changing the coarse partial-grant label. Retire the old rows,
   * thumbnails and any running reads before the next foreground scan.
   * The normal visible scan restores the current authorized selection. */
  onVisibilityChanged() {
    if (typeof document === "undefined") return;
    if (document.visibilityState === "visible") {
      if (mediaAccessNeedsRefresh) deviceScan.requestRescan();
      return;
    }
    if ((!androidBuild && !Capacitor.isNativePlatform()) || mediaAccessChanging) return;
    // Retire a pending read even before the first permission label is
    // known. The OS's own permission dialog is the sole exception: it
    // must retain its original transaction until its decision returns.
    if (activePermissionRequest) {
      mediaAccessNeedsRefresh = true;
      return;
    }
    if (!state.scanning && state.mediaPermission !== "partial" &&
        state.mediaPermission !== "granted") return;
    mediaAccessVersion++;
    mediaAccessNeedsRefresh = true;
    for (const item of cachedNativeFiles.keys()) releaseNativeFile(item);
    // Partial selection may change without a grant-label change. A full
    // index may remain visible as metadata, but cannot authorize any new
    // native byte read, share or destructive action until revalidated.
    if (state.mediaPermission === "partial") {
      dropRemovedThumbnails([]);
      set({ albums: [] });
    } else emit();
  },
  /** Explicit permission change, initiated by the user's tap. */
  async changeMediaAccess() {
    if (!Capacitor.isNativePlatform() || mediaAccessChanging ||
        (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
    mediaAccessChanging = true;
    mediaAccessVersion++;
    // A successful permission dialog is not a fresh MediaStore index.
    // Keep reads closed even after the dialog finishes if its rescan fails.
    mediaAccessNeedsRefresh = true;
    // Even if Android returns the same permission enum and identical rows,
    // the previous grant cannot authorize cached File bytes after reselect.
    // Preserve visible album identity but require a new read under the grant.
    for (const item of cachedNativeFiles.keys()) releaseNativeFile(item);
    mediaRequestedAutomatically = true;
    // Selected-media access can change without changing the permission enum.
    // Do not keep the old selected set visible during an explicit reselect,
    // including a failed or interrupted system permission response.
    if (state.mediaPermission === "partial") {
      dropRemovedThumbnails([]);
      set({ albums: [] });
    }
    try {
      const status = (await requestNativeMediaAccess(true))?.state;
      if (!isMediaPermissionState(status)) throw new Error("Invalid permission response");
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        // The dialog can finish while another Activity owns the screen.
        // Leave authorization closed until the next foreground snapshot.
        dropRemovedThumbnails([]);
        set({ albums: [], mediaPermission: "unknown", nativeScanUnavailable: true });
        return;
      }
      if (status === "partial" || status === "denied" || status === "prompt") {
        dropRemovedThumbnails([]);
        set({ albums: [], mediaPermission: status });
      } else set({ mediaPermission: status });
    } catch {
      // A failed explicit permission callback may follow an actual OS
      // change. Unlike a routine provider read failure, the old full grant
      // cannot safely authorize retained previews or cached native files.
      mediaRequestedAutomatically = false;
      dropRemovedThumbnails([]);
      set({ albums: [], mediaPermission: "unknown", nativeScanUnavailable: true });
      console.warn(SCAN_TAG, "media access update failed");
    } finally {
      mediaAccessChanging = false;
    }
    // Wait for the invalidated old query to finish before starting the fresh
    // one; returning from reselect must not merely queue an unrelated scan.
    if (activeScanPromise) await activeScanPromise;
    await deviceScan.scan();
  },
  /**
   * Debounced, coalesced rescan for lifecycle events. Bursts of focus /
   * visibilitychange / pageshow (e.g. right after a permission dialog closes)
   * collapse into one scan; a request during a running scan runs once after it.
   */
  requestRescan() {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (!Capacitor.isNativePlatform() && !androidBuild) {
      // Browser focus/pageshow is NOT a user gesture. Never open another
      // directory picker automatically; reuse the already-granted handle.
      if (watchedHandle) void rescanHandle(watchedHandle);
      return;
    }
    if (rescanTimer !== null) clearTimeout(rescanTimer);
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      // Android may background the Activity after this timer was armed.
      // Focus/visibility events request a fresh scan when it returns.
      if (typeof document !== "undefined" &&
          !mayStartDeferredScan(document.visibilityState)) return;
      if (state.scanning) {
        pendingAfterScan = true;
        return;
      }
      void deviceScan.scan();
    }, RESCAN_DEBOUNCE_MS);
  },
  async scan() {
    if (!androidBuild && !Capacitor.isNativePlatform() && watchedHandle) {
      // A mounted route or focus after choosing a folder should rescan that
      // same directory, not ask for a fresh permission grant on every visit.
      await rescanHandle(watchedHandle);
      return;
    }
    if (state.scanning) {
      pendingAfterScan = true;
      return;
    }
    // Native Android — read MediaStore-visible folders directly.
    if (await scanNative()) {
      if (pendingAfterScan) {
        pendingAfterScan = false;
        deviceScan.requestRescan();
      }
      return;
    }
    if (androidBuild || Capacitor.isNativePlatform()) {
      // Preserve existing rows but do not authorize them or report an empty
      // library on a missing native bridge. Existing Retry/focus handling
      // can acquire a fresh MediaStore index once the bridge is available.
      mediaAccessNeedsRefresh = true;
      set({ scanning: false, scanned: true, nativeScanUnavailable: true });
      return;
    }
    // A directory picker can remain open while several route mounts ask
    // for a scan. Reuse the same operation even before scanning becomes true.
    if (activeBrowserPicker) return activeBrowserPicker;
    const picker = (async () => {
      const handled = await scanWithPicker();
      if (!handled) await scanWithInput();
    })();
    activeBrowserPicker = picker;
    try { await picker; }
    finally { if (activeBrowserPicker === picker) activeBrowserPicker = null; }
  },
  getAlbum(id: string) { return state.albums.find((a) => a.id === id); },
  /** Retain the original access generation even if a later scan reuses rows. */
  captureAuthorizedMedia(id: string, item: ScannedItem): () => boolean {
    const version = mediaAccessVersion;
    const current = () => version === mediaAccessVersion &&
      (typeof document === "undefined" || document.visibilityState !== "hidden") &&
      deviceScan.getAuthorizedAlbum(id)?.items.includes(item) === true;
    const admitted = current();
    return () => admitted && current();
  },
  /** A retained album can still be displayed after a transient provider error,
   * but it cannot authorize a new external share or destructive operation. */
  getAuthorizedAlbum(id: string) {
    if (androidBuild && !Capacitor.isNativePlatform()) return undefined;
    if (Capacitor.isNativePlatform() &&
        ((typeof document !== "undefined" && document.visibilityState === "hidden") || mediaAccessChanging || mediaAccessNeedsRefresh || state.scanning || state.nativeScanUnavailable ||
         (state.mediaPermission !== "granted" && state.mediaPermission !== "partial"))) return undefined;
    return state.albums.find(a => a.id === id);
  },
  /** Current authorized native rows for the final Safe-move deletion check.
   * No stale index may authorize deletion after a failed scan or reselect. */
  *authorizedNativeRows(): IterableIterator<ScannedItem> {
    if (!Capacitor.isNativePlatform() || (typeof document !== "undefined" && document.visibilityState === "hidden") ||
        mediaAccessChanging || mediaAccessNeedsRefresh || state.scanning || state.nativeScanUnavailable ||
        (state.mediaPermission !== "granted" && state.mediaPermission !== "partial")) return;
    for (const album of state.albums) yield* album.items;
  },
  /**
   * Drop items whose underlying file has been permanently removed from
   * public storage (e.g. after a secure move into the Safe). Matching is
   * done on the native URI *and* the relative path so both native and
   * web-scanned entries are covered.
   */
  removeByPaths(paths: string[]) {
    if (paths.length === 0) return;
    if (Capacitor.isNativePlatform()) nativeIndexRevision++;
    // Precompile path suffixes once. Comparing every displayed item against
    // every removed path used to block the WebView for large Safe imports.
    // Preserve exact native URIs and the legacy absolute/relative path matches.
    const hit = createRemovalMatcher(paths);
    const removedIds: string[] = [];
    const albums = state.albums
      .map((a) => {
        const items = a.items.filter((i) => {
          if (!hit(i)) return true;
          removedIds.push(i.id);
          invalidateNativeFile(i);
          if (i.url.startsWith("blob:")) URL.revokeObjectURL(i.url);
          return false;
        });
        return items.length === a.items.length ? a : {...a,items};
      })
      .filter((a) => a.items.length > 0);
    if (removedIds.length === 0) return;
    dropThumbnails(removedIds);
    set({ albums });
  },
  removeItems(albumId: string, itemIds: Set<string>) {
    if (itemIds.size === 0) return;
    if (Capacitor.isNativePlatform()) nativeIndexRevision++;
    const removedIds: string[] = [];
    const albums = state.albums
      .map((a) => {
        if (a.id !== albumId) return a;
        const items = a.items.filter((i) => {
          if (!itemIds.has(i.id)) return true;
          removedIds.push(i.id);
          invalidateNativeFile(i);
          // Only object URLs need revocation; native capacitor:// URLs don't.
          if (i.url.startsWith("blob:")) URL.revokeObjectURL(i.url);
          return false;
        });
        return items.length === a.items.length ? a : {...a,items};
      })
      .filter((a) => a.items.length > 0);
    if (removedIds.length === 0) return;
    dropThumbnails(removedIds);
    set({ albums });
  },
};

const SERVER_STATE: State = { albums: [], scanning: false, scanned: false, mediaPermission: "unknown" };

function subscribe(cb: () => void) {
  listeners.push(cb);
  return () => { listeners = listeners.filter((x) => x !== cb); };
}

export function useDeviceScan<T>(sel: (s: State) => T): T {
  return useStableStoreSelector(subscribe, () => state, () => SERVER_STATE, sel);
}
