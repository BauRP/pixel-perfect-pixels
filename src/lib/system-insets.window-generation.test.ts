import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:async()=>({remove:async()=>{}})}),
}));
it("does not publish an inset read captured before an orientation change",async()=>{
  vi.useFakeTimers();
  try{
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false};
    mock.read.mockResolvedValue(good);
    const {initSystemInsets,refreshSystemInsetsForViewport}=await import("./system-insets");
    initSystemInsets();
    await vi.advanceTimersByTimeAsync(200);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    let finish!:(value:typeof good)=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(1);
    window.dispatchEvent(new Event("orientationchange"));
    mock.read.mockResolvedValue({...good,bottom:18});
    finish({...good,bottom:99});
    await vi.advanceTimersByTimeAsync(1);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    await vi.advanceTimersByTimeAsync(200);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
  }finally{vi.useRealTimers();}
});
