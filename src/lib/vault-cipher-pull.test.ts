import { describe, expect, it, vi } from "vitest";
import { createSafeCipherPullReader, SAFE_PULL_BYTES } from "./vault-cipher-pull";

type Request = { path: string; offset: string; size: string };
function reply(request: Request) {
  const count = Math.min(SAFE_PULL_BYTES, Number(request.size) - Number(request.offset));
  return { offset: request.offset, size: request.size, data: btoa("x".repeat(count)) };
}

describe("ordinary native Safe chunk receipts", () => {
  it("reads exactly the expected bytes without a separate EOF callback", async () => {
    const read = vi.fn(async (request: Request) => reply(request));
    const consume = vi.fn();
    const pull = createSafeCipherPullReader(read);
    await pull("private", SAFE_PULL_BYTES + 17, consume, () => {});
    expect(read.mock.calls.map(([r]) => r.offset)).toEqual(["0", String(SAFE_PULL_BYTES)]);
    expect(consume.mock.calls.map(([data, offset]) => [data.length, offset])).toEqual([
      [SAFE_PULL_BYTES, 0],
      [17, SAFE_PULL_BYTES],
    ]);
  });
  it("rejects a wrong offset, size, or truncated payload before consuming", async () => {
    for (const bad of [{ offset: "1" }, { size: "17" }, { data: "eA==" }]) {
      const read = vi.fn(async (request: Request) => ({ ...reply(request), ...bad }));
      const consume = vi.fn();
      await expect(
        createSafeCipherPullReader(read)("private", 16, consume, () => {}),
      ).rejects.toThrow();
      expect(consume).not.toHaveBeenCalled();
    }
  });
  it("never processes another chunk after authorization is retired", async () => {
    let current = true;
    const read = vi.fn(async (request: Request) => {
      current = false;
      return reply(request);
    });
    const consume = vi.fn();
    await expect(
      createSafeCipherPullReader(read)("private", 16, consume, () => {
        if (!current) throw Error("locked");
      }),
    ).rejects.toThrow("locked");
    expect(consume).not.toHaveBeenCalled();
  });
  it("caps physically unanswered requests even after timeout", async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(() => new Promise<ReturnType<typeof reply>>(() => {}));
      const pull = createSafeCipherPullReader(read);
      const first = expect(
        pull(
          "a",
          16,
          () => {},
          () => {},
        ),
      ).rejects.toThrow("timeout");
      const second = expect(
        pull(
          "b",
          16,
          () => {},
          () => {},
        ),
      ).rejects.toThrow("timeout");
      await vi.advanceTimersByTimeAsync(30_000);
      await first;
      await second;
      await expect(
        pull(
          "c",
          16,
          () => {},
          () => {},
        ),
      ).rejects.toThrow("busy");
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
