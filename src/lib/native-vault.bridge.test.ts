import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  native: false, register: vi.fn(), permission: vi.fn(), items: vi.fn(), wallpaper: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => mock.native},
  registerPlugin: mock.register,
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  mock.native = false;
  mock.register.mockReturnValue({checkMediaPermission: mock.permission, getMediaItems: mock.items, setWallpaper: mock.wallpaper});
  mock.permission.mockResolvedValue({state:"partial"});
  mock.items.mockResolvedValue({items:[{uri:"content://media/external/file/1"}]});
});
describe("late Android media bridge", () => {
  it("does not permanently retain the browser stub after native injection", async () => {
    const {SecureVault} = await import("./native-vault");
    expect(await SecureVault.getMediaItems()).toEqual({items:[]});
    expect(mock.register).not.toHaveBeenCalled();
    mock.native = true;
    expect(await SecureVault.checkMediaPermission()).toEqual({state:"partial"});
    expect(await SecureVault.getMediaItems()).toEqual({items:[{uri:"content://media/external/file/1"}]});
    expect(mock.register).toHaveBeenCalledTimes(1);
  });
  it("keeps real browser calls free from native plugin registration", async () => {
    const {SecureVault} = await import("./native-vault");
    expect(await SecureVault.checkMediaPermission()).toEqual({state:"granted"});
    expect(await SecureVault.shareFile({path:"a"})).toEqual({success:false});
    expect(mock.register).not.toHaveBeenCalled();
  });
});

describe("wallpaper access across asynchronous fallback", () => {
  it("does not encode or send a fallback after original gallery access expires", async () => {
    mock.native = true;
    let current = true;
    mock.wallpaper.mockImplementationOnce(async () => {current = false; return {success:false};});
    const getBase64 = vi.fn(async () => "AQID");
    const {setWallpaperSafely} = await import("./native-vault");
    expect(await setWallpaperSafely({path:"content://media/external/file/1",isCurrent:()=>current,getBase64})).toBe(false);
    expect(getBase64).not.toHaveBeenCalled();
    expect(mock.wallpaper).toHaveBeenCalledTimes(1);
  });
  it("rechecks gallery access after edited bytes are encoded", async () => {
    mock.native = true;
    let current = true;
    const {setWallpaperSafely} = await import("./native-vault");
    expect(await setWallpaperSafely({isCurrent:()=>current,getBase64:async()=>{current=false;return "AQID";}})).toBe(false);
    expect(mock.wallpaper).not.toHaveBeenCalled();
    current = true;
    mock.wallpaper.mockResolvedValue({success:true});
    expect(await setWallpaperSafely({isCurrent:()=>current,getBase64:async()=>"AQID"})).toBe(true);
    expect(mock.wallpaper).toHaveBeenCalledWith({base64:"AQID",target:"both",publicMedia:true});
  });
});
