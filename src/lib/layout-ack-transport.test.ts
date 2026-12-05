import { expect, it, vi } from "vitest";
import { createLayoutAckTransport } from "./layout-ack-transport";

const token = "0123456789abcdef0123456789abcdef";
function deliver(data: string, origin = "", source: Window | null = null) {
  window.dispatchEvent(new MessageEvent("message", {data, origin, source}));
}
it("accepts exactly one correlated native alternate receipt without another plugin call", async () => {
  let finish!:()=>void;
  const notify=vi.fn();
  const send=vi.fn((_token?:string)=>new Promise<void>(resolve=>{finish=resolve;}));
  const transport=createLayoutAckTransport(window,()=>token,notify);
  const task=transport(true,send);
  deliver("nova-layout-accepted:wrong");
  deliver("nova-layout-accepted:"+token,"https://other.example");
  deliver("nova-layout-accepted:"+token,"https://localhost",window);
  expect(notify).not.toHaveBeenCalled();
  deliver("nova-layout-accepted:"+token);
  await task;
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(token);
  expect(notify).toHaveBeenCalledTimes(1);
  finish();
  deliver("nova-layout-accepted:"+token);
  const next=vi.fn().mockResolvedValue(undefined);
  await transport(true,next);
  expect(next).toHaveBeenCalledWith();
  expect(notify).toHaveBeenCalledTimes(1);
});

it("does not certify readiness when the optional listener expires or receives a stale token",async()=>{
  vi.useFakeTimers();
  try {
    let finish!:()=>void;
    const notify=vi.fn();
    const send=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
    const transport=createLayoutAckTransport(window,()=>token,notify,5000);
    const task=transport(true,send);
    let done=false;
    void task.then(()=>{done=true;});
    await vi.advanceTimersByTimeAsync(5000);
    deliver("nova-layout-accepted:"+token);
    await Promise.resolve();
    expect(done).toBe(false);
    expect(notify).not.toHaveBeenCalled();
    finish();
    await task;
    expect(done).toBe(true);
  } finally {vi.useRealTimers();}
});

it("preserves standard rejection and never offers a token for negative geometry",async()=>{
  const notify=vi.fn();
  const transport=createLayoutAckTransport(window,()=>token,notify);
  const normal=vi.fn().mockResolvedValue(undefined);
  await transport(false,normal);
  expect(normal).toHaveBeenCalledWith();
  const fail=vi.fn().mockRejectedValue(new Error("native rejection"));
  await expect(transport(true,fail)).rejects.toThrow("native rejection");
  deliver("nova-layout-accepted:"+token);
  expect(notify).not.toHaveBeenCalled();
});
