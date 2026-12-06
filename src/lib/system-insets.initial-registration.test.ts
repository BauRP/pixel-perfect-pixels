import { expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({read:vi.fn(),register:vi.fn()}));
vi.mock("@capacitor/core",()=>({
  Capacitor:{isNativePlatform:()=>true},
  registerPlugin:()=>({getInsets:mock.read,addListener:mock.register}),
}));

it("accepts synchronous initial registration without losing the subscription on resize",async()=>{
  vi.useFakeTimers();
  const descriptor=Object.getOwnPropertyDescriptor(window,"innerWidth");
  try {
    const good={measured:true,top:26,bottom:32,left:0,right:0,keyboardVisible:false};
    mock.read.mockReset().mockResolvedValue(good);
    mock.register.mockReset().mockImplementation((_name,cb)=>{
      Object.defineProperty(window,"innerWidth",{configurable:true,value:window.innerWidth-20});
      cb({...good,bottom:99});
      return Promise.resolve({remove:async()=>{}});
    });
    const {initSystemInsets}=await import("./system-insets");
    initSystemInsets();
    await vi.advanceTimersByTimeAsync(250);
    expect(mock.register).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.getPropertyValue("--native-safe-bottom")).toBe("32px");
    expect(document.documentElement.dataset.novaInsetsReady).toBe("true");
  } finally {
    if(descriptor) Object.defineProperty(window,"innerWidth",descriptor);
    else Reflect.deleteProperty(window,"innerWidth");
    vi.useRealTimers();
  }
});
