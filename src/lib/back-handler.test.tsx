import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ addListener: vi.fn(), exitApp: vi.fn() }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/app", () => ({ App: bridge }));

describe("Android hardware back handler", () => {
  it("keeps open dialog priority after an underlying page rerender and retries listener failure", async () => {
    vi.resetModules();
    bridge.addListener.mockReset();
    bridge.exitApp.mockResolvedValue(undefined);
    let dispatch!: (value: { canGoBack: boolean }) => void;
    bridge.addListener.mockRejectedValueOnce(new Error("not ready"));
    bridge.addListener.mockImplementationOnce(async (_name, fn) => {
      dispatch = fn;
      return { remove: async () => {} };
    });
    const { initBackHandler, useBackHandler } = await import("./back-handler");
    initBackHandler();
    await act(async () => { await Promise.resolve(); });
    window.dispatchEvent(new Event("focus"));
    expect(bridge.addListener).toHaveBeenCalledTimes(2);
    const oldPage = vi.fn(() => true);
    const newPage = vi.fn(() => true);
    const dialog = vi.fn(() => true);
    const page = renderHook(({ fn }) => useBackHandler(true, fn), { initialProps: { fn: oldPage } });
    const overlay = renderHook(() => useBackHandler(true, dialog));
    page.rerender({ fn: newPage });
    act(() => dispatch({ canGoBack: false }));
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(newPage).not.toHaveBeenCalled();
    overlay.unmount();
    act(() => dispatch({ canGoBack: false }));
    expect(newPage).toHaveBeenCalledTimes(1);
    expect(oldPage).not.toHaveBeenCalled();
    expect(bridge.addListener).toHaveBeenCalledTimes(2);
    page.unmount();
  });
});


it("recovers a missing back-listener acknowledgement and ignores the retired callback",async()=>{
  vi.resetModules();
  bridge.addListener.mockReset();
  vi.useFakeTimers();
  const callbacks:Array<(event:{canGoBack:boolean})=>void>=[];
  let finish!:(handle:{remove:()=>Promise<void>})=>void;
  const remove=vi.fn(async()=>{});
  bridge.addListener.mockImplementationOnce((_name,cb)=>{
    callbacks.push(cb);
    return new Promise(resolve=>{finish=resolve;});
  }).mockImplementation(async (_name,cb)=>{
    callbacks.push(cb);
    return {remove:async()=>{}};
  });
  const {initBackHandler,useBackHandler}=await import("./back-handler");
  const handle=vi.fn(()=>true);
  const hook=renderHook(()=>useBackHandler(true,handle));
  try{
    await vi.advanceTimersByTimeAsync(5001);
    window.dispatchEvent(new Event("pageshow"));
    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.addListener).toHaveBeenCalledTimes(2);
    act(()=>callbacks[0]({canGoBack:false}));
    expect(handle).not.toHaveBeenCalled();
    act(()=>callbacks[1]({canGoBack:false}));
    expect(handle).toHaveBeenCalledTimes(1);
    finish({remove});
    await vi.advanceTimersByTimeAsync(1);
    expect(remove).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("focus"));
    expect(bridge.addListener).toHaveBeenCalledTimes(2);
  }finally{hook.unmount();vi.useRealTimers();}
});


it("defers the passive initial gallery Back listener until real layout acknowledgement", async () => {
  vi.resetModules();
  bridge.addListener.mockReset().mockResolvedValue({ remove: async () => {} });
  const root = document.documentElement;
  const { initBackHandlerForRoute } = await import("./back-handler");
  delete root.dataset.novaBootPhase;
  initBackHandlerForRoute(true)();
  root.dataset.novaBootPhase = "gallery-layout-ready";
  await Promise.resolve();
  expect(bridge.addListener).not.toHaveBeenCalled();
  root.dataset.novaBootPhase = "root-route-committed";
  const stop = initBackHandlerForRoute(true);
  try {
    await Promise.resolve();
    expect(bridge.addListener).not.toHaveBeenCalled();
    root.dataset.novaBootPhase = "gallery-layout-ready";
    await vi.waitFor(() => expect(bridge.addListener).toHaveBeenCalledTimes(1));
  } finally {
    stop();
    delete root.dataset.novaBootPhase;
  }
});
