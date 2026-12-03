import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:async()=>({remove:async()=>{}})}),
}));
it("recovers measured system bars when the first native snapshot never returned and ignores its late reply",async()=>{
  vi.useFakeTimers();
  try{
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false};
    let late!:(value:typeof good)=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;})).mockResolvedValue(good);
    const {initSystemInsets}=await import("./system-insets");
    initSystemInsets();
    await vi.advanceTimersByTimeAsync(5100);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    expect(mock.read).toHaveBeenCalledTimes(2);
    late({...good,bottom:99});
    await vi.advanceTimersByTimeAsync(500);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
  }finally{vi.useRealTimers();}
});
