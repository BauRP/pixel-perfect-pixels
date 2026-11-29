import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ shareMediaUris: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({ shareMediaUris: mock.shareMediaUris }),
}));

beforeEach(() => { vi.resetModules(); vi.resetAllMocks(); });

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
      uris, title: "Pictures", mime: "image/*",
    });
  });

  it("rejects an overlarge album before transferring thousands of URI strings", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    const uris = Array.from({ length: 1001 }, (_, i) =>
      `content://media/external/images/media/${i+1}`);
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
    mock.shareMediaUris.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    const first = shareNativeAlbum(uris, "Camera");
    expect(await shareNativeAlbum(uris, "Camera")).toBe(false);
    expect(mock.shareMediaUris).toHaveBeenCalledTimes(1);
    fail(new Error("chooser unavailable"));
    expect(await first).toBe(false);
    mock.shareMediaUris.mockResolvedValueOnce({success:true});
    expect(await shareNativeAlbum(uris, "Camera")).toBe(true);
  });
  it("does not open Android share with an empty album", async () => {
    const { shareNativeAlbum } = await import("./native-vault");
    expect(await shareNativeAlbum([], "Empty")).toBe(false);
    expect(mock.shareMediaUris).not.toHaveBeenCalled();
  });
});
