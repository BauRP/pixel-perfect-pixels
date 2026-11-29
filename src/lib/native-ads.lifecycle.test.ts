import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  events: new Map<string, (value: any) => void>(),
  getConsentStatus: vi.fn(), loadAd: vi.fn(), getNetworkState: vi.fn(),
  addListener: vi.fn(), appListener: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => true, isPluginAvailable: () => true},
  registerPlugin: () => ({
    getBuildInfo: async () => ({testAds:true}),
    getConsentStatus: mock.getConsentStatus, getNetworkState: mock.getNetworkState,
    addListener: mock.addListener, loadAd: mock.loadAd, log: async () => {},
    destroy: async () => {}, hide: async () => {}, setBounds: async () => ({shown:false}),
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
