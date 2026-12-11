import { describe, it, expect, vi } from "vitest";
import { nativeStartupState, type StartupSnapshot } from "./native-startup-state";

const baseline: StartupSnapshot = {
  isPrivacy: false, isErrorRecovery: false, hasGalleryContent: true,
  hasShell: true, hasBottomTabs: true, layoutPhase: "gallery-layout-ready",
};
const check = (x: Partial<StartupSnapshot>) => nativeStartupState({ ...baseline, ...x });
describe("Android offline startup readiness", () => {
  it("rejects route-only and tabs-only false success", () => {
    expect(check({ hasGalleryContent: false })).toBe("waiting-for-route");
    expect(check({ hasBottomTabs: false })).toBe("waiting-for-shell");
    expect(check({ hasShell: false })).toBe("waiting-for-shell");
    expect(check({ layoutPhase: "react-root-committed" })).toBe("waiting-for-layout");
    expect(check({ layoutPhase: "router-load-resolved" })).toBe("waiting-for-layout");
  });
  it("certifies native gallery only after measured three-tab layout", () => {
    expect(check({})).toBe("ready");
  });
  it("keeps privacy and recovery independently reachable", () => {
    expect(check({ isPrivacy: true, hasGalleryContent: false,
      hasShell: false, hasBottomTabs: false, layoutPhase: "" })).toBe("ready");
    expect(check({ isErrorRecovery: true, hasGalleryContent: false,
      layoutPhase: "" })).toBe("error-recovery");
  });
});

describe("Native boot overlay must not hide an already visible gallery", () => {
  it("blocks only when the route or shell is missing", async () => {
    const { shouldShowBlockingBootOverlay: shouldShow } = await import("./native-startup-state");
    expect(shouldShow("waiting-for-route")).toBe(true);
    expect(shouldShow("waiting-for-shell")).toBe(true);
    expect(shouldShow("waiting-for-layout")).toBe(false);
    expect(shouldShow("ready")).toBe(false);
    expect(shouldShow("error-recovery")).toBe(false);
  });
});

describe("Native boot monitor loading overlay transitions", () => {
  it("releases the loading overlay while OS insets measurements settle", async () => {
    const { shouldShowBlockingBootOverlay } = await import("./native-startup-state");
    const timeline = ["waiting-for-route", "waiting-for-shell", "waiting-for-layout", "ready"] as const;
    expect(timeline.map(shouldShowBlockingBootOverlay)).toEqual([true, true, false, false]);
  });
});

describe("Android layout recovery avoids hiding an already rendered route", () => {
  it("offers a nonblocking retry only for an unverified layout", async () => {
    const { shouldOfferLayoutRetry } = await import("./native-startup-state");
    expect(shouldOfferLayoutRetry("waiting-for-layout")).toBe(true);
    for (const state of ["ready", "waiting-for-route", "waiting-for-shell", "error-recovery"] as const)
      expect(shouldOfferLayoutRetry(state)).toBe(false);
  });
});

it("recognizes router, React and bootstrap recovery without certifying gallery readiness", async () => {
  const {hasNativeRecoverySurface} = await import("./native-startup-state");
  const root = document.createElement("div");
  expect(hasNativeRecoverySurface(root)).toBe(false);
  for (const attr of ["data-nova-route-recovery","data-nova-react-recovery","data-nova-error"]) {
    root.innerHTML = "<div " + attr + "></div>";
    expect(hasNativeRecoverySurface(root)).toBe(true);
    expect(check({isErrorRecovery:hasNativeRecoverySurface(root),hasGalleryContent:false})).toBe("error-recovery");
  }
});

it("keeps native layout acknowledgement authoritative over late boot markers and retires it with the frame", async () => {
  const {recordNativeBootPhase,clearGalleryLayoutReadiness} = await import("./native-startup-state");
  const root = document.createElement("div");
  recordNativeBootPhase(root,"gallery-layout-ready");
  for (const marker of ["react-root-committed","router-created","react-initial-flush-finished","react-render-scheduled"]) {
    recordNativeBootPhase(root,marker);
    expect(root.dataset.novaBootPhase).toBe("gallery-layout-ready");
  }
  clearGalleryLayoutReadiness(root);
  expect(root.dataset.novaBootPhase).toBeUndefined();
  recordNativeBootPhase(root,"gallery-layout-ready");
  recordNativeBootPhase(root,"react-render-error");
  expect(root.dataset.novaBootPhase).toBe("react-render-error");
  clearGalleryLayoutReadiness(root);
  expect(root.dataset.novaBootPhase).toBe("react-render-error");
});

it("retires changed or unacknowledged frame geometry and signals a new accepted transition once", async () => {
  const { reconcileGalleryLayoutReadiness } = await import("./native-startup-state");
  const root = document.createElement("div");
  root.dataset.novaBootPhase = "router-created";
  expect(reconcileGalleryLayoutReadiness(root, false)).toBe(false);
  expect(root.dataset.novaBootPhase).toBe("router-created");
  expect(reconcileGalleryLayoutReadiness(root, true)).toBe(true);
  expect(reconcileGalleryLayoutReadiness(root, true)).toBe(false);
  expect(reconcileGalleryLayoutReadiness(root, false)).toBe(false);
  expect(root.dataset.novaBootPhase).toBeUndefined();
  expect(reconcileGalleryLayoutReadiness(root, true)).toBe(true);
  expect(root.dataset.novaBootPhase).toBe("gallery-layout-ready");
});

it("keeps recovery available when a delayed route mounts or disappears after the deadline", async () => {
  const {nextBootOverlay} = await import("./native-startup-state");
  expect(nextBootOverlay("waiting-for-layout", "recovery", true)).toBe("layout-recovery");
  expect(nextBootOverlay("waiting-for-route", "layout-recovery", true)).toBe("recovery");
  expect(nextBootOverlay("waiting-for-layout", "loading", false)).toBe("quiet");
  expect(nextBootOverlay("ready", "layout-recovery", true)).toBe("ready");
});

it("observes replaced route wrappers without treating photo mutations as route changes", async () => {
  const {hasRouteMarkerMutation} = await import("./native-startup-state");
  const slot = document.createElement("div");
  const observer = new MutationObserver(() => {});
  observer.observe(slot, {childList: true, subtree: true});
  const wrapper = document.createElement("section");
  wrapper.innerHTML = "<div data-nova-route-content><img></div>";
  slot.append(wrapper);
  expect(hasRouteMarkerMutation(observer.takeRecords())).toBe(true);
  wrapper.firstElementChild!.append(document.createElement("img"));
  expect(hasRouteMarkerMutation(observer.takeRecords())).toBe(false);
  wrapper.remove();
  expect(hasRouteMarkerMutation(observer.takeRecords())).toBe(true);
  observer.disconnect();
});

it("retires a replaced route even when removal and insertion occur in one observer batch", async () => {
  const {hasRemovedRouteMarker, hasRouteMarkerMutation} = await import("./native-startup-state");
  const slot = document.createElement("div");
  const oldRoute = document.createElement("div");
  oldRoute.setAttribute("data-nova-route-content", "");
  slot.append(oldRoute);
  const observer = new MutationObserver(() => {});
  observer.observe(slot, {childList: true, subtree: true});
  const nextRoute = oldRoute.cloneNode(true);
  oldRoute.replaceWith(nextRoute);
  const records = observer.takeRecords();
  expect(slot.querySelector("[data-nova-route-content]")).not.toBeNull();
  expect(hasRouteMarkerMutation(records)).toBe(true);
  expect(hasRemovedRouteMarker(records)).toBe(true);
  nextRoute.appendChild(document.createElement("img"));
  expect(hasRemovedRouteMarker(observer.takeRecords())).toBe(false);
  observer.disconnect();
});

it("restores loading if a route disappears after the loading deadline but before recovery", async () => {
  const {nextBootOverlay} = await import("./native-startup-state");
  expect(nextBootOverlay("waiting-for-layout", "loading", false, true)).toBe("quiet");
  expect(nextBootOverlay("waiting-for-route", "quiet", false, true)).toBe("loading");
  expect(nextBootOverlay("waiting-for-shell", "quiet", false, true)).toBe("loading");
  expect(nextBootOverlay("waiting-for-route", "quiet", false, false)).toBe("quiet");
});

it("filters startup monitor photo updates but observes every readiness surface", async () => {
  const {hasStartupMarkerMutation} = await import("./native-startup-state");
  const root = document.createElement("div");
  const observer = new MutationObserver(() => {});
  observer.observe(root, {childList: true, subtree: true});
  try {
    for (const marker of ["data-nova-route-content", "data-app-shell", "data-bottom-nav", "data-nova-privacy-screen", "data-nova-react-recovery", "data-nova-error", "data-nova-route-recovery"]) {
      const wrapper = document.createElement("section");
      wrapper.innerHTML = "<div " + marker + "></div>";
      root.append(wrapper);
      expect(hasStartupMarkerMutation(observer.takeRecords())).toBe(true);
      wrapper.firstElementChild!.append(document.createElement("img"));
      expect(hasStartupMarkerMutation(observer.takeRecords())).toBe(false);
      wrapper.remove();
      expect(hasStartupMarkerMutation(observer.takeRecords())).toBe(true);
    }
  } finally { observer.disconnect(); }
});

it("renews layout measurement only when an actual ready marker is retired", async () => {
  const {clearGalleryLayoutReadiness, reconcileGalleryLayoutReadiness} = await import("./native-startup-state");
  const root = document.createElement("div");
  expect(clearGalleryLayoutReadiness(root)).toBe(false);
  reconcileGalleryLayoutReadiness(root, true);
  expect(clearGalleryLayoutReadiness(root)).toBe(true);
  for (let i = 0; i < 10; i++) expect(clearGalleryLayoutReadiness(root)).toBe(false);
  root.dataset.novaBootPhase = "react-render-error";
  expect(clearGalleryLayoutReadiness(root)).toBe(false);
  expect(root.dataset.novaBootPhase).toBe("react-render-error");
  reconcileGalleryLayoutReadiness(root, true);
  expect(clearGalleryLayoutReadiness(root)).toBe(true);
});

it("does not enqueue React updates for repeated quiet startup measurements", async () => {
  const {createBootOverlayPublisher} = await import("./native-startup-state");
  const publish = vi.fn();
  const overlay = createBootOverlayPublisher(publish);
  for (let i = 0; i < 100; i++) {
    expect(overlay.update("waiting-for-route", false)).toBe(false);
    expect(overlay.update("waiting-for-layout", false)).toBe(false);
  }
  expect(publish).not.toHaveBeenCalled();
});

it("publishes real overlay transitions once without hiding a mounted route", async () => {
  const {createBootOverlayPublisher} = await import("./native-startup-state");
  const publish = vi.fn();
  const overlay = createBootOverlayPublisher(publish);
  overlay.update("waiting-for-route", false, true);
  overlay.update("waiting-for-route", false, true);
  overlay.update("waiting-for-layout", false, true);
  overlay.update("waiting-for-layout", true, true);
  overlay.update("waiting-for-layout", true, true);
  overlay.update("waiting-for-route", true, true);
  overlay.update("ready", true, true);
  overlay.update("ready", true, true);
  expect(publish.mock.calls.map(call => call[0])).toEqual([
    "loading", "quiet", "layout-recovery", "recovery", "ready",
  ]);
});
