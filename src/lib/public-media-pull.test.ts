import { describe, expect, it, vi } from "vitest";
import { createPublicMediaPullReader, PUBLIC_PULL_BYTES } from "./public-media-pull";

const token = "12345678-1234-1234-1234-123456789abc";
const full = { token, offset: "0", data: btoa("x".repeat(PUBLIC_PULL_BYTES)), done: false };
const last = { token, offset: String(PUBLIC_PULL_BYTES), data: "AAH/", done: true };

describe("bounded public provider stream", () => {
  it("preserves every byte across pages from one provider stream", async () => {
    const read = vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce(last);
    const blob = await createPublicMediaPullReader(read)("uri", PUBLIC_PULL_BYTES + 3, () => {});
    expect(read.mock.calls).toEqual([
      [{ uri: "uri", token: undefined, offset: "0" }],
      [{ uri: "uri", token, offset: String(PUBLIC_PULL_BYTES) }],
    ]);
    expect(blob.size).toBe(PUBLIC_PULL_BYTES + 3);
    const tail = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(blob.slice(-3));
    });
    expect(Array.from(new Uint8Array(tail))).toEqual([0, 1, 255]);
  });
  it("rejects short, changed-token and incorrect-position receipts", async () => {
    for (const bad of [
      { ...last, offset: "0" },
      { ...last, token: "bad" },
      { ...last, data: "" },
    ]) {
      const read = vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce(bad);
      await expect(
        createPublicMediaPullReader(read)("uri", PUBLIC_PULL_BYTES + 3, () => {}),
      ).rejects.toThrow();
    }
  });
  it("allows an exact-boundary EOF for a provider with unknown size", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce({ ...last, data: "" });
    const blob = await createPublicMediaPullReader(read)("uri", undefined, () => {});
    expect(blob.size).toBe(PUBLIC_PULL_BYTES);
  });
  it("retires a source after access changes before the next page", async () => {
    let current = true;
    const read = vi.fn(async () => {
      current = false;
      return full;
    });
    await expect(
      createPublicMediaPullReader(read)("uri", undefined, () => {
        if (!current) throw Error("Access changed");
      }),
    ).rejects.toThrow("Access changed");
    expect(read).toHaveBeenCalledTimes(1);
  });
});
