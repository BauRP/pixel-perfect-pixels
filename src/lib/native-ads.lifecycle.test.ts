import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
const mock = vi.hoisted(() => ({
  events: new Map<string, (value: any) => void>(),
  getConsentStatus: vi.fn(), loadAd: vi.fn(), getNetworkState: vi.fn(),
  addListener: vi.fn(), appListener: vi.fn(),
  privacyStatus: vi.fn(), privacyForm: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => true, isPluginAvailable: () => true},
  registerPlugin: () => ({
    getBuildInfo: async () => ({testAds:true}),
    getConsentStatus: mock.getConsentStatus, getNetworkState: mock.getNetworkState,
    addListener: mock.addListener, loadAd: mock.loadAd, log: async () => {},
    destroy: async () => {}, hide: async () => {}, setBounds: async () => ({shown:false}),
    getPrivacyOptionsStatus: mock.privacyStatus, showPrivacyOptionsForm: mock.privacyForm,
  }),
}));
vi.mock("@capacitor/app", () => ({App: {addListener: mock.appListener}}));
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks(); mock.events.clear();
  document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  mock.getNetworkState.mockResolvedValue({status:"online"});
  mock.getConsentStatus.mockResolvedValue({required:true, resolved:true, canRequestAds:false});
  mock.addListener.mockImplementation(async (name, cb) => {
    mock.events.set(name, cb); return {remove: async () => {}};
  });
  mock.appListener.mockImplementation(async (name, cb) => {
    mock.events.set(name, cb); return {remove: async () => {}};
  });
  mock.loadAd.mockResolvedValue({started:true});
  mock.privacyStatus.mockResolvedValue({required:false});
  mock.privacyForm.mockResolvedValue({required:true});
});
afterEach(() => { vi.restoreAllMocks(); delete document.documentElement.dataset.novaBootPhase; });
describe("native ad lifecycle consent and foreground", () => {
  it("preserves refused consent through network changes and never requests in a hidden WebView", async () => {
    const { activateNativeAdSlot, getNativeAdState } = await import("./native-ads");
    const deactivate = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("networkChanged")!({status:"none"});
      expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
      mock.events.get("networkChanged")!({status:"online"});
      expect(mock.loadAd).not.toHaveBeenCalled();
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      mock.events.get("consentUpdated")!({required:false, resolved:true, canRequestAds:true});
      expect(mock.loadAd).not.toHaveBeenCalled();
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      mock.events.get("appStateChange")!({isActive:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally { deactivate(); }
  });
});

describe("UMP settings workflow", () => {
  it("refreshes the privacy entry on focus and rejects malformed native status", async () => {
    const {usePrivacyOptionsRequired} = await import("./native-ads");
    const hook = renderHook(() => usePrivacyOptionsRequired());
    try {
      await act(async () => {await Promise.resolve();});
      expect(hook.result.current).toBe(false);
      mock.privacyStatus.mockResolvedValue({required:true});
      await act(async () => {window.dispatchEvent(new Event("focus"));});
      expect(hook.result.current).toBe(true);
      mock.privacyStatus.mockResolvedValue({required:"false"});
      await act(async () => {window.dispatchEvent(new Event("focus"));});
      expect(hook.result.current).toBe(true);
    } finally {hook.unmount();}
  });
  it("reports native form failures, prevents a duplicate request and permits retry", async () => {
    const {showPrivacyOptions} = await import("./native-ads");
    let fail!: (e: Error) => void;
    mock.privacyForm.mockImplementationOnce(() => new Promise((_r,reject) => {fail = reject;}));
    const pending = showPrivacyOptions();
    expect(await showPrivacyOptions()).toBe(false);
    expect(mock.privacyForm).toHaveBeenCalledTimes(1);
    fail(new Error("form unavailable"));
    expect(await pending).toBe(false);
    expect(await showPrivacyOptions()).toBe(true);
    expect(mock.privacyForm).toHaveBeenCalledTimes(2);
  });
});
