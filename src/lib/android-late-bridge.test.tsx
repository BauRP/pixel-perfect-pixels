import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  native: false, addListener: vi.fn(), exitApp: vi.fn(),
  check: vi.fn(), items: vi.fn(), page: vi.fn(), request: vi.fn(), convert: vi.fn((s:string)=>s),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform:()=>mock.native, convertFileSrc:mock.convert},
  registerPlugin:()=>({checkMediaPermission:mock.check,getMediaItems:mock.items,getMediaPage:mock.page,
    requestMediaPermission:mock.request}),
}));
vi.mock("@capacitor/app",()=>({App:{addListener:mock.addListener,exitApp:mock.exitApp}}));
vi.mock("@capacitor/filesystem",()=>({Directory:{},Filesystem:{readFile:vi.fn()}}));

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});

it("recovers native back and media actions after late Android bridge attachment without browser fallbacks",async()=>{
  vi.stubEnv("VITE_CAPACITOR_BUILD","1");
  mock.native=false;
  const picker=vi.fn(async()=>{throw new Error("unexpected browser picker");});
  vi.stubGlobal("showDirectoryPicker",picker);
  const inputClick=vi.spyOn(HTMLInputElement.prototype,"click");
  mock.check.mockResolvedValue({state:"granted"});
  mock.page.mockResolvedValue({items:[{uri:"content://media/external/file/1",name:"photo.jpg",
    mime:"image/jpeg",relativePath:"DCIM",size:3,mtime:1}], token:"12345678-1234-1234-1234-123456789abc",
    offset:1, skippedRows:0, done:true, permissionChanged:false, permissionState:"granted"});
  let dispatch!:(value:{canGoBack:boolean})=>void;
  mock.addListener.mockRejectedValueOnce(new Error("not ready"))
    .mockImplementationOnce(async (_name,cb)=>{dispatch=cb;return {remove:async()=>{}};});
  const {initBackHandler,useBackHandler}=await import("./back-handler");
  const {deviceScan}=await import("./device-scan");
  const {SecureVault}=await import("./native-vault");
  const handle=vi.fn(()=>true);
  const hook=renderHook(()=>useBackHandler(true,handle));
  try {
    expect(mock.addListener).not.toHaveBeenCalled();
    await expect(SecureVault.checkMediaPermission()).rejects.toThrow("bridge unavailable");
    await deviceScan.scan();
    expect(picker).not.toHaveBeenCalled();
    expect(inputClick).not.toHaveBeenCalled();
    expect(mock.check).not.toHaveBeenCalled();
    expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
    mock.native=true;
    window.dispatchEvent(new Event("focus"));
    await act(async()=>{await Promise.resolve();});
    expect(mock.addListener).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("pageshow"));
    await act(async()=>{await Promise.resolve();});
    expect(mock.addListener).toHaveBeenCalledTimes(2);
    act(()=>dispatch({canGoBack:false}));
    expect(handle).toHaveBeenCalledTimes(1);
    initBackHandler();
    expect(mock.addListener).toHaveBeenCalledTimes(2);
    await deviceScan.scan();
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
    expect(mock.page).toHaveBeenCalledWith({token:undefined,offset:0});
    expect(mock.items).not.toHaveBeenCalled();
    expect(picker).not.toHaveBeenCalled();
    mock.native=false;
    expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  }finally{hook.unmount();}
});
