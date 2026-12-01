import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({restore: vi.fn(),save:vi.fn()}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => true},
  registerPlugin: () => ({restoreFile: mock.restore,saveImage:mock.save}),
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

describe("verified edited image export",()=>{
  it("passes the exact decoded length and accepts only a complete public image receipt",async()=>{
    const {saveEditedImage}=await import("./native-vault");
    mock.save.mockResolvedValueOnce({path,bytesWritten:2});
    expect(await saveEditedImage("AQI=","edited.jpg")).toBe(path);
    expect(mock.save).toHaveBeenLastCalledWith({base64:"AQI=",name:"edited.jpg",mime:"image/jpeg",expectedBytes:2});
    mock.save.mockResolvedValueOnce({path:"/storage/emulated/0/Pictures/NovaGallery/edited.jpg",bytesWritten:1});
    expect(await saveEditedImage("AQ==","edited.jpg")).toContain("/Pictures/NovaGallery/");
  });
  it("rejects incomplete and wrong-collection export confirmations",async()=>{
    const {saveEditedImage}=await import("./native-vault");
    for(const receipt of [null,{path},{path,bytesWritten:1},{path,bytesWritten:3},
      {path:"content://media/external/video/media/1",bytesWritten:2},
      {path:"/storage/emulated/0/Android/data/private/edited.jpg",bytesWritten:2}]){
      mock.save.mockResolvedValueOnce(receipt);
      await expect(saveEditedImage("AQI=","edited.jpg")).rejects.toThrow("complete published");
    }
  });
  it("does not call the native writer with malformed or empty encoded images",async()=>{
    const {saveEditedImage}=await import("./native-vault");
    for(const encoded of ["","A","====","AQ==AQ==","AQ!D","AQI"])
      await expect(saveEditedImage(encoded,"edited.jpg")).rejects.toThrow("Invalid edited");
    await expect(saveEditedImage("AQID","edited.jpg","video/mp4")).rejects.toThrow("Invalid edited");
    expect(mock.save).not.toHaveBeenCalled();
  });
});
