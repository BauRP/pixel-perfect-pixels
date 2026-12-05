import { describe, expect, it, vi } from "vitest";
import { shouldRetryNativeRoute, createNativeRouteRetry } from "./native-route-recovery";

describe("Android first route retry safety", () => {
  const stalled = { visible: true, hasRoute: false, hasPrivacy: false, hasRecovery: false };
  it("permits one bounded retry for a missing first route", () => {
    expect(shouldRetryNativeRoute(stalled)).toBe(true);
  });
  it("never retries during ordinary gallery use, privacy, recovery, or background", () => {
    expect(shouldRetryNativeRoute({...stalled, hasRoute:true})).toBe(false);
    expect(shouldRetryNativeRoute({...stalled, hasPrivacy:true})).toBe(false);
    expect(shouldRetryNativeRoute({...stalled, hasRecovery:true})).toBe(false);
    expect(shouldRetryNativeRoute({...stalled, visible:false})).toBe(false);
  });
});

it("defers the one initial retry until the gallery returns to foreground", () => {
  const state = {visible:false,hasRoute:false,hasPrivacy:false,hasRecovery:false};
  const run=vi.fn();
  const retry=createNativeRouteRetry(()=>state,run);
  retry.enable();
  expect(run).not.toHaveBeenCalled();
  state.visible=true;
  retry.check();
  retry.check();
  retry.enable();
  expect(run).toHaveBeenCalledTimes(1);
});
it("never retries a later route after initial route readiness or cleanup",()=>{
  const state={visible:false,hasRoute:true,hasPrivacy:false,hasRecovery:false};
  const run=vi.fn();
  const retry=createNativeRouteRetry(()=>state,run);
  retry.check();
  state.hasRoute=false;state.visible=true;
  retry.enable();
  expect(run).not.toHaveBeenCalled();
  const stopped=createNativeRouteRetry(()=>state,run);
  stopped.stop();stopped.enable();
  expect(run).not.toHaveBeenCalled();
});

it("reports terminal route observation so the startup observer can disconnect immediately", () => {
  const state={visible:true,hasRoute:false,hasPrivacy:false,hasRecovery:false};
  const run=vi.fn();
  const retry=createNativeRouteRetry(()=>state,run);
  expect(retry.check()).toBe(false);
  state.hasRoute=true;
  expect(retry.check()).toBe(true);
  state.hasRoute=false;
  expect(retry.enable()).toBe(true);
  expect(run).not.toHaveBeenCalled();
});
