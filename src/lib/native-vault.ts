// Bridge to the native SecureVault Android plugin.
//
// Responsibilities on the native side:
//   • ensurePrivateDir()      — creates <internal>/nova_vault + .nomedia so the
//                               encrypted blobs can never be indexed by the
//                               Android MediaStore or seen by file managers.
//   • hasAllFilesAccess()     — reports MANAGE_EXTERNAL_STORAGE status.
//   • requestAllFilesAccess() — opens the system grant screen.
//   • deleteOriginals()       — permanently removes the original media from
//                               public storage (file + MediaStore row). On
//                               Android 11+ without all-files access it falls
//                               back to a single MediaStore delete request
//                               dialog covering the whole batch.

import { registerPlugin, Capacitor } from "@capacitor/core";
import {
  isPublishedMediaDestination,
  originalPublicRelativeDirectory,
} from "./public-restore-policy";
import { mediaUriForSharing } from "./media-share-uri";
import { publicMediaRowKey } from "./native-media-normalize";
import { createBoundedSnapshotReader } from "./single-flight-refresh";
import { streamSafeRestore, SAFE_RESTORE_STREAM_MIN_BYTES } from "./safe-restore-stream";
import { encodeSafeRestoreBlob } from "./safe-restore-encode";
export { isPublishedMediaDestination } from "./public-restore-policy";

export type MediaPermissionState = "granted" | "partial" | "denied" | "prompt";
export type DeleteResult = { deleted: string[]; failed: string[] };
export type NativeMediaRow = {
  uri: string;
  name: string;
  mime: string;
  size: number;
  mtime: number;
  relativePath: string;
};
export type NativeMediaIndex = {
  items: NativeMediaRow[];
  skippedRows?: number;
  permissionState?: MediaPermissionState;
  permissionChanged?: boolean;
};
export type NativeMediaPage = NativeMediaIndex & {
  token?: string;
  offset?: number;
  done?: boolean;
};

export interface SecureVaultPlugin {
  ensurePrivateDir(): Promise<{ path: string; nomedia: boolean }>;
  getStorageSpace(): Promise<{ availableBytes: number }>;
  readPrivateCipherChunk(options: {
    path: string;
    offset: string;
    size: string;
  }): Promise<{ offset: string; size: string; data: string }>;
  sealVaultMetadata(options: { metadata: string }): Promise<{ iv: string; ciphertext: string }>;
  unsealVaultMetadata(options: { iv: string; ciphertext: string }): Promise<{ metadata: string }>;
  checkMediaPermission(): Promise<{ state: MediaPermissionState }>;
  requestMediaPermission(options?: {
    reselect?: boolean;
  }): Promise<{ state: MediaPermissionState }>;
  getMediaItems(): Promise<NativeMediaIndex>;
  getMediaPage(options: { token?: string; offset: number }): Promise<NativeMediaPage>;
  readPublicMediaPage(options: {
    uri: string;
    token?: string;
    offset: string;
  }): Promise<{ token: string; offset: string; data: string; done: boolean }>;
  getImageThumbnail(options: { uri: string }): Promise<{ supported: boolean; base64?: string }>;
  getVideoThumbnail(options: { uri: string }): Promise<{ supported: boolean; base64?: string }>;
  hasAllFilesAccess(): Promise<{ granted: boolean }>;
  requestAllFilesAccess(): Promise<{ granted: boolean }>;
  deleteOriginals(options: { paths: string[] }): Promise<DeleteResult>;
  setWallpaper(options: {
    path?: string;
    base64?: string;
    target?: "home" | "lock" | "both";
    publicMedia?: boolean;
  }): Promise<{ success: boolean }>;
  saveImage(options: {
    base64: string;
    name?: string;
    mime?: string;
    expectedBytes: number;
    publicMedia?: boolean;
  }): Promise<{ path: string; bytesWritten?: number }>;
  shareFile(options: {
    path?: string;
    base64?: string;
    name?: string;
    mime?: string;
    title?: string;
    expectedBytes?: number;
  }): Promise<{ success: boolean }>;
  shareMediaUris(options: {
    uris: string[];
    title: string;
    mime?: "image/*" | "video/*" | "*/*";
  }): Promise<{ success: boolean }>;
  beginRestoreStream(options: {
    name: string;
    mime: string;
    relativePath?: string;
    expectedBytes: number;
  }): Promise<{ token: string }>;
  appendRestoreStream(options: {
    token: string;
    offset: string;
    data: string;
  }): Promise<{ offset: string }>;
  finishRestoreStream(options: { token: string }): Promise<{ path: string; bytesWritten?: number }>;
  cancelRestoreStream(options: { token: string }): Promise<void>;
  restoreFile(options: {
    base64: string;
    name?: string;
    mime?: string;
    relativePath?: string;
    expectedBytes?: number;
  }): Promise<{ path: string; bytesWritten?: number }>;
}

const noop: SecureVaultPlugin = {
  async ensurePrivateDir() {
    return { path: "", nomedia: false };
  },
  async getStorageSpace() {
    return { availableBytes: 0 };
  },
  async readPrivateCipherChunk() {
    throw new Error("Encrypted Safe reader unavailable");
  },
  async sealVaultMetadata() {
    throw new Error("Device-bound Safe key unavailable");
  },
  async unsealVaultMetadata() {
    throw new Error("Device-bound Safe key unavailable");
  },
  async checkMediaPermission() {
    return { state: "granted" as const };
  },
  async requestMediaPermission() {
    return { state: "granted" as const };
  },
  async getMediaItems() {
    return { items: [] };
  },
  async getMediaPage() {
    throw new Error("Android MediaStore page unavailable");
  },
  async readPublicMediaPage() {
    throw new Error("Android media reader unavailable");
  },
  async getImageThumbnail() {
    return { supported: false };
  },
  async getVideoThumbnail() {
    return { supported: false };
  },
  async hasAllFilesAccess() {
    return { granted: false };
  },
  async requestAllFilesAccess() {
    return { granted: false };
  },
  async deleteOriginals() {
    return { deleted: [], failed: [] };
  },
  async setWallpaper() {
    return { success: false };
  },
  async saveImage() {
    return { path: "" };
  },
  async shareFile() {
    return { success: false };
  },
  async shareMediaUris() {
    return { success: false };
  },
  async beginRestoreStream() {
    throw Error("Restore stream unavailable");
  },
  async appendRestoreStream() {
    throw Error("Restore stream unavailable");
  },
  async finishRestoreStream() {
    throw Error("Restore stream unavailable");
  },
  async cancelRestoreStream() {},
  async restoreFile() {
    return { path: "" };
  },
};

// The platform may be injected after this module was first evaluated.
// Never permanently capture the browser no-op in an Android session.
let nativeBridge: SecureVaultPlugin | undefined;
export const SecureVault: SecureVaultPlugin = new Proxy(noop, {
  get(target, property, receiver) {
    if (!Capacitor.isNativePlatform()) {
      // Browser stubs intentionally emulate an empty local library, but
      // Android callers must never mistake those replies for real grants.
      if (
        import.meta.env.VITE_CAPACITOR_BUILD === "1" &&
        typeof Reflect.get(target, property, receiver) === "function"
      )
        return () => Promise.reject(new Error("Android media bridge unavailable"));
      return Reflect.get(target, property, receiver);
    }
    nativeBridge ??= registerPlugin<SecureVaultPlugin>("SecureVault");
    return Reflect.get(nativeBridge, property);
  },
});

export const isNative = () => Capacitor.isNativePlatform();

const readStorageSpace = createBoundedSnapshotReader(() => SecureVault.getStorageSpace(), 5000);

/** Available bytes on the same private app storage partition as Nova Safe.
 * Report unknown on a missing bridge instead of inventing a 5 GB quota. */
export async function getNativeStorageFreeBytes(): Promise<number | null> {
  if (!isNative()) return null;
  try {
    const result = await readStorageSpace();
    const bytes = result?.availableBytes;
    return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
  } catch {
    return null;
  }
}

/** Make sure the private (non-indexable) vault directory exists. */
export async function ensurePrivateVaultDir(): Promise<void> {
  if (!isNative()) return;
  try {
    await SecureVault.ensurePrivateDir();
  } catch {
    /* best effort */
  }
}

/**
 * Ask for MANAGE_EXTERNAL_STORAGE once so originals can be deleted without a
 * per-batch confirmation dialog. Returns the current grant state; a `false`
 * result is NOT fatal — deleteOriginals() then routes through the system
 * MediaStore delete request instead.
 */
export async function ensureDeletePermission(): Promise<boolean> {
  // Prefer scoped MediaStore user confirmation; never request unrestricted
  // filesystem access just to move an image into the private Safe.
  return false;
}

// Android only supports one outstanding MediaStore consent dialog.
// Do not start an overlapping batch or report its items as deleted.
let deleteInFlight = false;
// Keep each Android confirmation well below the MediaStore 2,000 URI
// limit and reduce Binder pressure. The whole operation remains single-flight.
const DELETE_BATCH_SIZE = 500;

/** Permanently delete public media only after native confirmation. */
export async function deleteOriginals(
  paths: string[],
  canDeleteBatch?: (batch: readonly string[]) => boolean,
): Promise<DeleteResult> {
  if (!isNative() || paths.length === 0 || deleteInFlight) return { deleted: [], failed: paths };
  const all = [...new Set(paths)];
  // A single MediaStore row may be represented by a typed URI and a Files
  // alias. Never send contradictory aliases across separate confirmation
  // batches or guess which exact receipt authorizes a destructive action.
  const seenRows = new Set<string>();
  for (const path of all) {
    const key = publicMediaRowKey(path);
    if (key === null) continue;
    if (seenRows.has(key)) return { deleted: [], failed: all };
    seenRows.add(key);
  }
  deleteInFlight = true;
  const confirmed = new Set<string>();
  try {
    const requested = all.filter(Boolean);
    for (let offset = 0; offset < requested.length; offset += DELETE_BATCH_SIZE) {
      const batch = requested.slice(offset, offset + DELETE_BATCH_SIZE);
      // Authorization may change while Android's preceding confirmation is
      // open. Stop before sending any further destructive request.
      if (canDeleteBatch && !canDeleteBatch(batch)) break;
      const result = await SecureVault.deleteOriginals({ paths: batch });
      // A malformed, late or partial reply cannot authorize further batches.
      if (
        !Array.isArray(result?.deleted) ||
        !Array.isArray(result?.failed) ||
        !result.deleted.every((path) => typeof path === "string") ||
        !result.failed.every((path) => typeof path === "string")
      )
        break;
      const reported = new Set(result.deleted);
      const rejected = new Set(result.failed);
      const requestedPaths = new Set(batch);
      // A foreign receipt cannot authorize another destructive batch. Keep
      // explicit confirmations of requested paths, but stop the sequence.
      let complete =
        reported.size === result.deleted.length &&
        rejected.size === result.failed.length &&
        result.deleted.every((path) => requestedPaths.has(path)) &&
        result.failed.every((path) => requestedPaths.has(path));
      for (const path of batch) {
        if (reported.has(path) && !rejected.has(path)) confirmed.add(path);
        else complete = false;
      }
      // The native receipt cannot distinguish all reasons for a failed item.
      // In particular, cancellation must never open another system dialog.
      if (!complete) break;
    }
  } catch {
    // Retain confirmations from earlier completed batches. Never infer
    // success for the failed batch or any selection not sent to Android.
  } finally {
    deleteInFlight = false;
  }
  return {
    deleted: all.filter((path) => confirmed.has(path)),
    failed: all.filter((path) => !confirmed.has(path)),
  };
}

let wallpaperInFlight = false;

/**
 * Set an image as the device wallpaper. Pass a native path/URI, or raw base64
 * bytes when the picture has been edited in-app.
 */
export async function setWallpaper(opts: {
  path?: string;
  base64?: string;
  target?: "home" | "lock" | "both";
}): Promise<boolean> {
  if (!isNative() || wallpaperInFlight) return false;
  if (opts.base64 !== undefined && compactBase64Length(opts.base64) === null) return false;
  if (opts.base64 === undefined && !opts.path) return false;
  wallpaperInFlight = true;
  try {
    const res = await SecureVault.setWallpaper(opts);
    return res?.success === true;
  } catch {
    return false;
  } finally {
    wallpaperInFlight = false;
  }
}

/**
 * Robust wallpaper application.
 *
 * Tries the on-device path first (cheapest — the native side decodes and
 * downsamples off the UI thread). If that fails for any reason (SAF-only
 * URI, missing read permission, unsupported codec), it falls back to raw
 * base64 bytes supplied by the caller. Never throws.
 */
export async function setWallpaperSafely(opts: {
  path?: string;
  target?: "home" | "lock" | "both";
  /** Lazily produces raw base64 bytes for the fallback attempt. */
  getBase64?: () => Promise<string>;
  /** A captured gallery access generation must survive every fallback. */
  isCurrent?: () => boolean;
}): Promise<boolean> {
  const current = () => opts.isCurrent?.() !== false;
  if (!isNative() || wallpaperInFlight || !current()) return false;
  wallpaperInFlight = true;
  try {
    const target = opts.target ?? "both";
    if (opts.path) {
      try {
        const res = await SecureVault.setWallpaper({ path: opts.path, target, publicMedia: true });
        if (res?.success === true) return true;
      } catch {
        /* fall through to the base64 attempt */
      }
    }
    if (opts.getBase64 && current()) {
      try {
        const base64 = await opts.getBase64();
        if (!current() || compactBase64Length(base64) === null) return false;
        const res = await SecureVault.setWallpaper({
          base64,
          target,
          publicMedia: opts.isCurrent !== undefined,
        });
        return res?.success === true;
      } catch {
        return false;
      }
    }
    return false;
  } finally {
    wallpaperInFlight = false;
  }
}

/** Validate compact Base64 emitted by the canvas and Safe encoder,
 * without allocating a second full image or video buffer. */
function compactBase64Length(base64: string): number | null {
  if (!base64 || base64.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(base64)) return null;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const firstPadding = base64.indexOf("=");
  const size = (base64.length / 4) * 3 - padding;
  return size > 0 && (firstPadding === -1 || firstPadding === base64.length - padding)
    ? size
    : null;
}

/** Persist an edited image (base64) into public storage; returns its path. */
// Both operations create public files. Never overlap heavyweight bridge
// payloads, or retry a write whose native commit may already have succeeded.
let publicMediaWriteInFlight = false;
async function withPublicMediaWrite<T>(write: () => Promise<T>): Promise<T> {
  if (publicMediaWriteInFlight) throw new Error("Public media write already running");
  publicMediaWriteInFlight = true;
  try {
    return await write();
  } finally {
    publicMediaWriteInFlight = false;
  }
}

export async function saveEditedImage(
  base64: string,
  name: string,
  mime = "image/jpeg",
  isCurrent?: () => boolean,
): Promise<string> {
  if (!isNative()) return "";
  const expectedBytes = compactBase64Length(base64);
  const normalizedMime = typeof mime === "string" ? mime.toLowerCase() : "";
  if (
    expectedBytes === null ||
    /\s/.test(normalizedMime) ||
    !/^image\/[a-z0-9][a-z0-9.+-]*$/.test(normalizedMime)
  )
    throw new Error("Invalid edited image data");
  return withPublicMediaWrite(async () => {
    if (isCurrent?.() === false) throw new Error("Media access changed");
    const res = await SecureVault.saveImage({
      base64,
      name,
      mime: normalizedMime,
      expectedBytes,
      ...(isCurrent ? { publicMedia: true } : {}),
    });
    const path = res?.path;
    if (
      !isPublishedMediaDestination(path) ||
      res?.bytesWritten !== expectedBytes ||
      (path.startsWith("content://") && path.split("/")[4] !== "images")
    )
      throw new Error("Android did not confirm a complete published edited image");
    return path;
  });
}

/**
 * Open the native Android share sheet. Accepts either an on-device path or
 * raw base64 bytes (used for decrypted Safe media, which has no plaintext
 * file on disk).
 */
export async function shareNative(opts: {
  path?: string;
  base64?: string;
  name?: string;
  mime?: string;
  title?: string;
}): Promise<boolean> {
  if (!isNative() || nativeShareInFlight) return false;
  // Explicit decoded exports cannot silently fall back to another source.
  const expectedBytes = opts.base64 === undefined ? undefined : compactBase64Length(opts.base64);
  if (expectedBytes === null) return false;
  if (opts.base64 === undefined && !opts.path) return false;
  nativeShareInFlight = true;
  try {
    const res = await SecureVault.shareFile(
      expectedBytes === undefined ? opts : { ...opts, expectedBytes },
    );
    return res?.success === true;
  } catch {
    return false;
  } finally {
    nativeShareInFlight = false;
  }
}

// Single-file and album commands share the same system chooser guard.
let nativeShareInFlight = false;

/** Share Android albums via URI grants, not memory-hungry copied File[]. */
export async function shareNativeAlbum(
  uris: string[],
  title: string,
  mime: "image/*" | "video/*" | "*/*" = "*/*",
): Promise<boolean> {
  if (
    !isNative() ||
    uris.length === 0 ||
    nativeShareInFlight ||
    (mime !== "image/*" && mime !== "video/*" && mime !== "*/*")
  )
    return false;
  // Validate and deduplicate in a single pass. The native limit concerns
  // unique URI grants, not accidental repeated selection references.
  // Reject the whole command at the first excess unique grant or conflict.
  const seen = new Set<string>();
  const rows = new Set<string>();
  const uniqueUris: string[] = [];
  for (const uri of uris) {
    if (seen.has(uri)) continue;
    if (
      typeof uri !== "string" ||
      !(
        (mime !== "video/*" && mediaUriForSharing(uri, "image") === uri) ||
        (mime !== "image/*" && mediaUriForSharing(uri, "video") === uri)
      )
    )
      return false;
    const row = publicMediaRowKey(uri);
    if (!row || rows.has(row) || uniqueUris.length >= 1000) return false;
    seen.add(uri);
    rows.add(row);
    uniqueUris.push(uri);
  }
  nativeShareInFlight = true;
  try {
    const result = await SecureVault.shareMediaUris({ uris: uniqueUris, title, mime });
    // A missing or malformed bridge reply is not a successful share.
    return result?.success === true;
  } catch {
    return false;
  } finally {
    nativeShareInFlight = false;
  }
}

/** A native bridge result is not automatically proof that an encrypted
 * original can be discarded. Accept only public MediaStore image/video items
 * or public Android storage destinations returned on Android 7-9. */

/**
 * Write decrypted bytes back into public storage at their original relative
 * folder (e.g. "DCIM/Camera") and re-register them with the MediaStore.
 */
export async function restoreToPublic(opts: {
  base64: string;
  name: string;
  mime: string;
  relativePath?: string;
  expectedBytes: number;
}): Promise<string> {
  if (!isNative()) return "";
  if (!Number.isSafeInteger(opts.expectedBytes) || opts.expectedBytes <= 0)
    throw new Error("Invalid restored media length");
  // The native writer verifies the actual output again. Reject corrupted
  // or mismatched input before transferring it or creating a public file.
  if (compactBase64Length(opts.base64) !== opts.expectedBytes)
    throw new Error("Invalid restored media data");
  const mime = typeof opts.mime === "string" ? opts.mime.toLowerCase() : "";
  if (/\s/.test(mime) || !/^(?:image|video)\/[a-z0-9][a-z0-9.+-]*$/.test(mime))
    throw new Error("Invalid restored media type");
  return withPublicMediaWrite(async () => {
    const res = await SecureVault.restoreFile({ ...opts, mime });
    return verifyRestoredReceipt(opts, mime, res);
  });
}

function verifyRestoredReceipt(
  opts: { relativePath?: string; expectedBytes: number },
  mime: string,
  res: { path: string; bytesWritten?: number },
): string {
  const path = res?.path;
  // Android 10+ returns a MediaStore URI, Android 7-9 an absolute path.
  // A bogus bridge reply must never authorize deleting the encrypted copy.
  const expectedCollection = mime.startsWith("video/") ? "video" : "images";
  // On Android 7–9 the absolute receipt itself identifies the album.
  // Match the native directory normalization, not just any public path.
  const expectedAlbum =
    opts.relativePath?.trim().replace(/\/+$/, "") ||
    (expectedCollection === "video" ? "Movies" : "Pictures");
  if (
    !isPublishedMediaDestination(path) ||
    res?.bytesWritten !== opts.expectedBytes ||
    (path.startsWith("content://")
      ? path.split("/")[4] !== expectedCollection
      : originalPublicRelativeDirectory(path, mime) !== expectedAlbum)
  )
    throw new Error("Android did not confirm a complete published restored file");
  return path;
}

/** Large native restores never build an entire Base64 payload. */
export async function restoreBlobToPublic(
  blob: Blob,
  opts: { name: string; mime: string; relativePath?: string; expectedBytes: number },
  assertCurrent: () => void,
): Promise<string> {
  assertCurrent();
  if (!isNative()) return "";
  if (
    !Number.isSafeInteger(opts.expectedBytes) ||
    opts.expectedBytes <= 0 ||
    blob.size !== opts.expectedBytes
  )
    throw Error("Invalid restored media length");
  const mime = typeof opts.mime === "string" ? opts.mime.toLowerCase() : "";
  if (/\s/.test(mime) || !/^(?:image|video)\/[a-z0-9][a-z0-9.+-]*$/.test(mime))
    throw Error("Invalid restored media type");
  if (blob.size < SAFE_RESTORE_STREAM_MIN_BYTES) {
    const base64 = await encodeSafeRestoreBlob(blob, assertCurrent);
    assertCurrent();
    return restoreToPublic({ ...opts, base64 });
  }
  return withPublicMediaWrite(async () => {
    const res = await streamSafeRestore(blob, { ...opts, mime }, SecureVault, assertCurrent);
    assertCurrent();
    return verifyRestoredReceipt(opts, mime, res);
  });
}

