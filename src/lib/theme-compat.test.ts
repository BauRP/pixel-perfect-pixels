import { describe, expect, it, vi } from "vitest";
import { createSystemThemeReader, subscribeSystemColorScheme } from "./theme-compat";

describe("system theme on modern and legacy Android WebViews", () => {
  it("subscribes and unsubscribes via modern addEventListener", () => {
    const handler = vi.fn();
    const add = vi.fn();
    const remove = vi.fn();
    const unsubscribe = subscribeSystemColorScheme({
      matches: false, addEventListener: add, removeEventListener: remove,
    }, handler);
    expect(add).toHaveBeenCalledWith("change", expect.any(Function));
    const callback=add.mock.calls[0][1];
    callback();
    expect(handler).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(remove).toHaveBeenCalledWith("change", callback);
    callback();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("does not throw on Android WebViews with only addListener", () => {
    const handler = vi.fn();
    const add = vi.fn();
    const remove = vi.fn();
    const unsubscribe = subscribeSystemColorScheme({
      matches: true, addListener: add, removeListener: remove,
    }, handler);
    expect(add).toHaveBeenCalledWith(expect.any(Function));
    const callback=add.mock.calls[0][0];
    callback();
    expect(handler).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(remove).toHaveBeenCalledWith(callback);
    callback();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("remains safe without event APIs", () => {
    const handler = vi.fn();
    expect(() => subscribeSystemColorScheme({ matches: false }, handler)()).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it("supports old media-query emitters actually updating the theme", () => {
    let change: (() => void) | undefined;
    const query = {
      matches: false,
      addListener: (cb: () => void) => { change = cb; },
      removeListener: (cb: () => void) => { if (change === cb) change = undefined; },
    };
    let isLight = query.matches;
    const unsubscribe = subscribeSystemColorScheme(query, () => { isLight = query.matches; });
    query.matches = true;
    change?.();
    expect(isLight).toBe(true);
    unsubscribe();
    expect(change).toBeUndefined();
  });
});

it("falls back to the legacy theme listener when the exposed modern API rejects registration",()=>{
  const handler=vi.fn(), legacyAdd=vi.fn(), legacyRemove=vi.fn();
  const modernRemove=vi.fn();
  const stop=subscribeSystemColorScheme({matches:true,
    addEventListener:()=>{throw new Error("not supported");},removeEventListener:modernRemove,
    addListener:legacyAdd,removeListener:legacyRemove,
  },handler);
  expect(modernRemove).toHaveBeenCalledWith("change",expect.any(Function));
  expect(legacyAdd).toHaveBeenCalledWith(expect.any(Function));
  const modernCallback=modernRemove.mock.calls[0][1];
  const legacyCallback=legacyAdd.mock.calls[0][0];
  modernCallback();
  expect(handler).not.toHaveBeenCalled();
  legacyCallback();
  expect(handler).toHaveBeenCalledTimes(1);
  stop();
  expect(legacyRemove).toHaveBeenCalledWith(legacyCallback);
  legacyCallback();
  expect(handler).toHaveBeenCalledTimes(1);
});

it("does not crash when both system theme APIs or their cleanup reject",()=>{
  const fail=()=>{throw new Error("unavailable");};
  expect(()=>subscribeSystemColorScheme({matches:false,addEventListener:fail,
    removeEventListener:fail,addListener:fail,removeListener:fail},()=>{})()).not.toThrow();
});


it("ignores callbacks that an old WebView fails to detach after switching to a manual theme",()=>{
  let callback!:()=>void;
  const handler=vi.fn();
  const stop=subscribeSystemColorScheme({matches:true,
    addListener:cb=>{callback=cb;},removeListener:()=>{throw Error("detached bridge");},
  },handler);
  callback();
  expect(handler).toHaveBeenCalledTimes(1);
  stop();
  callback();
  expect(handler).toHaveBeenCalledTimes(1);
});


it("recovers system theme after a temporary startup matchMedia failure without duplicate listeners",()=>{
  const add=vi.fn(),remove=vi.fn(),apply=vi.fn();
  const query={matches:true,addEventListener:add,removeEventListener:remove};
  const read=vi.fn().mockImplementationOnce(()=>{throw Error("not ready");}).mockReturnValue(query);
  const reader=createSystemThemeReader(read,apply);
  reader.refresh();
  expect(apply).toHaveBeenLastCalledWith(false);
  reader.refresh();
  expect(apply).toHaveBeenLastCalledWith(true);
  query.matches=false;
  reader.refresh();
  expect(apply).toHaveBeenLastCalledWith(false);
  expect(read).toHaveBeenCalledTimes(2);
  expect(add).toHaveBeenCalledTimes(1);
  reader.stop();
  query.matches=true;
  add.mock.calls[0][1]();
  reader.refresh();
  expect(apply).toHaveBeenLastCalledWith(false);
  expect(remove).toHaveBeenCalledTimes(1);
});


it("reattaches a rejected system theme listener on lifecycle recovery",()=>{
  const apply=vi.fn(),remove=vi.fn();
  const add=vi.fn().mockImplementationOnce(()=>{throw Error("temporarily unavailable");});
  const query={matches:false,addEventListener:add,removeEventListener:remove};
  const reader=createSystemThemeReader(()=>query,apply);
  reader.refresh();
  const old=add.mock.calls[0][1];
  query.matches=true;
  reader.refresh();
  expect(add).toHaveBeenCalledTimes(2);
  expect(apply).toHaveBeenLastCalledWith(true);
  reader.refresh();
  expect(add).toHaveBeenCalledTimes(2);
  const before=apply.mock.calls.length;
  old();
  expect(apply).toHaveBeenCalledTimes(before);
  query.matches=false;
  add.mock.calls[1][1]();
  expect(apply).toHaveBeenLastCalledWith(false);
  reader.stop();
  expect(remove).toHaveBeenCalledWith("change",add.mock.calls[1][1]);
});
