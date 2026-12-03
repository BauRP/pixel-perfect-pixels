import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getStorageSpace:mock.read}),
}));
it("bounds lost disk-space replies and recovers without reporting old capacity",async()=>{
  vi.useFakeTimers();
  try{
    let late!:(value:{availableBytes:number})=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}));
    mock.read.mockResolvedValue({availableBytes:1234});
    const {getNativeStorageFreeBytes}=await import("./native-vault");
    const first=getNativeStorageFreeBytes();
    await vi.advanceTimersByTimeAsync(5001);
    expect(await first).toBeNull();
    expect(await getNativeStorageFreeBytes()).toBe(1234);
    late({availableBytes:9999});
    expect(await getNativeStorageFreeBytes()).toBe(1234);
    mock.read.mockResolvedValueOnce({availableBytes:-1});
    expect(await getNativeStorageFreeBytes()).toBeNull();
  }finally{vi.useRealTimers();}
});
it("does not issue unbounded native storage reads while callbacks are missing",async()=>{
  vi.resetModules();mock.read.mockReset();
  vi.useFakeTimers();
  try{
    mock.read.mockImplementation(()=>new Promise(()=>{}));
    const {getNativeStorageFreeBytes}=await import("./native-vault");
    const first=getNativeStorageFreeBytes(),second=getNativeStorageFreeBytes();
    expect(await getNativeStorageFreeBytes()).toBeNull();
    await vi.advanceTimersByTimeAsync(5001);
    expect(await first).toBeNull();expect(await second).toBeNull();
    expect(await getNativeStorageFreeBytes()).toBeNull();
    expect(mock.read).toHaveBeenCalledTimes(2);
  }finally{vi.useRealTimers();}
});
