import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ shareMediaUris: vi.fn(), shareFile: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({ shareMediaUris: mock.shareMediaUris, shareFile: mock.shareFile }),
}));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
});

describe("Android native album share", () => {
  it("passes all MediaStore URIs without reading image/video bytes", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    mock.shareMediaUris.mockResolvedValue({ success: true });
    const uris = [
      "content://media/external/images/media/1",
      "content://media/external/video/media/2",
    ];
    expect(await shareNativeAlbum(uris, "Camera")).toBe(true);
    expect(mock.shareMediaUris).toHaveBeenCalledTimes(1);
    expect(mock.shareMediaUris).toHaveBeenCalledWith({ uris, title: "Camera", mime: "*/*" });
  });
  it("preserves requested photo/video MIME for compatible recipient apps", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    mock.shareMediaUris.mockResolvedValue({ success: true });
    const uris = ["content://media/external/images/media/1"];
    expect(await shareNativeAlbum(uris, "Pictures", "image/*")).toBe(true);
    expect(mock.shareMediaUris).toHaveBeenCalledWith({
      uris,
      title: "Pictures",
      mime: "image/*",
    });
  });

  it("rejects an overlarge album before transferring thousands of URI strings", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    const uris = Array.from(
      { length: 1001 },
      (_, i) => `content://media/external/images/media/${i + 1}`,
    );
    expect(await shareNativeAlbum(uris, "Huge", "image/*")).toBe(false);
    expect(mock.shareMediaUris).not.toHaveBeenCalled();
  });

  it("does not claim success on bridge rejection or malformed acknowledgement", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    const uris = ["content://media/external/images/media/1"];
    mock.shareMediaUris.mockRejectedValueOnce(new Error("chooser unavailable"));
    expect(await shareNativeAlbum(uris, "Camera")).toBe(false);
    mock.shareMediaUris.mockResolvedValueOnce(null);
    expect(await shareNativeAlbum(uris, "Camera")).toBe(false);
    mock.shareMediaUris.mockResolvedValueOnce({ success: "false" });
    expect(await shareNativeAlbum(uris, "Camera")).toBe(false);
    mock.shareMediaUris.mockResolvedValueOnce({ success: true });
    expect(await shareNativeAlbum(uris, "Camera")).toBe(true);
  });
  it("serializes outstanding chooser requests and releases the guard after failure", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    const uris = ["content://media/external/images/media/1"];
    let fail!: (reason: Error) => void;
    mock.shareMediaUris.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    const first = shareNativeAlbum(uris, "Camera");
    expect(await shareNativeAlbum(uris, "Camera")).toBe(false);
    expect(mock.shareMediaUris).toHaveBeenCalledTimes(1);
    fail(new Error("chooser unavailable"));
    expect(await first).toBe(false);
    mock.shareMediaUris.mockResolvedValueOnce({ success: true });
    expect(await shareNativeAlbum(uris, "Camera")).toBe(true);
  });
  it("does not open Android share with an empty album", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    expect(await shareNativeAlbum([], "Empty")).toBe(false);
    expect(mock.shareMediaUris).not.toHaveBeenCalled();
  });
});

describe("single-file and album chooser exclusion", () => {
  it("does not open an album chooser while a single file is being shared, and retries after failure", async () => {
    const { shareNative, shareNativeAlbum } = await import("./native-vault");
    const path = "content://media/external/images/media/1";
    let fail!: (error: Error) => void;
    mock.shareFile.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    const first = shareNative({ path });
    expect(await shareNativeAlbum([path], "Album")).toBe(false);
    expect(mock.shareMediaUris).not.toHaveBeenCalled();
    fail(new Error("chooser unavailable"));
    expect(await first).toBe(false);
    mock.shareMediaUris.mockResolvedValueOnce({ success: true });
    expect(await shareNativeAlbum([path], "Album")).toBe(true);
  });
  it("does not accept malformed single-file acknowledgements or open a second chooser", async () => {
    const { shareNative, shareNativeAlbum } = await import("./native-vault");
    const path = "content://media/external/images/media/1";
    let finish!: (value: { success: boolean }) => void;
    mock.shareMediaUris.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const first = shareNativeAlbum([path], "Album");
    expect(await shareNative({ path })).toBe(false);
    expect(mock.shareFile).not.toHaveBeenCalled();
    finish({ success: true });
    expect(await first).toBe(true);
    mock.shareFile.mockResolvedValueOnce({ success: "false" });
    expect(await shareNative({ path })).toBe(false);
    mock.shareFile.mockResolvedValueOnce({ success: true });
    expect(await shareNative({ path })).toBe(true);
  });
});

it("rejects a mixed invalid album before opening any native chooser", async () => {
  const { shareNativeAlbum } = await import("./native-vault");
  const photo = "content://media/external/images/media/1";
  for (const invalid of [
    "content://private.app/images/media/2",
    "content://media/external/file/2",
    photo + "?extra=1",
    photo + "\n",
  ])
    expect(await shareNativeAlbum([photo, invalid], "Album")).toBe(false);
  expect(mock.shareMediaUris).not.toHaveBeenCalled();
});

it("shares each selected public URI once in the original selection order", async () => {
  const { shareNativeAlbum } = await import("./native-vault");
  const a = "content://media/external/images/media/1",
    b = "content://media/external_primary/video/media/2";
  mock.shareMediaUris.mockResolvedValue({ success: true });
  expect(await shareNativeAlbum([b, a, b], "Album")).toBe(true);
  expect(mock.shareMediaUris).toHaveBeenCalledWith({ uris: [b, a], title: "Album", mime: "*/*" });
});

it("rejects empty or malformed explicit share bytes before opening Android chooser", async () => {
  const { shareNative } = await import("./native-vault");
  const path = "content://media/external/images/media/1";
  for (const base64 of ["", "A", "AQ==AQ==", "AQ!D"])
    expect(await shareNative({ path, base64 })).toBe(false);
  expect(await shareNative({})).toBe(false);
  expect(mock.shareFile).not.toHaveBeenCalled();
  mock.shareFile.mockResolvedValueOnce({ success: true });
  expect(await shareNative({ base64: "AQID", name: "photo.jpg", mime: "image/jpeg" })).toBe(true);
  expect(mock.shareFile).toHaveBeenCalledTimes(1);
  expect(mock.shareFile).toHaveBeenCalledWith({
    base64: "AQID",
    name: "photo.jpg",
    mime: "image/jpeg",
    expectedBytes: 3,
  });
});

it("does not send an album under a conflicting photo or video type", async () => {
  const { shareNativeAlbum } = await import("./native-vault");
  const image = "content://media/external/images/media/1",
    video = "content://media/external/video/media/2";
  expect(await shareNativeAlbum([image, video], "Mixed", "image/*")).toBe(false);
  expect(await shareNativeAlbum([image], "Wrong", "video/*")).toBe(false);
  expect(mock.shareMediaUris).not.toHaveBeenCalled();
  mock.shareMediaUris.mockResolvedValue({ success: true });
  expect(await shareNativeAlbum([video], "Videos", "video/*")).toBe(true);
  expect(await shareNativeAlbum([image, video], "Mixed", "*/*")).toBe(true);
});

it("rejects an album with conflicting aliases of one public row at the final bridge boundary", async () => {
  const { shareNativeAlbum } = await import("./native-vault");
  const photo = "content://media/external_primary/images/media/17";
  const video = "content://media/external_primary/video/media/17";
  expect(await shareNativeAlbum([photo, video], "Mixed")).toBe(false);
  expect(mock.shareMediaUris).not.toHaveBeenCalled();
  mock.shareMediaUris.mockResolvedValue({ success: true });
  const card = "content://media/external_ABCD-1234/video/media/17";
  expect(await shareNativeAlbum([photo, card], "Mixed")).toBe(true);
  expect(mock.shareMediaUris).toHaveBeenCalledWith({
    uris: [photo, card],
    title: "Mixed",
    mime: "*/*",
  });
});

it("rejects invalid runtime album MIME instead of granting an unintended chooser", async () => {
  const { shareNativeAlbum } = await import("./native-vault");
  const photo = "content://media/external/images/media/1";
  expect(await shareNativeAlbum([photo], "Album", "text/plain" as "*/*")).toBe(false);
  expect(mock.shareMediaUris).not.toHaveBeenCalled();
});

it("applies the Android chooser limit to unique grants without truncating the selection", async () => {
  const { shareNativeAlbum } = await import("./native-vault");
  const photos = Array.from(
    { length: 1000 },
    (_, i) => "content://media/external/images/media/" + (i + 1),
  );
  mock.shareMediaUris.mockResolvedValue({ success: true });
  expect(await shareNativeAlbum([photos[0], ...photos, photos[999]], "Album", "image/*")).toBe(
    true,
  );
  expect(mock.shareMediaUris).toHaveBeenCalledWith({
    uris: photos,
    title: "Album",
    mime: "image/*",
  });
  expect(
    await shareNativeAlbum(
      [...photos, "content://media/external/images/media/1001"],
      "Album",
      "image/*",
    ),
  ).toBe(false);
  expect(mock.shareMediaUris).toHaveBeenCalledTimes(1);
});
