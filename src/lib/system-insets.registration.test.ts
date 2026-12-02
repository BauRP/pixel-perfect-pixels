import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn(),register:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:mock.register}),
}));
it("recovers after synchronous listener registration failure and ignores callbacks from the failed generation",async()=>{
  vi.useFakeTimers();
  try{
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false};
    const callbacks:Array<(value:typeof good)=>void>=[];
    mock.read.mockResolvedValue(good);
    mock.register.mockImplementationOnce((_name,cb)=>{
      callbacks.push(cb);throw new Error("bridge not attached");
    }).mockImplementation((_name,cb)=>{
      callbacks.push(cb);return Promise.resolve({remove:async()=>{}});
    });
    const {initSystemInsets,refreshSystemInsetsForViewport}=await import("./system-insets");
    expect(()=>initSystemInsets()).not.toThrow();
    await vi.advanceTimersByTimeAsync(100);
    refreshSystemInsetsForViewport();
    await vi.advanceTimersByTimeAsync(100);
    expect(mock.register).toHaveBeenCalledTimes(2);
    callbacks[1]({...good,bottom:18});
    callbacks[0]({...good,bottom:99});
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
    expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
  }finally{vi.useRealTimers();}
});
