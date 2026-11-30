import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({restore: vi.fn()}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => true},
  registerPlugin: () => ({restoreFile: mock.restore}),
}));
beforeEach(() => {vi.resetModules(); vi.resetAllMocks();});
const input = {base64:"bmV3", name:"photo.jpg", mime:"image/jpeg", expectedBytes:3};
const path = "content://media/external/images/media/1";
describe("complete native Safe restore acknowledgement", () => {
  it("requires both a public destination and exact written length", async () => {
    const {restoreToPublic} = await import("./native-vault");
    for (const result of [{path}, {path, bytesWritten:2}, {path, bytesWritten:4},
      {path, bytesWritten:"3"}, {path:"/data/private/photo.jpg", bytesWritten:3}]) {
      mock.restore.mockResolvedValueOnce(result);
      await expect(restoreToPublic(input)).rejects.toThrow("complete published");
    }
    mock.restore.mockResolvedValueOnce({path, bytesWritten:3});
    await expect(restoreToPublic(input)).resolves.toBe(path);
    expect(mock.restore).toHaveBeenLastCalledWith(input);
  });
  it("requires a MediaStore receipt in the requested photo or video collection", async () => {
    const {restoreToPublic} = await import("./native-vault");
    const video = "content://media/external/video/media/2";
    mock.restore.mockResolvedValueOnce({path:video,bytesWritten:3});
    await expect(restoreToPublic(input)).rejects.toThrow("complete published");
    mock.restore.mockResolvedValueOnce({path,bytesWritten:3});
    await expect(restoreToPublic({...input,mime:"video/mp4"})).rejects.toThrow("complete published");
    mock.restore.mockResolvedValueOnce({path:video,bytesWritten:3});
    await expect(restoreToPublic({...input,mime:"video/mp4"})).resolves.toBe(video);
    mock.restore.mockResolvedValueOnce({path:"/storage/emulated/0/Movies/clip.mp4",bytesWritten:3});
    await expect(restoreToPublic({...input,mime:"video/mp4"})).resolves.toBe("/storage/emulated/0/Movies/clip.mp4");
  });
  it("rejects invalid sizes before calling the native writer", async () => {
    const {restoreToPublic} = await import("./native-vault");
    for (const expectedBytes of [0,-1,NaN,1.5]) {
      await expect(restoreToPublic({...input, expectedBytes})).rejects.toThrow("Invalid restored");
    }
    expect(mock.restore).not.toHaveBeenCalled();
  });
});
