import { describe, expect, it, vi } from "vitest";
import { streamSafeRestore, RESTORE_CHUNK_BYTES } from "./safe-restore-stream";

const token = "12345678-1234-1234-1234-123456789abc";
function fixture() {
  const bytes = new Uint8Array(RESTORE_CHUNK_BYTES + 7);
  bytes[0] = 255;
  bytes[RESTORE_CHUNK_BYTES - 1] = 42;
  bytes[bytes.length - 1] = 128;
  const blob = new Blob([bytes]);
  const options = { name: "video.mp4", mime: "video/mp4", expectedBytes: bytes.length };
  const bridge = {
    beginRestoreStream: vi.fn(async () => ({ token })),
    appendRestoreStream: vi.fn(
      async (request: { token: string; offset: string; data: string }) => ({
        offset: String(Number(request.offset) + atob(request.data).length),
      }),
    ),
    finishRestoreStream: vi.fn(async () => ({
      path: "content://media/external/video/media/1",
      bytesWritten: bytes.length,
    })),
    cancelRestoreStream: vi.fn(async () => {}),
  };
  return { blob, options, bridge, bytes };
}

describe("bounded Safe restore writer", () => {
  it("sends bounded independently encoded chunks and finishes only at exact length", async () => {
    const { blob, options, bridge, bytes } = fixture();
    await expect(streamSafeRestore(blob, options, bridge, () => {})).resolves.toMatchObject({
      bytesWritten: bytes.length,
    });
    const requests = bridge.appendRestoreStream.mock.calls.map(([request]) => request);
    expect(requests.map((request) => request.offset)).toEqual(["0", String(RESTORE_CHUNK_BYTES)]);
    expect(requests.map((request) => atob(request.data).length)).toEqual([RESTORE_CHUNK_BYTES, 7]);
    const decoded = requests.map((request) => atob(request.data)).join("");
    expect(decoded.charCodeAt(0)).toBe(255);
    expect(decoded.charCodeAt(RESTORE_CHUNK_BYTES - 1)).toBe(42);
    expect(decoded.charCodeAt(bytes.length - 1)).toBe(128);
    expect(bridge.finishRestoreStream).toHaveBeenCalledTimes(1);
    expect(bridge.cancelRestoreStream).not.toHaveBeenCalled();
  });

  it("cancels before publication if an offset receipt is wrong", async () => {
    const { blob, options, bridge } = fixture();
    bridge.appendRestoreStream.mockResolvedValueOnce({ offset: "0" });
    await expect(streamSafeRestore(blob, options, bridge, () => {})).rejects.toThrow("receipt");
    expect(bridge.finishRestoreStream).not.toHaveBeenCalled();
    expect(bridge.cancelRestoreStream).toHaveBeenCalledWith({ token });
  });

  it("never finishes after the Safe session changes", async () => {
    const { blob, options, bridge } = fixture();
    let current = true;
    bridge.appendRestoreStream.mockImplementationOnce(async () => {
      current = false;
      return { offset: String(RESTORE_CHUNK_BYTES) };
    });
    await expect(
      streamSafeRestore(blob, options, bridge, () => {
        if (!current) throw Error("Safe locked");
      }),
    ).rejects.toThrow("Safe locked");
    expect(bridge.finishRestoreStream).not.toHaveBeenCalled();
    expect(bridge.cancelRestoreStream).toHaveBeenCalledWith({ token });
  });

  it("rejects uncertain publication and does not retry the write", async () => {
    const { blob, options, bridge } = fixture();
    bridge.finishRestoreStream.mockResolvedValueOnce({ path: "", bytesWritten: 0 });
    await expect(streamSafeRestore(blob, options, bridge, () => {})).rejects.toThrow("publication");
    expect(bridge.finishRestoreStream).toHaveBeenCalledTimes(1);
    expect(bridge.cancelRestoreStream).toHaveBeenCalledWith({ token });
  });
});
