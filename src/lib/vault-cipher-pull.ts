import { createBoundedSnapshotReader } from "./single-flight-refresh";

/** One ordinary native response per request; no retained plugin callback or
 * platform-dependent EOF convention. Only private encrypted bytes cross. */
export const SAFE_PULL_BYTES = 192 * 1024;
type Receipt = { offset: string; size: string; data: string };
type Read = (request: { path: string; offset: string; size: string }) => Promise<Receipt>;

export function createSafeCipherPullReader(read: Read) {
  let request: { path: string; offset: string; size: string };
  const bounded = createBoundedSnapshotReader(() => read(request), 30_000, 2);
  return async (
    path: string,
    size: number,
    consume: (bytes: string, offset: number) => void,
    assertCurrent: () => void,
  ): Promise<void> => {
    if (!Number.isSafeInteger(size) || size < 16) throw Error("Invalid encrypted Safe length");
    const deadline = Date.now() + 600_000;
    for (let offset = 0; offset < size; offset += SAFE_PULL_BYTES) {
      assertCurrent();
      if (Date.now() >= deadline) throw Error("Encrypted Safe read timed out");
      request = { path, offset: String(offset), size: String(size) };
      const reply = await bounded();
      assertCurrent();
      if (Date.now() >= deadline) throw Error("Encrypted Safe read timed out");
      const count = Math.min(SAFE_PULL_BYTES, size - offset);
      if (
        !reply ||
        reply.offset !== String(offset) ||
        reply.size !== String(size) ||
        typeof reply.data !== "string" ||
        reply.data.length !== Math.ceil(count / 3) * 4
      )
        throw Error("Invalid encrypted Safe chunk receipt");
      const bytes = atob(reply.data);
      if (bytes.length !== count) throw Error("Encrypted Safe copy could not be verified");
      consume(bytes, offset);
      // Avoid monopolizing the WebView while comparing or filling buffers.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    assertCurrent();
  };
}
