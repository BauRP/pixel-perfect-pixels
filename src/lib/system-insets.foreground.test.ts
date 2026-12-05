import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn(),register:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:mock.register}),
}));
it("never treats background insets or cached CSS as fresh foreground evidence",async()=>{
  vi.useFakeTimers();
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  try {
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false,revision:1};
    let push!:(value:typeof good)=>void;
    mock.register.mockImplementation(async(_name,callback)=>{push=callback;return {remove:async()=>{}};});
    mock.read.mockResolvedValue(good);
    const {initSystemInsets,refreshSystemInsetsForViewport}=await import("./system-insets");
    initSystemInsets();
    await vi.advanceTimersByTimeAsync(200);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    let oldReply!:(value:typeof good)=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{oldReply=resolve;}));
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(1);
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    push({...good,bottom:99,revision:2});
    oldReply({...good,bottom:88,revision:3});
    await vi.advanceTimersByTimeAsync(1);
    const reads=mock.read.mock.calls.length;
    refreshSystemInsetsForViewport();
    window.dispatchEvent(new Event("resize"));
    await vi.advanceTimersByTimeAsync(200);
    expect(mock.read).toHaveBeenCalledTimes(reads);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    let fresh!:(value:typeof good)=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{fresh=resolve;}));
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(101);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
    push({...good,bottom:99,revision:3});
    expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
    fresh({...good,bottom:18,revision:4});
    await vi.advanceTimersByTimeAsync(1);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
    push({...good,bottom:88,revision:3});
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
    push({...good,bottom:24,revision:5});
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("24px");
  }finally{visibility.mockRestore();vi.useRealTimers();}
});
