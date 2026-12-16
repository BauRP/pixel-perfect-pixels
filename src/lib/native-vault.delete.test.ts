import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ nativeDelete: vi.fn(), nativeRestore: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({ deleteOriginals: mock.nativeDelete, restoreFile: mock.nativeRestore }),
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
});

describe("one outstanding system delete confirmation", () => {
  it("does not replace a pending delete with a second request", async () => {
    let finish!: (value: { deleted: string[]; failed: string[] }) => void;
    mock.nativeDelete.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { deleteOriginals } = await import("./native-vault");
    const first = deleteOriginals(["content://media/one"]);
    expect(await deleteOriginals(["content://media/two"])).toEqual({
      deleted: [],
      failed: ["content://media/two"],
    });
    expect(mock.nativeDelete).toHaveBeenCalledTimes(1);
    finish({ deleted: ["content://media/one"], failed: [] });
    expect(await first).toEqual({ deleted: ["content://media/one"], failed: [] });
    mock.nativeDelete.mockResolvedValueOnce({ deleted: ["content://media/three"], failed: [] });
    expect(await deleteOriginals(["content://media/three"])).toEqual({
      deleted: ["content://media/three"],
      failed: [],
    });
    expect(mock.nativeDelete).toHaveBeenCalledTimes(2);
  });
  it("releases the guard after an OS rejection", async () => {
    mock.nativeDelete.mockRejectedValueOnce(new Error("denied"));
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(["content://media/one"])).toEqual({
      deleted: [],
      failed: ["content://media/one"],
    });
    mock.nativeDelete.mockResolvedValueOnce({ deleted: ["content://media/two"], failed: [] });
    expect(await deleteOriginals(["content://media/two"])).toEqual({
      deleted: ["content://media/two"],
      failed: [],
    });
  });
  it("accepts only actually requested native deletion confirmations", async () => {
    mock.nativeDelete.mockResolvedValueOnce({
      deleted: ["content://media/one", "content://media/foreign"],
      failed: [],
    });
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(["content://media/one", "content://media/two"])).toEqual({
      deleted: ["content://media/one"],
      failed: ["content://media/two"],
    });
  });
  it("rejects conflicting deletion receipts and retains invalid inputs as failed", async () => {
    mock.nativeDelete.mockResolvedValueOnce({
      deleted: ["content://media/one", "content://media/two"],
      failed: ["content://media/one"],
    });
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(["", "content://media/one", "content://media/two"])).toEqual({
      deleted: ["content://media/two"],
      failed: ["", "content://media/one"],
    });
  });
  it("does not trust an incomplete acknowledgement or send an empty native request", async () => {
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(["", ""])).toEqual({ deleted: [], failed: [""] });
    expect(mock.nativeDelete).not.toHaveBeenCalled();
    const path = "content://media/one";
    for (const response of [
      { deleted: [path] },
      { deleted: [path], failed: null },
      { deleted: [path, 7], failed: [] },
      { deleted: [path], failed: [false] },
    ]) {
      mock.nativeDelete.mockResolvedValueOnce(response);
      expect(await deleteOriginals([path])).toEqual({ deleted: [], failed: [path] });
    }
    mock.nativeDelete.mockResolvedValueOnce({ deleted: [path], failed: [] });
    expect(await deleteOriginals([path])).toEqual({ deleted: [path], failed: [] });
  });
  it("treats malformed native delete replies as unconfirmed, then permits retry", async () => {
    mock.nativeDelete.mockResolvedValueOnce({ deleted: null, failed: [] });
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(["content://media/one"])).toEqual({
      deleted: [],
      failed: ["content://media/one"],
    });
    mock.nativeDelete.mockResolvedValueOnce({
      deleted: ["content://media/one"],
      failed: [],
    });
    expect(await deleteOriginals(["content://media/one"])).toEqual({
      deleted: ["content://media/one"],
      failed: [],
    });
  });
});

describe("native restore acknowledgement", () => {
  const request = { base64: "AQID", name: "photo.jpg", mime: "image/jpeg", expectedBytes: 3 };
  it("accepts published scoped URI and legacy absolute paths", async () => {
    const { restoreToPublic } = await import("./native-vault");
    mock.nativeRestore.mockResolvedValueOnce({
      path: "content://media/external/images/media/77",
      bytesWritten: 3,
    });
    await expect(restoreToPublic(request)).resolves.toBe(
      "content://media/external/images/media/77",
    );
    mock.nativeRestore.mockResolvedValueOnce({
      path: "/storage/emulated/0/DCIM/photo.jpg",
      bytesWritten: 3,
    });
    await expect(restoreToPublic({ ...request, relativePath: "DCIM" })).resolves.toBe(
      "/storage/emulated/0/DCIM/photo.jpg",
    );
    mock.nativeRestore.mockResolvedValueOnce({
      path: "/storage/emulated/0/Pictures/photo.jpg",
      bytesWritten: 3,
    });
    await expect(restoreToPublic(request)).resolves.toBe("/storage/emulated/0/Pictures/photo.jpg");
    mock.nativeRestore.mockResolvedValueOnce({
      path: "content://media/external_primary/video/media/321",
      bytesWritten: 3,
    });
    await expect(
      restoreToPublic({ ...request, name: "video.mp4", mime: "video/mp4" }),
    ).resolves.toBe("content://media/external_primary/video/media/321");
  });
  it("rejects a published URI from the wrong media collection in either direction", async () => {
    const { restoreToPublic } = await import("./native-vault");
    mock.nativeRestore.mockResolvedValueOnce({
      path: "content://media/external/video/media/321",
      bytesWritten: 3,
    });
    await expect(restoreToPublic(request)).rejects.toThrow("did not confirm");
    mock.nativeRestore.mockResolvedValueOnce({
      path: "content://media/external/images/media/321",
      bytesWritten: 3,
    });
    await expect(
      restoreToPublic({ ...request, name: "video.mp4", mime: "video/mp4" }),
    ).rejects.toThrow("did not confirm");
  });
  it("rejects fake and missing receipts so the Safe original is retained", async () => {
    const { restoreToPublic } = await import("./native-vault");
    for (const value of [
      { path: "ok" },
      { path: "" },
      {},
      null,
      { path: "content://evilprovider/secret/1" },
      { path: "content://media/external/images/media/not-an-id" },
      { path: "content://media/external/images/media/1?anything" },
      { path: "/data/data/app.private/secret.jpg" },
      { path: "/" },
      { path: "/storage/emulated/0/../private.jpg" },
      { path: "/storage/emulated/0//Pictures/photo.jpg" },
      { path: "content://media/internal/images/media/7" },
      { path: "/storage/emulated/0/Android/data/com.private/files/f.jpg" },
      { path: "/storage/emulated/0/Android/obb/com.private/blob" },
      { path: "/storage/emulated/0/DCIM\\\\photo.jpg" },
    ]) {
      mock.nativeRestore.mockResolvedValueOnce(
        value === null ? null : { ...value, bytesWritten: 3 },
      );
      await expect(restoreToPublic(request)).rejects.toThrow("did not confirm");
    }
  });
});

describe("large public deletion selections", () => {
  const paths = Array.from({ length: 1001 }, (_, i) => "content://media/external/file/" + (i + 1));
  it("processes all selected paths in order without exceeding native admission", async () => {
    mock.nativeDelete.mockImplementation(async ({ paths }) => ({ deleted: paths, failed: [] }));
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(paths)).toEqual({ deleted: paths, failed: [] });
    expect(mock.nativeDelete.mock.calls.map(([request]) => request.paths.length)).toEqual([
      500, 500, 1,
    ]);
  });
  it("stops after a partial or cancelled batch and preserves prior confirmations", async () => {
    mock.nativeDelete
      .mockImplementationOnce(async ({ paths }) => ({ deleted: paths, failed: [] }))
      .mockResolvedValueOnce({ deleted: [paths[500]], failed: [paths[501]] });
    const { deleteOriginals } = await import("./native-vault");
    const result = await deleteOriginals(paths);
    expect(result.deleted).toEqual(paths.slice(0, 501));
    expect(result.failed).toEqual(paths.slice(501));
    expect(mock.nativeDelete).toHaveBeenCalledTimes(2);
  });
  it("stops before a second batch when the first receipt includes a foreign path", async () => {
    mock.nativeDelete.mockImplementationOnce(async ({ paths }) => ({
      deleted: [...paths, "content://media/external/file/99999"],
      failed: [],
    }));
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(paths)).toEqual({
      deleted: paths.slice(0, 500),
      failed: paths.slice(500),
    });
    expect(mock.nativeDelete).toHaveBeenCalledTimes(1);
  });
  it("retains completed receipts if a later bridge call fails", async () => {
    mock.nativeDelete
      .mockImplementationOnce(async ({ paths }) => ({ deleted: paths, failed: [] }))
      .mockRejectedValueOnce(new Error("activity unavailable"));
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(paths)).toEqual({
      deleted: paths.slice(0, 500),
      failed: paths.slice(500),
    });
    expect(mock.nativeDelete).toHaveBeenCalledTimes(2);
  });
});

describe("live authorization of successive delete batches", () => {
  const paths = Array.from({ length: 501 }, (_, i) => "content://media/external/file/" + (i + 1));
  it("stops the next batch if the Safe locks or media access changes", async () => {
    let allowed = true;
    mock.nativeDelete.mockImplementationOnce(async ({ paths }) => {
      allowed = false;
      return { deleted: paths, failed: [] };
    });
    const { deleteOriginals } = await import("./native-vault");
    const guard = vi.fn(() => allowed);
    expect(await deleteOriginals(paths, guard)).toEqual({
      deleted: paths.slice(0, 500),
      failed: paths.slice(500),
    });
    expect(guard).toHaveBeenCalledTimes(2);
    expect(mock.nativeDelete).toHaveBeenCalledTimes(1);
  });
  it("never opens the initial confirmation after authorization is lost and permits retry", async () => {
    const { deleteOriginals } = await import("./native-vault");
    expect(await deleteOriginals(paths.slice(0, 1), () => false)).toEqual({
      deleted: [],
      failed: paths.slice(0, 1),
    });
    expect(mock.nativeDelete).not.toHaveBeenCalled();
    mock.nativeDelete.mockResolvedValueOnce({ deleted: paths.slice(0, 1), failed: [] });
    expect(await deleteOriginals(paths.slice(0, 1), () => true)).toEqual({
      deleted: paths.slice(0, 1),
      failed: [],
    });
  });
});

it("rejects aliases of the same public row before any destructive confirmation, even across batches", async () => {
  const { deleteOriginals } = await import("./native-vault");
  const file = "content://media/external_primary/file/17";
  const photo = "content://media/external_primary/images/media/17";
  const others = Array.from({ length: 500 }, (_, i) => "content://media/external/file/" + (i + 1));
  const paths = [file, ...others, photo];
  expect(await deleteOriginals(paths)).toEqual({ deleted: [], failed: paths });
  expect(mock.nativeDelete).not.toHaveBeenCalled();
  const card = "content://media/external_ABCD-1234/images/media/17";
  mock.nativeDelete.mockResolvedValueOnce({ deleted: [file, card], failed: [] });
  expect(await deleteOriginals([file, file, card])).toEqual({ deleted: [file, card], failed: [] });
  expect(mock.nativeDelete).toHaveBeenCalledTimes(1);
});

it("stops subsequent destructive confirmations when a native receipt repeats a path", async () => {
  const { deleteOriginals } = await import("./native-vault");
  const paths = Array.from({ length: 501 }, (_, i) => "content://media/external/file/" + (i + 1));
  mock.nativeDelete.mockImplementationOnce(async ({ paths }) => ({
    deleted: [...paths, paths[0]],
    failed: [],
  }));
  expect(await deleteOriginals(paths)).toEqual({
    deleted: paths.slice(0, 500),
    failed: paths.slice(500),
  });
  expect(mock.nativeDelete).toHaveBeenCalledTimes(1);
});
