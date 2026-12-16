import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ restore: vi.fn(), save: vi.fn(), wallpaper: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({
    restoreFile: mock.restore,
    saveImage: mock.save,
    setWallpaper: mock.wallpaper,
  }),
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
});
const input = { base64: "bmV3", name: "photo.jpg", mime: "image/jpeg", expectedBytes: 3 };
const path = "content://media/external/images/media/1";
describe("complete native Safe restore acknowledgement", () => {
  it("requires both a public destination and exact written length", async () => {
    const { restoreToPublic } = await import("./native-vault");
    for (const result of [
      { path },
      { path, bytesWritten: 2 },
      { path, bytesWritten: 4 },
      { path, bytesWritten: "3" },
      { path: "/data/private/photo.jpg", bytesWritten: 3 },
    ]) {
      mock.restore.mockResolvedValueOnce(result);
      await expect(restoreToPublic(input)).rejects.toThrow("complete published");
    }
    mock.restore.mockResolvedValueOnce({ path, bytesWritten: 3 });
    await expect(restoreToPublic(input)).resolves.toBe(path);
    expect(mock.restore).toHaveBeenLastCalledWith(input);
  });
  it("requires a MediaStore receipt in the requested photo or video collection", async () => {
    const { restoreToPublic } = await import("./native-vault");
    const video = "content://media/external/video/media/2";
    mock.restore.mockResolvedValueOnce({ path: video, bytesWritten: 3 });
    await expect(restoreToPublic(input)).rejects.toThrow("complete published");
    mock.restore.mockResolvedValueOnce({ path, bytesWritten: 3 });
    await expect(restoreToPublic({ ...input, mime: "video/mp4" })).rejects.toThrow(
      "complete published",
    );
    mock.restore.mockResolvedValueOnce({ path: video, bytesWritten: 3 });
    await expect(restoreToPublic({ ...input, mime: "video/mp4" })).resolves.toBe(video);
    mock.restore.mockResolvedValueOnce({
      path: "/storage/emulated/0/Movies/clip.mp4",
      bytesWritten: 3,
    });
    await expect(restoreToPublic({ ...input, mime: "video/mp4" })).resolves.toBe(
      "/storage/emulated/0/Movies/clip.mp4",
    );
  });
  it("rejects a legacy public receipt in the wrong album", async () => {
    const { restoreToPublic } = await import("./native-vault");
    const request = { ...input, relativePath: "DCIM/Camera/" };
    mock.restore.mockResolvedValueOnce({
      path: "/storage/emulated/0/Pictures/photo.jpg",
      bytesWritten: 3,
    });
    await expect(restoreToPublic(request)).rejects.toThrow("complete published");
    mock.restore.mockResolvedValueOnce({
      path: "/storage/emulated/0/DCIM/Camera/photo.jpg",
      bytesWritten: 3,
    });
    await expect(restoreToPublic(request)).resolves.toBe(
      "/storage/emulated/0/DCIM/Camera/photo.jpg",
    );
  });
  it("rejects invalid sizes before calling the native writer", async () => {
    const { restoreToPublic } = await import("./native-vault");
    for (const expectedBytes of [0, -1, NaN, 1.5]) {
      await expect(restoreToPublic({ ...input, expectedBytes })).rejects.toThrow(
        "Invalid restored",
      );
    }
    expect(mock.restore).not.toHaveBeenCalled();
  });
});

describe("verified edited image export", () => {
  it("passes the exact decoded length and accepts only a complete public image receipt", async () => {
    const { saveEditedImage } = await import("./native-vault");
    mock.save.mockResolvedValueOnce({ path, bytesWritten: 2 });
    expect(await saveEditedImage("AQI=", "edited.jpg")).toBe(path);
    expect(mock.save).toHaveBeenLastCalledWith({
      base64: "AQI=",
      name: "edited.jpg",
      mime: "image/jpeg",
      expectedBytes: 2,
    });
    mock.save.mockResolvedValueOnce({
      path: "/storage/emulated/0/Pictures/NovaGallery/edited.jpg",
      bytesWritten: 1,
    });
    expect(await saveEditedImage("AQ==", "edited.jpg")).toContain("/Pictures/NovaGallery/");
  });
  it("does not submit an edited gallery export after its original authorization expires", async () => {
    const { saveEditedImage } = await import("./native-vault");
    await expect(saveEditedImage("AQI=", "edited.jpg", "image/jpeg", () => false)).rejects.toThrow(
      "Media access changed",
    );
    expect(mock.save).not.toHaveBeenCalled();
    mock.save.mockResolvedValueOnce({ path, bytesWritten: 2 });
    await expect(saveEditedImage("AQI=", "edited.jpg", "image/jpeg", () => true)).resolves.toBe(
      path,
    );
    expect(mock.save).toHaveBeenCalledTimes(1);
    expect(mock.save).toHaveBeenCalledWith({
      base64: "AQI=",
      name: "edited.jpg",
      mime: "image/jpeg",
      expectedBytes: 2,
      publicMedia: true,
    });
  });
  it("rejects incomplete and wrong-collection export confirmations", async () => {
    const { saveEditedImage } = await import("./native-vault");
    for (const receipt of [
      null,
      { path },
      { path, bytesWritten: 1 },
      { path, bytesWritten: 3 },
      { path: "content://media/external/video/media/1", bytesWritten: 2 },
      { path: "/storage/emulated/0/Android/data/private/edited.jpg", bytesWritten: 2 },
    ]) {
      mock.save.mockResolvedValueOnce(receipt);
      await expect(saveEditedImage("AQI=", "edited.jpg")).rejects.toThrow("complete published");
    }
  });
  it("does not call the native writer with malformed or empty encoded images", async () => {
    const { saveEditedImage } = await import("./native-vault");
    for (const encoded of ["", "A", "====", "AQ==AQ==", "AQ!D", "AQI"])
      await expect(saveEditedImage(encoded, "edited.jpg")).rejects.toThrow("Invalid edited");
    await expect(saveEditedImage("AQID", "edited.jpg", "video/mp4")).rejects.toThrow(
      "Invalid edited",
    );
    expect(mock.save).not.toHaveBeenCalled();
  });
});

it("rejects malformed or mismatched restored bytes before creating public media", async () => {
  const { restoreToPublic } = await import("./native-vault");
  for (const base64 of ["AQI=", "AQIDBA==", "AQ==AQ==", "AQ!D", ""])
    await expect(restoreToPublic({ ...input, base64 })).rejects.toThrow(
      "Invalid restored media data",
    );
  expect(mock.restore).not.toHaveBeenCalled();
});

it("requires an actual wallpaper success receipt and retries only with supplied bytes", async () => {
  const { setWallpaper, setWallpaperSafely } = await import("./native-vault");
  mock.wallpaper.mockResolvedValueOnce({ success: "false" });
  expect(await setWallpaper({ path })).toBe(false);
  mock.wallpaper.mockRejectedValueOnce(new Error("unavailable"));
  expect(await setWallpaper({ path })).toBe(false);
  const getBase64 = vi.fn(async () => "AQID");
  mock.wallpaper
    .mockResolvedValueOnce({ success: "false" })
    .mockResolvedValueOnce({ success: true });
  expect(await setWallpaperSafely({ path, getBase64 })).toBe(true);
  expect(getBase64).toHaveBeenCalledTimes(1);
  mock.wallpaper.mockResolvedValueOnce({ success: true });
  expect(await setWallpaperSafely({ path, getBase64 })).toBe(true);
  expect(getBase64).toHaveBeenCalledTimes(1);
  mock.wallpaper.mockResolvedValueOnce({ success: "true" });
  expect(await setWallpaperSafely({ getBase64 })).toBe(false);
});

it("does not transfer malformed wallpaper data or invoke the native decoder for an empty source", async () => {
  const { setWallpaper, setWallpaperSafely } = await import("./native-vault");
  for (const base64 of ["", "A", "AQ==AQ==", "AQ!D"]) {
    expect(await setWallpaper({ base64 })).toBe(false);
    expect(await setWallpaperSafely({ getBase64: async () => base64 })).toBe(false);
  }
  expect(await setWallpaper({})).toBe(false);
  expect(mock.wallpaper).not.toHaveBeenCalled();
  mock.wallpaper.mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
  expect(await setWallpaperSafely({ path, getBase64: async () => "AQID" })).toBe(true);
  expect(mock.wallpaper).toHaveBeenCalledTimes(2);
});

it("serializes wallpaper requests across the whole native path and encoded fallback", async () => {
  const { setWallpaper, setWallpaperSafely } = await import("./native-vault");
  let finish!: (value: { success: boolean }) => void;
  mock.wallpaper.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mock.wallpaper.mockResolvedValueOnce({ success: true });
  const pending = setWallpaperSafely({ path, getBase64: async () => "AQID" });
  expect(await setWallpaper({ path })).toBe(false);
  expect(await setWallpaperSafely({ path })).toBe(false);
  expect(mock.wallpaper).toHaveBeenCalledTimes(1);
  finish({ success: false });
  expect(await pending).toBe(true);
  expect(mock.wallpaper).toHaveBeenCalledTimes(2);
  mock.wallpaper.mockResolvedValueOnce({ success: true });
  expect(await setWallpaper({ path })).toBe(true);
});

it("validates and normalizes the restored media MIME before public writing", async () => {
  const { restoreToPublic } = await import("./native-vault");
  for (const mime of ["", "text/plain", "image/", "video/mp4; x=1", "image/*", "image/jpeg\n"]) {
    await expect(restoreToPublic({ ...input, mime })).rejects.toThrow(
      "Invalid restored media type",
    );
  }
  expect(mock.restore).not.toHaveBeenCalled();
  const video = "content://media/external/video/media/7";
  mock.restore.mockResolvedValueOnce({ path: video, bytesWritten: 3 });
  await expect(restoreToPublic({ ...input, mime: "VIDEO/MP4" })).resolves.toBe(video);
  expect(mock.restore).toHaveBeenLastCalledWith({ ...input, mime: "video/mp4" });
});

it("prevents overlapping public restore and edit writes and releases the guard after a failed receipt", async () => {
  const { restoreToPublic, saveEditedImage } = await import("./native-vault");
  let finish!: (receipt: { path: string; bytesWritten: number }) => void;
  mock.restore.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = restoreToPublic(input);
  await expect(saveEditedImage("AQI=", "edited.jpg")).rejects.toThrow("already running");
  await expect(restoreToPublic(input)).rejects.toThrow("already running");
  expect(mock.restore).toHaveBeenCalledTimes(1);
  expect(mock.save).not.toHaveBeenCalled();
  finish({ path: "/storage/emulated/0/DCIM", bytesWritten: 3 });
  await expect(pending).rejects.toThrow("complete published");
  mock.save.mockResolvedValueOnce({ path, bytesWritten: 2 });
  expect(await saveEditedImage("AQI=", "edited.jpg", "IMAGE/JPEG")).toBe(path);
  expect(mock.save).toHaveBeenLastCalledWith({
    base64: "AQI=",
    name: "edited.jpg",
    mime: "image/jpeg",
    expectedBytes: 2,
  });
});

it("releases the public writer after a native exception and rejects whitespace MIME", async () => {
  const { restoreToPublic, saveEditedImage } = await import("./native-vault");
  await expect(saveEditedImage("AQI=", "edited.jpg", "image/jpeg\n")).rejects.toThrow(
    "Invalid edited",
  );
  expect(mock.save).not.toHaveBeenCalled();
  mock.save.mockRejectedValueOnce(Error("storage unavailable"));
  await expect(saveEditedImage("AQI=", "edited.jpg")).rejects.toThrow("storage unavailable");
  mock.restore.mockResolvedValueOnce({ path, bytesWritten: 3 });
  expect(await restoreToPublic(input)).toBe(path);
});
