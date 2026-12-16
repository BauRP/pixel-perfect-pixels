import { encodeSlice } from "./safe-restore-encode";

export const SAFE_RESTORE_STREAM_MIN_BYTES = 4 * 1024 * 1024;
export const RESTORE_CHUNK_BYTES = 192 * 1024;
type Options = { name: string; mime: string; relativePath?: string; expectedBytes: number };
type Bridge = {
  beginRestoreStream(options: Options): Promise<{ token: string }>;
  appendRestoreStream(options: {
    token: string;
    offset: string;
    data: string;
  }): Promise<{ offset: string }>;
  finishRestoreStream(options: { token: string }): Promise<{ path: string; bytesWritten?: number }>;
  cancelRestoreStream(options: { token: string }): Promise<void>;
};

// A lost bridge receipt must not hang the UI. Never retry a write.
async function withDeadline<T>(operation: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Restore response timed out")), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function streamSafeRestore(
  blob: Blob,
  options: Options,
  bridge: Bridge,
  assertCurrent: () => void,
): Promise<{ path: string; bytesWritten?: number }> {
  assertCurrent();
  if (
    !Number.isSafeInteger(options.expectedBytes) ||
    options.expectedBytes <= 0 ||
    blob.size !== options.expectedBytes
  )
    throw Error("Invalid restored media length");
  let token: string | undefined;
  let committed = false;
  try {
    const begin = await withDeadline(bridge.beginRestoreStream(options), 30_000);
    if (typeof begin?.token !== "string" || !/^[0-9a-f-]{36}$/.test(begin.token))
      throw Error("Invalid restore session");
    token = begin.token;
    for (let offset = 0; offset < blob.size; offset += RESTORE_CHUNK_BYTES) {
      assertCurrent();
      const slice = blob.slice(
        offset,
        Math.min(blob.size, offset + RESTORE_CHUNK_BYTES),
        blob.type,
      );
      const data = await encodeSlice(slice, assertCurrent);
      if (data.length !== Math.ceil(slice.size / 3) * 4) throw Error("Invalid restore chunk");
      assertCurrent();
      const reply = await withDeadline(
        bridge.appendRestoreStream({ token, offset: String(offset), data }),
        45_000,
      );
      assertCurrent();
      if (reply?.offset !== String(offset + slice.size)) throw Error("Invalid restore receipt");
    }
    assertCurrent();
    const receipt = await withDeadline(bridge.finishRestoreStream({ token }), 600_000);
    assertCurrent();
    if (!receipt || receipt.bytesWritten !== options.expectedBytes || !receipt.path)
      throw Error("Invalid restore publication");
    committed = true;
    return receipt;
  } finally {
    if (token && !committed) {
      try {
        await withDeadline(bridge.cancelRestoreStream({ token }), 5_000);
      } catch {
        /* native idle expiry */
      }
    }
  }
}
