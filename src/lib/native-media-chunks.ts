/** Native Filesystem.readFileInChunks delivers independently encoded chunks
 * followed by an empty data string. Registration is not EOF. Keep the
 * physical operation pending after logical cancellation until native EOF
 * or error, so a stalled callback cannot multiply large reads. */
export const NATIVE_MEDIA_CHUNK_BYTES = 768 * 1024;
type Chunk = { data: string | Blob };
type Start = (callback: (chunk: Chunk | null, error?: unknown) => void) => Promise<string>;

export function createNativeMediaChunkRead(
  start: Start,
  assertCurrent: () => void,
  expectedBytes?: number,
): { task: Promise<Blob>; retire: (error: unknown) => void } {
  let retired = false;
  let settled = false;
  let failure: unknown;
  let total = 0;
  const parts: Blob[] = [];
  const retire = (error: unknown) => {
    if (settled || retired) return;
    retired = true;
    failure = error;
    parts.length = 0;
  };
  const task = new Promise<Blob>((resolve, reject) => {
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      try {
        if (retired) throw failure;
        if (error !== undefined) throw error;
        assertCurrent();
        if (expectedBytes !== undefined && total !== expectedBytes)
          throw Error("Media changed or incomplete read");
        resolve(new Blob(parts));
      } catch (e) {
        reject(e);
      } finally {
        parts.length = 0;
      }
    };
    const receive = (chunk: Chunk | null, error?: unknown) => {
      if (settled) return;
      if (error != null) {
        finish(error);
        return;
      }
      if (chunk?.data === "") {
        finish();
        return;
      }
      // Retired streams drain without retaining or decoding any further data.
      if (retired) return;
      try {
        assertCurrent();
        const data = chunk?.data;
        if (
          typeof data !== "string" ||
          !data ||
          data.length > Math.ceil(NATIVE_MEDIA_CHUNK_BYTES / 3) * 4 + 16
        )
          throw Error("Invalid Android media chunk");
        const decoded = atob(data);
        if (
          !decoded.length ||
          decoded.length > NATIVE_MEDIA_CHUNK_BYTES ||
          (expectedBytes !== undefined && total + decoded.length > expectedBytes)
        )
          throw Error("Media changed or incomplete read");
        const bytes = new Uint8Array(decoded.length);
        try {
          for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
          parts.push(new Blob([bytes]));
          total += bytes.length;
        } finally {
          bytes.fill(0);
        }
      } catch (e) {
        retire(e);
      }
    };
    try {
      assertCurrent();
      // A successful callback ID does not establish that any bytes arrived.
      void Promise.resolve(start(receive)).catch((error) => finish(error));
    } catch (error) {
      finish(error);
    }
  });
  return { task, retire };
}
