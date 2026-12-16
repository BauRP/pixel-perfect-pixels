import { describe, expect, it, vi } from "vitest";
import { collectNativeMediaPages, createBoundedMediaPageReader } from "./native-media-pages";
import type { NativeMediaPage, NativeMediaRow } from "./native-vault";

const token = "12345678-1234-1234-1234-123456789abc";
function row(n: number): NativeMediaRow {
  return {
    uri: "content://media/external/file/" + n,
    name: "photo" + n + ".jpg",
    mime: "image/jpeg",
    size: 1,
    mtime: n,
    relativePath: "DCIM",
  };
}
const full: NativeMediaPage = {
  token,
  offset: 512,
  items: Array.from({ length: 511 }, (_, i) => row(i + 1)),
  skippedRows: 1,
  done: false,
  permissionChanged: false,
  permissionState: "granted",
};
const last: NativeMediaPage = {
  token,
  offset: 513,
  items: [row(513)],
  skippedRows: 0,
  done: true,
  permissionChanged: false,
  permissionState: "granted",
};
describe("native MediaStore cursor pages", () => {
  it("requests exactly one next page and publishes the complete snapshot", async () => {
    const read = vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce(last);
    const result = await collectNativeMediaPages(read, () => {});
    expect(read.mock.calls).toEqual([[{ token: undefined, offset: 0 }], [{ token, offset: 512 }]]);
    expect(result.items).toHaveLength(512);
    expect(result.skippedRows).toBe(1);
    expect(result.items[511]).toEqual(row(513));
  });
  it("discards all prior rows on native grant retirement", async () => {
    const read = vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce({
      items: [],
      permissionChanged: true,
      permissionState: "partial",
    });
    expect(await collectNativeMediaPages(read, () => {})).toEqual({
      items: [],
      permissionChanged: true,
      permissionState: "partial",
    });
  });
  it("rejects missing, repeated, malformed and oversized pages instead of accepting a partial scan", async () => {
    for (const page of [
      { ...last, token: undefined },
      { ...last, offset: 512 },
      { ...last, skippedRows: 2 },
      { ...last, token: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" },
      { ...last, done: false },
    ]) {
      const read = vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce(page);
      await expect(collectNativeMediaPages(read, () => {})).rejects.toThrow("MediaStore page");
    }
  });
  it("does not request another page after the original scan was retired", async () => {
    let current = true;
    const read = vi.fn(async () => {
      current = false;
      return full;
    });
    await expect(
      collectNativeMediaPages(read, () => {
        if (!current) throw Error("superseded");
      }),
    ).rejects.toThrow("superseded");
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("does not publish data when a page callback never returns", async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(() => new Promise<NativeMediaPage>(() => {}));
      const pending = collectNativeMediaPages(read, () => {}, 100);
      const rejected = expect(pending).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(100);
      await rejected;
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("processes each page before requesting another, without retaining a second raw index", async () => {
  const received: number[] = [];
  const read = vi
    .fn()
    .mockResolvedValueOnce(full)
    .mockImplementationOnce(async () => {
      expect(received).toEqual([511]);
      return last;
    });
  const result = await collectNativeMediaPages(
    read,
    () => {},
    120_000,
    async (rows) => {
      received.push(rows.length);
    },
  );
  expect(received).toEqual([511, 1]);
  expect(result.items).toEqual([]);
  expect(result.rowCount).toBe(512);
  expect(result.skippedRows).toBe(1);
});

it("never returns a successful partial index after a consumer fails", async () => {
  const read = vi.fn().mockResolvedValueOnce(full);
  await expect(
    collectNativeMediaPages(
      read,
      () => {},
      120_000,
      async () => {
        throw Error("normalization retired");
      },
    ),
  ).rejects.toThrow("normalization retired");
  expect(read).toHaveBeenCalledTimes(1);
});

it("consumes a synthetic 20,480-row library in bounded pages with no raw index", async () => {
  let count = 0;
  const read = vi.fn(async ({ offset }: { offset: number }) => ({
    token,
    offset: offset + 512,
    items: Array.from({ length: 512 }, (_, i) => row(offset + i + 1)),
    skippedRows: 0,
    done: offset + 512 === 20_480,
    permissionChanged: false,
    permissionState: "granted" as const,
  }));
  const result = await collectNativeMediaPages(
    read,
    () => {},
    120_000,
    async (rows) => {
      expect(rows).toHaveLength(512);
      expect(rows[0].mtime).toBe(count + 1);
      count += rows.length;
    },
  );
  expect(count).toBe(20_480);
  expect(read).toHaveBeenCalledTimes(40);
  expect(result.items).toHaveLength(0);
  expect(result.rowCount).toBe(count);
});

it("bounds physically unanswered pages across retired scans and releases only on actual reply", async () => {
  vi.useFakeTimers();
  try {
    let release!: (page: NativeMediaPage) => void;
    const read = vi
      .fn<(request: { token?: string; offset: number }) => Promise<NativeMediaPage>>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      )
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValue(last);
    const bounded = createBoundedMediaPageReader(read);
    const first = expect(bounded({ offset: 0 })).rejects.toThrow("timeout");
    const second = expect(bounded({ offset: 0 })).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(25_000);
    await first;
    await second;
    await expect(bounded({ offset: 0 })).rejects.toThrow("busy");
    expect(read).toHaveBeenCalledTimes(2);
    release(full);
    await vi.advanceTimersByTimeAsync(0);
    await expect(bounded({ offset: 512, token })).resolves.toEqual(last);
    expect(read).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
