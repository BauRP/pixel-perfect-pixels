import { expect, it, vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({
    getInsets:mock.read,
    addListener:async()=>({remove:async()=>{}}),
  }),
}));
it("renews the bounded startup inset budget on a later focus but not resize bursts",async()=>{
  vi.useFakeTimers();
  try{
    mock.read.mockResolvedValue({measured:false});
    const {initSystemInsets}=await import("./system-insets");
    initSystemInsets();
    await vi.advanceTimersByTimeAsync(6000);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("pending");
    window.dispatchEvent(new Event("resize"));
    await vi.advanceTimersByTimeAsync(150);
    const reads=mock.read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(mock.read).toHaveBeenCalledTimes(reads);
    mock.read.mockResolvedValueOnce({measured:false}).mockResolvedValueOnce({
      measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false,
    });
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    expect(mock.read).toHaveBeenCalledTimes(reads+2);
  }finally{vi.useRealTimers();}
});
