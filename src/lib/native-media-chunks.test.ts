import { describe, expect, it, vi } from "vitest";
import { createNativeMediaChunkRead, NATIVE_MEDIA_CHUNK_BYTES } from "./native-media-chunks";

function stream(expected?: number, guard: () => void = () => {}) {
  let emit!: (chunk: { data: string | Blob } | null, error?: unknown) => void;
  const register = vi.fn(async (cb: typeof emit) => {
    emit = cb;
    return "callback";
  });
  const read = createNativeMediaChunkRead(register, guard, expected);
  return {
    ...read,
    emit: (data: string) => emit({ data }),
    error: (e: unknown) => emit(null, e),
    register,
  };
}

describe("bounded native media stream", () => {
  it("waits for EOF and preserves independently padded chunks byte for byte", async () => {
    const read = stream(5);
    const done = vi.fn();
    void read.task.then(done);
    read.emit("AQI=");
    read.emit("AwT/");
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    read.emit("");
    expect(new Uint8Array(await (await read.task).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4, 255]),
    );
  });
  it("rejects early EOF for a known source size", async () => {
    const read = stream(4);
    read.emit("AQI=");
    read.emit("");
    await expect(read.task).rejects.toThrow("Media changed or incomplete read");
  });
  it("drains a retired stream without decoding late bytes", async () => {
    const read = stream(4);
    const failure = expect(read.task).rejects.toThrow("Media read timed out");
    const decode = vi.spyOn(globalThis, "atob");
    try {
      read.emit("AQI=");
      read.retire(Error("Media read timed out"));
      const calls = decode.mock.calls.length;
      read.emit("AwQ=");
      expect(decode).toHaveBeenCalledTimes(calls);
      read.emit("");
      await failure;
    } finally {
      decode.mockRestore();
    }
  });
  it("rejects oversized chunks and waits for native termination", async () => {
    const read = stream();
    const done = vi.fn();
    void read.task.catch(done);
    read.emit("A".repeat(Math.ceil(NATIVE_MEDIA_CHUNK_BYTES / 3) * 4 + 20));
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    read.emit("");
    await expect(read.task).rejects.toThrow("Invalid Android media chunk");
  });
  it("does not publish an incomplete file when a native stream reports an error", async () => {
    const read = stream();
    read.emit("AQI=");
    read.error(Error("permission revoked"));
    await expect(read.task).rejects.toThrow("permission revoked");
  });
  it("checks the current Safe session on every chunk and at EOF", async () => {
    let current = true;
    const read = stream(4, () => {
      if (!current) throw Error("Vault locked");
    });
    read.emit("AQI=");
    current = false;
    read.emit("AwQ=");
    read.emit("");
    await expect(read.task).rejects.toThrow("Vault locked");
  });
});
