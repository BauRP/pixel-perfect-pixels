// Lazy thumbnail generator for the gallery grid.
//
// Full-resolution photos (often 10–40 MP) crash mobile browsers when
// decoded en-masse. We downscale each item to a ~256 px square via an
// offscreen canvas the first time it becomes visible, cache the result
// as a blob: URL, and hand the tiny thumb to the grid. The full-res
// original is only touched when the user taps to open the viewer.
//
// The cache is bounded (LRU) so scrolling through thousands of items
// never exhausts memory — old blob URLs are revoked as they fall out.

import type { ScannedItem } from "./device-scan";
import { mediaUriForSharing } from "./media-share-uri";
import { SecureVault, isNative } from "./native-vault";

const MAX_EDGE = 256;
const MAX_ENTRIES = 400;

type ThumbEntry = { url: string; owned: boolean; sourceKey?: string; retryAfter?: number };
const FALLBACK_RETRY_MS = 30_000;
// The gallery itself owns source media URLs. Only posters we generate here
// may be revoked by this cache; revoking an original Blob URL breaks the
// full-screen viewer and all other gallery references to that same file.
const cache = new Map<string, ThumbEntry>();
type PendingThumb = { sourceKey: string; promise: Promise<string> };
const inFlight = new Map<string, PendingThumb>();
function createDecoderLimiter(limit: number) {
  let active = 0;
  const queued: Array<() => void> = [];
  return async function withDecoder<T>(work: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resume) => queued.push(resume));
    } else {
      active++;
    }
    try {
      return await work();
    } finally {
      // Transfer the reserved permit directly to the oldest waiter.
      const next = queued.shift();
      if (next) next();
      else active--;
    }
  };
}

export const withVideoDecoder = createDecoderLimiter(2);
// Full-resolution image bitmaps are also expensive on old WebViews.
// Bound their simultaneous allocation without blocking native video permits.
export const withImageDecoder = createDecoderLimiter(2);

function releaseEntry(entry: ThumbEntry | undefined) {
  if (entry?.owned && entry.url.startsWith("blob:")) URL.revokeObjectURL(entry.url);
}

export function touch(id: string, entry: ThumbEntry) {
  const old = cache.get(id);
  // Replacing a poster of the same media slot must reclaim the old object URL.
  if (old && old.url !== entry.url) releaseEntry(old);
  cache.delete(id);
  cache.set(id, entry);
  while (cache.size > MAX_ENTRIES) {
    const first = cache.keys().next().value;
    if (!first) break;
    releaseEntry(cache.get(first));
    cache.delete(first);
  }
}

/**
 * Called only when media IDs disappear from the scanner (deletion, album
 * replacement, permission loss). A late async decoder cannot resurrect
 * the removed poster: in-flight work is invalidated as well.
 */
export function dropThumbnails(ids: Iterable<string>): void {
  for (const id of ids) {
    releaseEntry(cache.get(id));
    cache.delete(id);
    inFlight.delete(id);
  }
}

/** Bounded waits prevent corrupt media or a stalled decoder from pinning the
 * thumbnail promise and holding media surfaces forever on older WebViews. */
function waitForVideoEvent(video: HTMLVideoElement, eventName: string, limitMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (reason?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      video.removeEventListener(eventName, ready);
      video.removeEventListener("error", failed);
      if (reason) reject(reason);
      else resolve();
    };
    const ready = () => finish();
    const failed = () => finish(new Error("video decode failed"));
    const timer = setTimeout(() => finish(new Error("video decoder timeout")), limitMs);
    video.addEventListener(eventName, ready);
    video.addEventListener("error", failed);
  });
}

let activeCanvasEncodes = 0;
export function boundedCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  // Older WebViews can decode images and draw canvas without canvas.toBlob.
  // Our previews are at most 256px, so a small PNG fallback is safe here.
  if (typeof canvas.toBlob !== "function" || activeCanvasEncodes >= 2) {
    const data = canvas.toDataURL("image/png");
    if (!data.startsWith("data:image/png;base64,")) return Promise.reject(new Error("thumbnail encoding failed"));
    const binary = atob(data.slice("data:image/png;base64,".length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return Promise.resolve(new Blob([bytes], { type: "image/png" }));
  }
  activeCanvasEncodes++;
  return new Promise<Blob>((resolve, reject) => {
    let finished = false;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeCanvasEncodes--;
    };
    const timer = setTimeout(() => {
      finished = true;
      reject(new Error("thumbnail encoding timeout"));
    }, 4000);
    try {
      canvas.toBlob((blob) => {
        // The native browser encoder may complete after the UI deadline.
        // Release its physical slot exactly once and discard late output.
        release();
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (blob) resolve(blob);
        else reject(new Error("toBlob failed"));
      }, "image/webp", 0.72);
    } catch (error) {
      release();
      finished = true;
      clearTimeout(timer);
      reject(error);
    }
  });
}

// Legacy Android Chromium versions can lack createImageBitmap entirely.
async function renderLegacyImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const done = (error?: Error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        image.onload = null;
        image.onerror = null;
        if (error) reject(error); else resolve();
      };
      const timer = setTimeout(() => done(new Error("image decode timeout")), 8000);
      image.onload = () => done();
      image.onerror = () => done(new Error("image decode failed"));
      try { image.src = url; }
      catch { done(new Error("image source unavailable")); }
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("empty image");
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d ctx");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await boundedCanvasBlob(canvas);
  } finally {
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

// A browser decode cannot be cancelled. Keep its physical slot reserved
// until it settles, even after the UI deadline. Later work can use the
// legacy decoder instead of creating unbounded hung ImageBitmap jobs.
let activeBitmapDecodes = 0;
const MAX_BITMAP_DECODES = 2;
export async function readBoundedBitmap(file: File): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== "function" || activeBitmapDecodes >= MAX_BITMAP_DECODES) return null;
  activeBitmapDecodes++;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let physical: Promise<ImageBitmap>;
  try { physical = Promise.resolve(createImageBitmap(file)); }
  catch { activeBitmapDecodes--; return null; }
  const work = physical.then(bitmap => {
    if (expired) {
      bitmap.close?.();
      return null;
    }
    return bitmap;
  }).catch(() => null).finally(() => { activeBitmapDecodes--; });
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => { expired = true; resolve(null); }, 8000);
  });
  try { return await Promise.race([work, deadline]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}

let activeOffscreenEncodes = 0;
export async function boundedOffscreenBlob(canvas: OffscreenCanvas): Promise<Blob> {
  if (activeOffscreenEncodes >= 2) throw new Error("thumbnail encoder temporarily busy");
  activeOffscreenEncodes++;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() => canvas.convertToBlob({ type: "image/webp", quality: 0.72 }))
        .finally(() => { activeOffscreenEncodes--; }),
      new Promise<never>((_resolve,reject) => {
        timer = setTimeout(() => reject(new Error("thumbnail encoding timeout")),4000);
      }),
    ]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

async function renderImage(file: File): Promise<Blob> {
  const bitmap = await readBoundedBitmap(file);
  if (!bitmap) return renderLegacyImage(file);
  try {
    const { width, height } = bitmap;
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = typeof OffscreenCanvas !== "undefined" && activeOffscreenEncodes < 2
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const ctx = (canvas as HTMLCanvasElement | OffscreenCanvas).getContext("2d") as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) throw new Error("no 2d ctx");
    ctx.drawImage(bitmap, 0, 0, w, h);
    if ("convertToBlob" in canvas) {
      return await boundedOffscreenBlob(canvas as OffscreenCanvas);
    }
    return await boundedCanvasBlob(canvas as HTMLCanvasElement);
  } finally {
    bitmap.close?.();
  }
}

async function renderVideoPosterFromUrl(url: string, revoke: boolean): Promise<Blob> {
  const v = document.createElement("video");
  try {
    v.muted = true;
    v.playsInline = true;
    v.preload = "metadata";
    v.crossOrigin = "anonymous";
    // Install both listeners BEFORE touching src: short local videos can
    // dispatch loadeddata synchronously on old Android implementations.
    const ready = waitForVideoEvent(v, "loadeddata", 5000);
    v.src = url;
    await ready;

    // On malformed/seekless clips the seeked event may never fire. A failed
    // seek must not hang the grid or retain the MediaCodec decoder.
    const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const target = Math.min(0.1, duration * 0.05);
    if (target > 0 && Math.abs(v.currentTime - target) > 0.001) {
      const seeked = waitForVideoEvent(v, "seeked", 1500);
      try { v.currentTime = target; } catch { /* use already decoded frame */ }
      await seeked.catch(() => { /* best-effort seek, render frame zero */ });
    }

    if (v.videoWidth <= 0 || v.videoHeight <= 0) throw new Error("video frame unavailable");
    const scale = Math.min(1, MAX_EDGE / Math.max(v.videoWidth, v.videoHeight));
    const w = Math.max(1, Math.round(v.videoWidth * scale));
    const h = Math.max(1, Math.round(v.videoHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d ctx");
    ctx.drawImage(v, 0, 0, w, h);
    return await boundedCanvasBlob(canvas);
  } finally {
    // Release the video surface and decoder even if the event/seek/encoding
    // timed out. Simply dropping the element did not release them promptly.
    try {
      v.pause();
      v.removeAttribute("src");
      v.load();
    } catch { /* WebView is tearing down */ }
    if (revoke) URL.revokeObjectURL(url);
  }
}

async function renderVideoPoster(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  return renderVideoPosterFromUrl(url, true);
}

/** Request a small provider-generated JPEG, never full original bytes.
 * Unavailable thumbnails retain the existing URL path. Bound the JS wait
 * independently of old Android providers which may ignore cancellation. */
async function readNativeMediaThumbnail(uri: string, kind: "image" | "video"): Promise<Blob | null> {
  // The bridge is a lightweight lazy proxy: importing it once avoids
  // repeatedly scheduling module resolution while decoder permits are held.
  if (!isNative()) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Native thumbnail timeout")), 10_000);
  });
  let result: Awaited<ReturnType<typeof SecureVault.getImageThumbnail>>;
  try {
    const request = kind === "video"
      ? SecureVault.getVideoThumbnail({ uri })
      : SecureVault.getImageThumbnail({ uri });
    result = await Promise.race([request, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  if (result?.supported === false) return null;
  const encoded = result?.base64;
  if (result?.supported !== true || typeof encoded !== "string" ||
      encoded.length === 0 || encoded.length > 350_000 ||
      encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
    throw new Error("Invalid native thumbnail");
  const decoded = atob(encoded);
  if (decoded.length < 4 || decoded.length > 262144 ||
      decoded.charCodeAt(0) !== 255 || decoded.charCodeAt(1) !== 216 ||
      decoded.charCodeAt(decoded.length - 2) !== 255 ||
      decoded.charCodeAt(decoded.length - 1) !== 217)
    throw new Error("Invalid native thumbnail JPEG");
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return new Blob([bytes], { type: "image/jpeg" });
}

/** Shared revision key for the cache and the currently displayed tile. */
export function thumbnailSourceKey(item: ScannedItem): string {
  return JSON.stringify([item.kind, item.url, item.nativeUri, item.size, item.mtime]);
}

/** Get (or generate) a downscaled thumbnail URL for a scanned item. */
export function getThumb(item: ScannedItem): Promise<string> {
  // Never reuse a thumbnail tied to a different original source.
  const sourceKey = thumbnailSourceKey(item);
  const hit = cache.get(item.id);
  if (hit?.sourceKey === sourceKey &&
      (hit.retryAfter === undefined || Date.now() < hit.retryAfter)) {
    touch(item.id, hit);
    return Promise.resolve(hit.url);
  }
  if (hit) {
    releaseEntry(hit);
    cache.delete(item.id);
  }
  const existing = inFlight.get(item.id);
  if (existing?.sourceKey === sourceKey) return existing.promise;

  // Schedule work in a microtask, AFTER registering the current operation.
  // Previously the synchronous native-image path completed its finally
  // before the inFlight.set below and leaked a settled promise per image.
  const pending = {} as PendingThumb;
  pending.sourceKey = sourceKey;
  const current = () => inFlight.get(item.id) === pending;
  const publish = (url: string, owned: boolean, retryAfter?: number): string => {
    if (!current()) {
      // A late result must neither resurrect a removed picture nor overwrite
      // a newer thumbnail. Its private URL belongs to us, so reclaim it.
      if (owned && url.startsWith("blob:")) URL.revokeObjectURL(url);
      return item.url;
    }
    touch(item.id, { url, owned, sourceKey, retryAfter });
    return url;
  };

  pending.promise = Promise.resolve().then(async () => {
    try {
      if (!current()) return item.url;
      // Removed media may still be queued behind both decoder permits.
      const decodeVideo = (work: () => Promise<Blob>) => withVideoDecoder(() => {
        if (!current()) throw new Error("Thumbnail no longer current");
        return work();
      });
      const nativeUri = item.nativeUri
        ? mediaUriForSharing(item.nativeUri, item.kind) : null;
      if (nativeUri) {
        const decode = item.kind === "video" ? withVideoDecoder : withImageDecoder;
        let blob: Blob | null = null;
        try {
          blob = await decode(() => {
            if (!current()) throw new Error("Thumbnail no longer current");
            return readNativeMediaThumbnail(nativeUri, item.kind);
          });
        } catch (error) {
          // Preserve image cooldown and the previous browser video-poster
          // fallback, including older native builds without this method.
          if (item.kind === "image") throw error;
        }
        if (blob) return publish(URL.createObjectURL(blob), true);
        if (!current()) return item.url;
      }
      const file = item.file;
      if (!file) {
        if (item.kind === "video") {
          const blob = await decodeVideo(() => renderVideoPosterFromUrl(item.url, false));
          return publish(URL.createObjectURL(blob), true);
        }
        return publish(item.url, false);
      }
      const blob = item.kind === "video"
        ? await decodeVideo(() => renderVideoPoster(file))
        : await withImageDecoder(() => {
            if (!current()) throw new Error("Thumbnail no longer current");
            return renderImage(file);
          });
      return publish(URL.createObjectURL(blob), true);
    } catch {
      // Unsupported/invalid decodes must not overwrite a NEWER source.
      // Cache a temporary fallback, not a permanent failure. A later tile
      // request may retry after cooldown; no timer or background decode.
      return publish(item.url, false, Date.now() + FALLBACK_RETRY_MS);
    } finally {
      if (current()) inFlight.delete(item.id);
    }
  });
  inFlight.set(item.id, pending);
  return pending.promise;
}
