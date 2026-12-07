import { expect,it,vi } from "vitest";
import {createRecoverableNativeListener} from "./recoverable-native-listener";
it("recovers after timeout, ignores late callbacks and removes only the retired handle",async()=>{
  vi.useFakeTimers();
  try{
    const callbacks:Array<(v:number)=>void>=[];
    const handles:Array<(h:{remove:()=>Promise<void>})=>void>=[];
    const register=vi.fn((cb:(v:number)=>void)=>{
      callbacks.push(cb);
      return new Promise<{remove:()=>Promise<void>}>(r=>handles.push(r));
    });
    const receive=vi.fn(), ready=vi.fn(), failure=vi.fn();
    const attach=createRecoverableNativeListener(register,receive,{onReady:ready,onFailure:failure});
    attach();attach();
    expect(register).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    expect(failure).toHaveBeenCalledTimes(1);
    attach();
    const remove=vi.fn(async()=>{});
    const currentRemove=vi.fn(async()=>{});
    handles[1]({remove:currentRemove});
    await vi.advanceTimersByTimeAsync(0);
    callbacks[1](32);callbacks[0](99);
    handles[0]({remove});
    await vi.advanceTimersByTimeAsync(0);
    attach();
    expect(receive.mock.calls).toEqual([[32]]);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(currentRemove).not.toHaveBeenCalled();
    expect(register).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});
it("caps lost native registrations and recovers capacity when an old handle settles",async()=>{
  vi.useFakeTimers();
  try{
    let first!:(h:{remove:()=>Promise<void>})=>void;
    const register=vi.fn().mockImplementationOnce(()=>new Promise(r=>{first=r;}))
      .mockImplementationOnce(()=>new Promise(()=>{})).mockResolvedValue({remove:async()=>{}});
    const attach=createRecoverableNativeListener<number>(register,vi.fn());
    attach();await vi.advanceTimersByTimeAsync(5001);
    attach();await vi.advanceTimersByTimeAsync(5001);
    attach();attach();
    expect(register).toHaveBeenCalledTimes(2);
    first({remove:async()=>{}});
    await vi.advanceTimersByTimeAsync(0);
    attach();
    await vi.advanceTimersByTimeAsync(0);
    expect(register).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});

it("wakes subscription recovery after a retired registration frees a saturated slot", async () => {
  vi.useFakeTimers();
  try {
    let late!: (h: {remove: () => Promise<void>}) => void;
    const wake = vi.fn();
    const remove = vi.fn(async () => {});
    const register = vi.fn().mockImplementationOnce(() => new Promise(r => { late = r; }))
      .mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue({remove: async () => {}});
    const attach = createRecoverableNativeListener<number>(register, vi.fn(), {onRetiredSlotAvailable: wake});
    attach(); await vi.advanceTimersByTimeAsync(5001);
    attach(); await vi.advanceTimersByTimeAsync(5001);
    expect(wake).not.toHaveBeenCalled();
    late({remove}); await vi.advanceTimersByTimeAsync(0);
    expect(wake).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    attach(); await vi.advanceTimersByTimeAsync(0);
    expect(register).toHaveBeenCalledTimes(3);
  } finally { vi.useRealTimers(); }
});
