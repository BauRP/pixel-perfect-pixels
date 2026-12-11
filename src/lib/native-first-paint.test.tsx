import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { afterNativeFirstPaint } from "./native-first-paint";

const frames: FrameRequestCallback[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  frames.length = 0;
  vi.stubGlobal("requestAnimationFrame", vi.fn((cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Android WebView nonblocking first route paint", () => {
  it("starts the next stage directly after two frame opportunities", () => {
    const start = vi.fn();
    const stop = afterNativeFirstPaint(start);
    expect(start).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);
    frames.shift()?.(16);
    expect(start).not.toHaveBeenCalled();
    frames.shift()?.(32);
    expect(start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(start).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(start).toHaveBeenCalledTimes(1);
    stop();
  });

  it("proceeds without any compositor callbacks or React readiness commit", () => {
    const start = vi.fn();
    const stop = afterNativeFirstPaint(start);
    vi.advanceTimersByTime(449);
    expect(start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(cancelAnimationFrame).toHaveBeenCalledWith(1);
    // A queued callback may still arrive despite cancellation.
    frames.shift()?.(500);
    vi.advanceTimersByTime(1000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it.each(["absent", "throws", "second throws"])("retains the deadline when rAF is %s", mode => {
    if (mode === "absent") vi.stubGlobal("requestAnimationFrame", undefined);
    else if (mode === "throws") vi.stubGlobal("requestAnimationFrame", () => { throw Error("unavailable"); });
    else vi.stubGlobal("requestAnimationFrame", vi.fn((cb: FrameRequestCallback) => {
      if (frames.length) throw Error("second frame unavailable");
      frames.push(cb);
      return 1;
    }));
    const start = vi.fn();
    const stop = afterNativeFirstPaint(start);
    if (mode === "second throws") frames[0]?.(16);
    vi.advanceTimersByTime(450);
    expect(start).toHaveBeenCalledTimes(1);
    stop();
  });

  it("continues loading if the compositor throws while cancelling a frame", () => {
    vi.stubGlobal("cancelAnimationFrame", () => { throw Error("unavailable"); });
    const start = vi.fn();
    const stop = afterNativeFirstPaint(start);
    vi.advanceTimersByTime(450);
    expect(start).toHaveBeenCalledTimes(1);
    frames.shift()?.(500);
    vi.advanceTimersByTime(1000);
    expect(start).toHaveBeenCalledTimes(1);
    stop();
  });

  it("reports geometry exactly once even if frame cancellation throws at its 850ms deadline", () => {
    vi.stubGlobal("cancelAnimationFrame", () => { throw Error("unavailable"); });
    const report = vi.fn();
    const stop = afterNativeFirstPaint(report, 850, false);
    vi.advanceTimersByTime(849);
    expect(report).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(report).toHaveBeenCalledTimes(1);
    frames.shift()?.(900);
    vi.advanceTimersByTime(2000);
    expect(report).toHaveBeenCalledTimes(1);
    stop();
  });

  it("reports geometry directly on the second frame and retires the timeout", () => {
    const report = vi.fn();
    afterNativeFirstPaint(report, 850, false);
    frames.shift()?.(16);
    expect(report).not.toHaveBeenCalled();
    frames.shift()?.(32);
    expect(report).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(850);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("cancels both deadline and late frames on unmount", () => {
    const start = vi.fn();
    const stop = afterNativeFirstPaint(start);
    stop();
    frames.shift()?.(16);
    vi.advanceTimersByTime(1000);
    expect(start).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
