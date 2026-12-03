import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn(),register:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:mock.register}),
}));
it("restores live system insets after a lost subscription acknowledgement",async()=>{
  vi.useFakeTimers();
  try{
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false};
    const callbacks:Array<(v:typeof good)=>void>=[];
    let late!:(h:{remove:()=>Promise<void>})=>void;
    const remove=vi.fn(async()=>{});
    mock.read.mockResolvedValue(good);
    mock.register.mockImplementationOnce((_name,cb)=>{
      callbacks.push(cb);return new Promise(r=>{late=r;});
    }).mockImplementation((_name,cb)=>{
      callbacks.push(cb);return Promise.resolve({remove:async()=>{}});
    });
    const {initSystemInsets}=await import("./system-insets");
    initSystemInsets();
    await vi.advanceTimersByTimeAsync(5001);
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(150);
    expect(mock.register).toHaveBeenCalledTimes(2);
    callbacks[1]({...good,bottom:18});
    callbacks[0]({...good,bottom:99});
    late({remove});
    await vi.advanceTimersByTimeAsync(0);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("18px");
  }finally{vi.useRealTimers();}
});
