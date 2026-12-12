import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
const mock = vi.hoisted(() => ({
  events: new Map<string, (value: unknown) => void>(),
  getConsentStatus: vi.fn(), loadAd: vi.fn(), getNetworkState: vi.fn(), getAdStatus: vi.fn(),
  addListener: vi.fn(), appListener: vi.fn(), getBuildInfo: vi.fn(),
  privacyStatus: vi.fn(), privacyForm: vi.fn(), hide: vi.fn(), bounds: vi.fn(), log: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: {isNativePlatform: () => true, isPluginAvailable: () => true},
  registerPlugin: () => ({
    getBuildInfo: mock.getBuildInfo,
    getConsentStatus: mock.getConsentStatus, getNetworkState: mock.getNetworkState,
    getAdStatus: mock.getAdStatus,
    addListener: mock.addListener, loadAd: mock.loadAd, log: mock.log,
    destroy: async () => {}, hide: mock.hide, setBounds: mock.bounds,
    getPrivacyOptionsStatus: mock.privacyStatus, showPrivacyOptionsForm: mock.privacyForm,
  }),
}));
vi.mock("@capacitor/app", () => ({App: {addListener: mock.appListener}}));
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks(); mock.events.clear();
  mock.getBuildInfo.mockResolvedValue({testAds:true});
  mock.log.mockResolvedValue(undefined);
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
  mock.getAdStatus.mockResolvedValue({status:"LOADING"});
  mock.hide.mockResolvedValue(undefined);
  mock.bounds.mockResolvedValue({shown:true});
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
  it("updates the privacy entry after a form without waiting for an older pending read", async () => {
    let finish!: (result:{required:boolean})=>void;
    mock.privacyStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const {usePrivacyOptionsRequired,showPrivacyOptions} = await import("./native-ads");
    const hook = renderHook(()=>usePrivacyOptionsRequired());
    try {
      expect(hook.result.current).toBe(false);
      await act(async()=>{expect(await showPrivacyOptions()).toBe(true);});
      expect(hook.result.current).toBe(true);
      await act(async()=>{finish({required:false});});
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

describe("ad request generation and visibility recovery", () => {
  it("ignores a rejected older bridge call after consent changes and a new request begins", async () => {
    let rejectOld!: (e: Error) => void;
    mock.loadAd.mockImplementationOnce(() => new Promise((_resolve,reject) => { rejectOld = reject; }));
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      const consent = mock.events.get("consentUpdated")!;
      consent({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      consent({required:true,resolved:true,canRequestAds:false});
      consent({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(2));
      rejectOld(new Error("obsolete request"));
      await Promise.resolve();
      expect(getNativeAdState()).toBe("LOADING");
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });
  it("hides the cached overlay in a hidden WebView and repositions without reloading", async () => {
    const {activateNativeAdSlot,getNativeAdState,onAppResume,setNativeAdBounds} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    const bounds = {x:0,y:0,width:120,height:120,clipTop:0,clipBottom:400,visible:true,label:"Ad",
      colors:{surface:"#000",border:"#000",foreground:"#fff",muted:"#000",accent:"#fff",accentForeground:"#000"}};
    const resume = onAppResume(() => setNativeAdBounds(bounds));
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      mock.events.get("adLoaded")!({});
      vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      setNativeAdBounds(bounds);
      await vi.waitFor(() => expect(mock.hide).toHaveBeenCalled());
      expect(mock.bounds).not.toHaveBeenCalled();
      vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(mock.bounds).toHaveBeenCalledTimes(1));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {resume();stop();}
  });
});

describe("native cache recovery and network validation", () => {
  it("recovers an already-loaded native ad without depending on a second event", async () => {
    mock.loadAd.mockResolvedValueOnce({started:false,reason:"ALREADY_LOADED"});
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(getNativeAdState()).toBe("LOADED"));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
  it("waits for validated connectivity instead of trusting malformed network responses", async () => {
    mock.getNetworkState.mockResolvedValue({status:"garbage"});
    mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("WAITING_FOR_NETWORK"));
      expect(mock.loadAd).not.toHaveBeenCalled();
      mock.events.get("networkChanged")!(null);
      expect(mock.loadAd).not.toHaveBeenCalled();
      mock.events.get("networkChanged")!({status:"online"});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });
});

describe("placement retry without another ad request", () => {
  it("repositions the cached creative when the Android view becomes ready", async () => {
    mock.bounds.mockResolvedValueOnce({shown:false,reason:"VIEW_NOT_READY"});
    const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      mock.events.get("adLoaded")!({});
      setNativeAdBounds({x:0,y:0,width:120,height:120,clipTop:0,clipBottom:400,visible:true,label:"Ad",
        colors:{surface:"#000",border:"#000",foreground:"#fff",muted:"#000",accent:"#fff",accentForeground:"#000"}});
      await vi.waitFor(() => expect(mock.bounds).toHaveBeenCalledTimes(2));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });
});

describe("recover a missed native consent update on foreground", () => {
  it("resumes eligible requests using the current native consent status", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
      mock.events.get("appStateChange")!({isActive:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });
  it("coalesces foreground reads and never lets a stale grant override a newer refusal", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      let finish!: (result: unknown) => void;
      mock.getConsentStatus.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
      mock.events.get("appStateChange")!({isActive:true});
      document.dispatchEvent(new Event("visibilitychange"));
      expect(mock.getConsentStatus).toHaveBeenCalledTimes(2);
      mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:false});
      finish({required:false,resolved:true,canRequestAds:true});
      await Promise.resolve();
      expect(mock.loadAd).not.toHaveBeenCalled();
      expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    } finally {stop();}
  });
});

describe("reconcile native ad requests after a missed event", () => {
  it("recovers a cached creative on resume without another ad request", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.getAdStatus.mockResolvedValue({status:"LOADED"});
      mock.events.get("appStateChange")!({isActive:true});
      await vi.waitFor(() => expect(getNativeAdState()).toBe("LOADED"));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
  it("keeps a genuinely active native request single-flight on resume", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("appStateChange")!({isActive:true});
      await vi.waitFor(() => expect(mock.getAdStatus).toHaveBeenCalledTimes(1));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
      expect(getNativeAdState()).toBe("LOADING");
      mock.events.get("adLoaded")!({});
    } finally {stop();}
  });
  it("ignores a stale native idle snapshot after a successful callback", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      let finish!: (value: {status:string}) => void;
      mock.getAdStatus.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
      mock.events.get("appStateChange")!({isActive:true});
      mock.events.get("adLoaded")!({});
      finish({status:"IDLE"});
      await Promise.resolve();
      expect(getNativeAdState()).toBe("LOADED");
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
});

describe("placement replies and renewed connectivity", () => {
  const bounds = {x:0,y:0,width:120,height:120,clipTop:0,clipBottom:400,visible:true,label:"Ad",
    colors:{surface:"#000",border:"#000",foreground:"#fff",muted:"#000",accent:"#fff",accentForeground:"#000"}};
  it("does not let an old NO_AD reply invalidate a newly loaded creative", async () => {
    const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      mock.events.get("adLoaded")!({});
      let finish!: (value:{shown:boolean;reason:string}) => void;
      mock.bounds.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
      setNativeAdBounds(bounds);
      await vi.waitFor(() => expect(mock.bounds).toHaveBeenCalledTimes(1));
      mock.events.get("adGone")!({});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(2));
      mock.events.get("adLoaded")!({});
      finish({shown:false,reason:"NO_AD"});
      await Promise.resolve();
      await Promise.resolve();
      expect(getNativeAdState()).toBe("LOADED");
      expect(mock.loadAd).toHaveBeenCalledTimes(2);
    } finally {stop();}
  });
  it("ignores a previous screen's placement rejection after returning to the gallery", async () => {
    const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      mock.getAdStatus.mockResolvedValue({status:"LOADED"});
      let finish!: (value:{shown:boolean;reason:string}) => void;
      mock.bounds.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
      setNativeAdBounds(bounds);
      await vi.waitFor(() => expect(mock.bounds).toHaveBeenCalledTimes(1));
      vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      finish({shown:false,reason:"NO_AD"});
      await vi.waitFor(() => expect(mock.hide).toHaveBeenCalled());
      setNativeAdBounds(bounds);
      await vi.waitFor(() => expect(mock.bounds).toHaveBeenCalledTimes(2));
      expect(getNativeAdState()).toBe("LOADED");
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
  it("refreshes UMP when native placement rejects consent, without another load", async () => {
    const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      mock.events.get("adLoaded")!({});
      mock.bounds.mockResolvedValueOnce({shown:false,reason:"CONSENT_REQUIRED"});
      setNativeAdBounds(bounds);
      await vi.waitFor(() => expect(mock.getConsentStatus).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
  it("reconciles a cached creative after network returns without a second load", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("networkChanged")!({status:"none"});
      mock.getAdStatus.mockResolvedValue({status:"LOADED"});
      mock.events.get("networkChanged")!({status:"online"});
      await vi.waitFor(() => expect(getNativeAdState()).toBe("LOADED"));
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
});

it("does not process a native status result after the gallery leaves the foreground", async () => {
  const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
  const stop = activateNativeAdSlot();
  try {
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    let finish!: (value:{status:string})=>void;
    mock.getAdStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    await vi.waitFor(()=>expect(mock.getAdStatus).toHaveBeenCalledTimes(1));
    mock.events.get("appStateChange")!({isActive:false});
    finish({status:"IDLE"});
    await Promise.resolve();
    await Promise.resolve();
    expect(getNativeAdState()).toBe("LOADING");
    mock.getAdStatus.mockResolvedValue({status:"LOADED"});
    mock.events.get("appStateChange")!({isActive:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  } finally {stop();}
});

it("treats native load consent rejection as a consent transition and recovers on resume", async () => {
  mock.loadAd.mockResolvedValueOnce({started:false,reason:"CONSENT_REQUIRED"});
  const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
  const stop = activateNativeAdSlot();
  try {
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
    mock.events.get("appStateChange")!({isActive:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(2));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
  } finally {stop();}
});

describe("expired native ad replacement", () => {
  it("reloads once on native expiry while the gallery is active", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      mock.events.get("adGone")!({});
      mock.events.get("adGone")!({});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(2));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });
  it("does not reload an expired creative while the gallery is closed", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    stop();
    mock.events.get("adGone")!({});
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    const reopen = activateNativeAdSlot();
    try {
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(2));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {reopen();}
  });
});

describe("foreground network snapshot recovery", () => {
  it("recovers an offline scheduler when Android missed its online event", async () => {
    mock.getNetworkState.mockResolvedValue({status:"none"});
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      expect(getNativeAdState()).toBe("NO_INTERNET");
      mock.getNetworkState.mockResolvedValue({status:"online"});
      mock.events.get("appStateChange")!({isActive:true});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });

  it("coalesces foreground reads and rejects an obsolete online snapshot", async () => {
    mock.getNetworkState.mockResolvedValue({status:"none"});
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      let finish!: (value:{status:string})=>void;
      mock.getNetworkState.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
      mock.events.get("appStateChange")!({isActive:true});
      document.dispatchEvent(new Event("visibilitychange"));
      expect(mock.getNetworkState).toHaveBeenCalledTimes(2);
      mock.events.get("networkChanged")!({status:"none"});
      finish({status:"online"});
      await Promise.resolve();
      await Promise.resolve();
      expect(getNativeAdState()).toBe("NO_INTERNET");
      expect(mock.loadAd).not.toHaveBeenCalled();
    } finally {stop();}
  });
});

describe("authoritative network event during a stalled snapshot", () => {
  it("allows a fresh online event to unblock admission without parallel reads", async () => {
    mock.getNetworkState.mockResolvedValue({status:"none"});
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      let finish!: (value:{status:string})=>void;
      mock.getNetworkState.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
      mock.events.get("appStateChange")!({isActive:true});
      mock.events.get("networkChanged")!({status:"online"});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("appStateChange")!({isActive:true});
      expect(mock.getNetworkState).toHaveBeenCalledTimes(2);
      finish({status:"none"});
      mock.events.get("adLoaded")!({});
      await Promise.resolve();
      expect(getNativeAdState()).toBe("LOADED");
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    } finally {stop();}
  });
});

describe("malformed native consent receipts", () => {
  it("does not admit an ad from an incomplete grant and recovers on a valid event", async () => {
    const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
    mock.getConsentStatus.mockResolvedValue({canRequestAds:true});
    const stop = activateNativeAdSlot();
    try {
      await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_PENDING"));
      expect(mock.loadAd).not.toHaveBeenCalled();
      mock.events.get("consentUpdated")!({required:true,canRequestAds:true});
      expect(mock.loadAd).not.toHaveBeenCalled();
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(() => expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    } finally {stop();}
  });
});

it("does not start a new ad on a failed foreground connectivity snapshot", async () => {
  const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
  const stop = activateNativeAdSlot();
  try {
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.getNetworkState.mockRejectedValueOnce(new Error("bridge unavailable"));
    mock.events.get("appStateChange")!({isActive:true});
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("WAITING_FOR_NETWORK"));
    expect(mock.loadAd).not.toHaveBeenCalled();
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
  } finally {stop();}
});

it("completes authoritative consent initialization despite a stalled optional App listener", async () => {
  mock.appListener.mockImplementationOnce(()=>new Promise(()=>{}));
  mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try {
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
  } finally {stop();}
});

it("recovers a rejected optional lifecycle subscription without restarting the ad bridge", async () => {
  mock.appListener.mockRejectedValueOnce(new Error("optional listener unavailable"));
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try {
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    await vi.waitFor(()=>expect(mock.appListener).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    await Promise.resolve();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(()=>expect(mock.appListener).toHaveBeenCalledTimes(2));
    await vi.waitFor(()=>expect(mock.events.has("appStateChange")).toBe(true));
    await Promise.resolve();
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(mock.appListener).toHaveBeenCalledTimes(2);
    expect(mock.addListener).toHaveBeenCalledTimes(5);
  } finally {stop();}
});

it("defers native ad startup until the gallery is actually visible", async () => {
  vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try {
    await Promise.resolve();
    expect(mock.addListener).not.toHaveBeenCalled();
    vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    expect(mock.addListener).toHaveBeenCalledTimes(5);
    expect(mock.loadAd).not.toHaveBeenCalled();
  } finally {stop();}
});

it("keeps UMP initialized when the initial connectivity read fails",async()=>{
  mock.getNetworkState.mockRejectedValueOnce(new Error("network bridge unavailable"));
  mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("WAITING_FOR_NETWORK"));
    expect(mock.loadAd).not.toHaveBeenCalled();
    expect(mock.addListener).toHaveBeenCalledTimes(5);
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.addListener).toHaveBeenCalledTimes(5);
  }finally{stop();}
});

it("keeps ad listeners and waits for consent after a rejected initial UMP snapshot",async()=>{
  mock.getConsentStatus.mockRejectedValueOnce(new Error("consent bridge unavailable"));
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_PENDING"));
    expect(mock.loadAd).not.toHaveBeenCalled();
    expect(mock.addListener).toHaveBeenCalledTimes(5);
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.addListener).toHaveBeenCalledTimes(5);
  }finally{stop();}
});

describe("authoritative privacy form consent",()=>{
  it("uses the complete form receipt without a follow-up bridge read",async()=>{
    const {showPrivacyOptions,getNativeAdState}=await import("./native-ads");
    mock.privacyForm.mockResolvedValue({required:true,resolved:true,canRequestAds:false});
    expect(await showPrivacyOptions()).toBe(true);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    expect(mock.getConsentStatus).not.toHaveBeenCalled();
    expect(mock.loadAd).not.toHaveBeenCalled();
  });
  it("does not allow a stale form receipt to supersede a newer native consent event",async()=>{
    const {activateNativeAdSlot,getNativeAdState,showPrivacyOptions}=await import("./native-ads");
    const stop=activateNativeAdSlot();
    try{
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      let finish!: (value:{required:boolean;resolved:boolean;canRequestAds:boolean})=>void;
      mock.privacyForm.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
      const form=showPrivacyOptions();
      mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:false});
      finish({required:false,resolved:true,canRequestAds:true});
      expect(await form).toBe(true);
      expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
      expect(mock.loadAd).not.toHaveBeenCalled();
      expect(mock.getConsentStatus).toHaveBeenCalledTimes(1);
    }finally{stop();}
  });
  it("fails closed if an older form bridge cannot confirm the current grant",async()=>{
    const {activateNativeAdSlot,getNativeAdState,showPrivacyOptions}=await import("./native-ads");
    const stop=activateNativeAdSlot();
    try{
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
      mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:true});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
      mock.events.get("adLoaded")!({});
      mock.getConsentStatus.mockRejectedValueOnce(new Error("unavailable"));
      expect(await showPrivacyOptions()).toBe(true);
      expect(getNativeAdState()).toBe("CONSENT_PENDING");
      expect(mock.loadAd).toHaveBeenCalledTimes(1);
    }finally{stop();}
  });
});

describe("independent initial native snapshots",()=>{
  it("keeps UMP responsive while the initial network callback is stalled",async()=>{
    let finish!: (value:{status:string})=>void;
    mock.getNetworkState.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
    const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
    const stop=activateNativeAdSlot();
    try{
      await vi.waitFor(()=>expect(getNativeAdState()).toBe("WAITING_FOR_NETWORK"));
      expect(mock.getConsentStatus).toHaveBeenCalledTimes(1);
      expect(mock.loadAd).not.toHaveBeenCalled();
      mock.events.get("networkChanged")!({status:"online"});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
      finish({status:"none"});
      await Promise.resolve();
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    }finally{stop();}
  });
  it("accepts a current UMP event while the initial consent callback is stalled",async()=>{
    let finish!: (value:{required:boolean;resolved:boolean;canRequestAds:boolean})=>void;
    mock.getConsentStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
    const stop=activateNativeAdSlot();
    try{
      await vi.waitFor(()=>expect(mock.getConsentStatus).toHaveBeenCalledTimes(1));
      expect(getNativeAdState()).toBe("CONSENT_PENDING");
      expect(mock.loadAd).not.toHaveBeenCalled();
      mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
      await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
      finish({required:true,resolved:true,canRequestAds:false});
      await Promise.resolve();
      mock.events.get("adLoaded")!({});
      expect(getNativeAdState()).toBe("LOADED");
    }finally{stop();}
  });
});

it("recovers consent on resume even when an older superseded read never returned",async()=>{
  let finish!: (value:{required:boolean;resolved:boolean;canRequestAds:boolean})=>void;
  mock.getConsentStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(mock.getConsentStatus).toHaveBeenCalledTimes(1));
    mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:false});
    mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    finish({required:true,resolved:true,canRequestAds:false});
    await Promise.resolve();
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
  }finally{stop();}
});

it("recovers current creative status while an obsolete request status read is unresolved", async () => {
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try {
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    let finish!: (value:{status:string})=>void;
    mock.getAdStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    mock.events.get("adLoaded")!({});
    mock.getAdStatus.mockResolvedValue({status:"LOADED"});
    mock.events.get("appStateChange")!({isActive:true});
    expect(mock.getAdStatus).toHaveBeenCalledTimes(2);
    finish({status:"IDLE"});
    await Promise.resolve();
    await Promise.resolve();
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  } finally {stop();}
});

it("refreshes current privacy settings after a newer form even if an older read stalls",async()=>{
  let oldFinish!: (r:{required:boolean})=>void;
  let currentFinish!: (r:{required:boolean})=>void;
  mock.privacyStatus.mockImplementationOnce(()=>new Promise(resolve=>{oldFinish=resolve;}));
  mock.privacyForm.mockResolvedValue({required:true,resolved:true,canRequestAds:false});
  const {usePrivacyOptionsRequired,showPrivacyOptions}=await import("./native-ads");
  const hook=renderHook(()=>usePrivacyOptionsRequired());
  try{
    expect(mock.privacyStatus).toHaveBeenCalledTimes(1);
    await act(async()=>{expect(await showPrivacyOptions()).toBe(true);});
    expect(hook.result.current).toBe(true);
    expect(mock.privacyStatus).toHaveBeenCalledTimes(1);
    mock.privacyStatus.mockImplementationOnce(()=>new Promise(resolve=>{currentFinish=resolve;}));
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(mock.privacyStatus).toHaveBeenCalledTimes(2);
    await act(async()=>{oldFinish({required:false});});
    expect(hook.result.current).toBe(true);
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(mock.privacyStatus).toHaveBeenCalledTimes(2);
    await act(async()=>{currentFinish({required:false});});
    expect(hook.result.current).toBe(false);
    expect(mock.loadAd).not.toHaveBeenCalled();
  }finally{hook.unmount();}
});

it("suspends old ad consent while a legacy privacy form status read is pending",async()=>{
  const {activateNativeAdSlot,getNativeAdState,showPrivacyOptions}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    let finish!: (r:{required:boolean;resolved:boolean;canRequestAds:boolean})=>void;
    mock.getConsentStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const form=showPrivacyOptions();
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_PENDING"));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("CONSENT_PENDING");
    mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:false});
    finish({required:false,resolved:true,canRequestAds:true});
    expect(await form).toBe(true);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("retires callbacks from a failed native ad initialization before retrying",async()=>{
  let rejectBuild!: (reason:Error)=>void;
  mock.getBuildInfo.mockImplementationOnce(()=>new Promise((_resolve,reject)=>{rejectBuild=reject;}));
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(mock.getBuildInfo).toHaveBeenCalledTimes(1));
    const oldConsent=mock.events.get("consentUpdated")!;
    const oldLoaded=mock.events.get("adLoaded")!;
    oldConsent({required:false,resolved:true,canRequestAds:true});
    oldLoaded({});
    rejectBuild(new Error("bridge unavailable"));
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_PENDING"));
    oldConsent({required:false,resolved:true,canRequestAds:true});
    oldLoaded({});
    expect(getNativeAdState()).toBe("CONSENT_PENDING");
    expect(mock.loadAd).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    oldConsent({required:false,resolved:true,canRequestAds:true});
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    expect(mock.loadAd).not.toHaveBeenCalled();
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
  }finally{stop();}
});

it("recovers after malformed build identity even when old listener removal stalls",async()=>{
  const removals=vi.fn(()=>new Promise<void>(()=>{}));
  mock.addListener.mockImplementation(async(name,cb)=>{
    mock.events.set(name,cb);return {remove:removals};
  });
  mock.getBuildInfo.mockResolvedValueOnce({testAds:"false"});
  const {activateNativeAdSlot,getNativeAdState,isTestAdsBuild}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(removals).toHaveBeenCalledTimes(5));
    expect(getNativeAdState()).toBe("CONSENT_PENDING");
    expect(isTestAdsBuild()).toBe(false);
    expect(mock.loadAd).not.toHaveBeenCalled();
    const obsolete=mock.events.get("consentUpdated")!;
    await Promise.resolve();await Promise.resolve();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    expect(mock.getBuildInfo).toHaveBeenCalledTimes(2);
    expect(isTestAdsBuild()).toBe(true);
    obsolete({required:false,resolved:true,canRequestAds:true});
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
  }finally{stop();}
});

it("never places a creative before native ad build identity is confirmed",async()=>{
  let finish!: (v:{testAds:boolean})=>void;
  mock.getBuildInfo.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
  mock.loadAd.mockResolvedValueOnce({started:false,reason:"ALREADY_LOADED"});
  const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  const bounds={x:0,y:0,width:120,height:120,clipTop:0,clipBottom:400,visible:true,label:"Ad",
    colors:{surface:"#000",border:"#000",foreground:"#fff",muted:"#000",accent:"#fff",accentForeground:"#000"}};
  try{
    await vi.waitFor(()=>expect(mock.getBuildInfo).toHaveBeenCalledTimes(1));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).not.toBe("LOADED");
    setNativeAdBounds(bounds);
    expect(mock.bounds).not.toHaveBeenCalled();
    expect(mock.loadAd).not.toHaveBeenCalled();
    finish({testAds:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    setNativeAdBounds(bounds);
    await vi.waitFor(()=>expect(mock.bounds).toHaveBeenCalledTimes(1));
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("recovers authoritative creative status after a malformed ad failure event without a duplicate load",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.getAdStatus.mockResolvedValue({status:"LOADED"});
    expect(()=>mock.events.get("adFailed")!(null)).not.toThrow();
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("reconciles a malformed load receipt with an actual loaded creative",async()=>{
  mock.loadAd.mockResolvedValueOnce(null);
  mock.getAdStatus.mockResolvedValue({status:"LOADED"});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("keeps an active SDK request single-flight after an invalid load receipt",async()=>{
  mock.loadAd.mockResolvedValueOnce({started:"false"});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.getAdStatus).toHaveBeenCalledTimes(1));
    expect(getNativeAdState()).toBe("LOADING");
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("recovers an already loaded creative after a rejected load callback without retrying",async()=>{
  mock.loadAd.mockRejectedValueOnce(new Error("bridge callback lost"));
  mock.getAdStatus.mockResolvedValue({status:"LOADED"});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("suspends an old ad grant after a lost privacy form result",async()=>{
  const {activateNativeAdSlot,getNativeAdState,showPrivacyOptions}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    mock.privacyForm.mockRejectedValueOnce(new Error("lost form callback"));
    mock.getConsentStatus.mockRejectedValueOnce(new Error("status unavailable"));
    expect(await showPrivacyOptions()).toBe(false);
    expect(getNativeAdState()).toBe("CONSENT_PENDING");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:false});
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
  }finally{stop();}
});

it("does not revoke a newer authoritative consent event on rejection of an obsolete form",async()=>{
  const {activateNativeAdSlot,getNativeAdState,showPrivacyOptions}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    let reject!: (e:Error)=>void;
    mock.privacyForm.mockImplementationOnce(()=>new Promise((_resolve,r)=>{reject=r;}));
    const pending=showPrivacyOptions();
    mock.events.get("consentUpdated")!({required:true,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    reject(new Error("obsolete callback"));
    expect(await pending).toBe(false);
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.getConsentStatus).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("retries an unexplained placement rejection without loading a second creative",async()=>{
  mock.bounds.mockResolvedValueOnce({shown:false});
  const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    setNativeAdBounds({x:0,y:0,width:120,height:120,clipTop:0,clipBottom:400,visible:true,label:"Ad",
      colors:{surface:"#000",border:"#000",foreground:"#fff",muted:"#000",accent:"#000",accentForeground:"#fff"}});
    await vi.waitFor(()=>expect(mock.bounds).toHaveBeenCalledTimes(2));
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    expect(getNativeAdState()).toBe("LOADED");
  }finally{stop();}
});

it("reconciles an unexplained negative load receipt with the actual native creative",async()=>{
  mock.loadAd.mockResolvedValueOnce({started:false,reason:"UNKNOWN"});
  mock.getAdStatus.mockResolvedValue({status:"LOADED"});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("waits for new slot geometry instead of retrying a legitimately too-small ad slot",async()=>{
  mock.bounds.mockResolvedValueOnce({shown:false,reason:"AD_SLOT_TOO_SMALL"});
  const {activateNativeAdSlot,getNativeAdState,setNativeAdBounds}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    const bounds={x:0,y:0,width:120,height:120,clipTop:0,clipBottom:400,visible:true,label:"Ad",
      colors:{surface:"#000",border:"#000",foreground:"#fff",muted:"#000",accent:"#000",accentForeground:"#fff"}};
    setNativeAdBounds(bounds);
    await vi.waitFor(()=>expect(mock.bounds).toHaveBeenCalledTimes(1));
    await new Promise(resolve=>setTimeout(resolve,300));
    expect(mock.bounds).toHaveBeenCalledTimes(1);
    setNativeAdBounds({...bounds,height:240});
    await vi.waitFor(()=>expect(mock.bounds).toHaveBeenCalledTimes(2));
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});

it("recovers an expired cached ad on actual reconnection even without an adGone event",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    mock.events.get("networkChanged")!({status:"none"});
    mock.getAdStatus.mockResolvedValueOnce({status:"IDLE"});
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(2));
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    expect(getNativeAdState()).toBe("LOADING");
    mock.events.get("adLoaded")!({});
  }finally{stop();}
});

it("retains a healthy creative on reconnection without duplicate loads or repeated online reads",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    mock.events.get("networkChanged")!({status:"none"});
    mock.getAdStatus.mockResolvedValue({status:"LOADED"});
    mock.events.get("networkChanged")!({status:"online"});
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(()=>expect(mock.getAdStatus).toHaveBeenCalledTimes(1));
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    expect(getNativeAdState()).toBe("LOADED");
  }finally{stop();}
});

it("never resurrects an expired native creative from an older status reply while offline",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    let finish!: (value:{status:string})=>void;
    mock.getAdStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    await vi.waitFor(()=>expect(mock.getAdStatus).toHaveBeenCalledTimes(1));
    await vi.waitFor(()=>expect(mock.getNetworkState).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    mock.events.get("networkChanged")!({status:"none"});
    mock.events.get("adGone")!({});
    expect(getNativeAdState()).toBe("NO_INTERNET");
    finish({status:"LOADED"});
    await Promise.resolve();await Promise.resolve();
    expect(getNativeAdState()).toBe("NO_INTERNET");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(2));
  }finally{stop();}
});


it("recovers the privacy settings entry after a synchronous native status failure",async()=>{
  mock.privacyStatus.mockImplementationOnce(()=>{throw Error("bridge unavailable");});
  const {usePrivacyOptionsRequired}=await import("./native-ads");
  const hook=renderHook(()=>usePrivacyOptionsRequired());
  try{
    expect(hook.result.current).toBe(false);
    mock.privacyStatus.mockResolvedValue({required:true});
    await act(async()=>{window.dispatchEvent(new Event("focus"));});
    expect(hook.result.current).toBe(true);
    expect(mock.privacyStatus).toHaveBeenCalledTimes(2);
  }finally{hook.unmount();}
});


it("ignores callbacks from a rejected lifecycle subscription after recovering the current listener",async()=>{
  let obsolete!:(event:unknown)=>void;
  mock.appListener.mockImplementationOnce(async (_name,cb)=>{
    obsolete=cb;
    throw Error("lost listener acknowledgement");
  });
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    await vi.waitFor(()=>expect(mock.appListener).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    await Promise.resolve();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(()=>expect(mock.events.has("appStateChange")).toBe(true));
    mock.events.get("appStateChange")!({isActive:true});
    obsolete({isActive:false});
    mock.events.get("appStateChange")!({isActive:"false"});
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
  }finally{stop();}
});


it("keeps consent and ad loading functional even if the optional native logging bridge throws",async()=>{
  mock.log.mockImplementation(()=>{throw Error("logcat unavailable");});
  const {activateNativeAdSlot,getNativeAdState,subscribeNativeAd}=await import("./native-ads");
  const listener=vi.fn(), unsubscribe=subscribeNativeAd(listener);
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    expect(mock.loadAd).not.toHaveBeenCalled();
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    mock.events.get("adLoaded")!({});
    expect(getNativeAdState()).toBe("LOADED");
    expect(listener).toHaveBeenCalled();
  }finally{stop();unsubscribe();}
});


it("refreshes the UMP settings entry on pageshow and removes the listener after leaving settings",async()=>{
  const {usePrivacyOptionsRequired}=await import("./native-ads");
  const hook=renderHook(()=>usePrivacyOptionsRequired());
  try{
    await act(async()=>{await Promise.resolve();});
    expect(hook.result.current).toBe(false);
    mock.privacyStatus.mockResolvedValue({required:true});
    await act(async()=>{window.dispatchEvent(new Event("pageshow"));});
    expect(hook.result.current).toBe(true);
  }finally{hook.unmount();}
  const calls=mock.privacyStatus.mock.calls.length;
  window.dispatchEvent(new Event("pageshow"));
  await Promise.resolve();
  expect(mock.privacyStatus).toHaveBeenCalledTimes(calls);
});


it("recovers pending UMP consent when the gallery page returns and detaches on unmount",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.getConsentStatus.mockResolvedValue({required:false,resolved:true,canRequestAds:true});
    window.dispatchEvent(new Event("pageshow"));
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
  }finally{stop();}
  const reads=mock.getConsentStatus.mock.calls.length;
  const netReads=mock.getNetworkState.mock.calls.length;
  window.dispatchEvent(new Event("pageshow"));
  await Promise.resolve();
  expect(mock.getConsentStatus).toHaveBeenCalledTimes(reads);
  expect(mock.getNetworkState).toHaveBeenCalledTimes(netReads);
});


it("recovers a timed-out UMP status read on a later visible event without accepting its late grant",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  vi.useFakeTimers();
  let late!:(v:{required:boolean;resolved:boolean;canRequestAds:boolean})=>void;
  mock.getConsentStatus.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}));
  const stop=activateNativeAdSlot();
  try{
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.getConsentStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    expect(mock.loadAd).not.toHaveBeenCalled();
    mock.getConsentStatus.mockResolvedValue({required:true,resolved:true,canRequestAds:false});
    window.dispatchEvent(new Event("pageshow"));
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.getConsentStatus).toHaveBeenCalledTimes(2);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    late({required:false,resolved:true,canRequestAds:true});
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.loadAd).not.toHaveBeenCalled();
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
  }finally{stop();vi.useRealTimers();}
});

it("recovers a timed-out privacy settings status only after a later lifecycle event",async()=>{
  const {usePrivacyOptionsRequired}=await import("./native-ads");
  vi.useFakeTimers();
  let late!:(v:{required:boolean})=>void;
  mock.privacyStatus.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}));
  const hook=renderHook(()=>usePrivacyOptionsRequired());
  try{
    await act(async()=>{await vi.advanceTimersByTimeAsync(5001);});
    expect(mock.privacyStatus).toHaveBeenCalledTimes(1);
    mock.privacyStatus.mockResolvedValue({required:true});
    await act(async()=>{window.dispatchEvent(new Event("focus"));await vi.advanceTimersByTimeAsync(0);});
    expect(hook.result.current).toBe(true);
    await act(async()=>{late({required:false});await vi.advanceTimersByTimeAsync(0);});
    expect(hook.result.current).toBe(true);
  }finally{hook.unmount();vi.useRealTimers();}
});


it("recovers the optional App subscription after its acknowledgement is lost",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  let late!:(h:{remove:()=>Promise<void>})=>void;
  let obsolete!:(event:unknown)=>void;
  const remove=vi.fn(async()=>{});
  mock.appListener.mockImplementationOnce((_name,cb)=>{
    obsolete=cb;return new Promise(r=>{late=r;});
  });
  vi.useFakeTimers();
  const stop=activateNativeAdSlot();
  try{
    await vi.advanceTimersByTimeAsync(0);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    expect(mock.appListener).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    window.dispatchEvent(new Event("pageshow"));
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.events.has("appStateChange")).toBe(true);
    obsolete({isActive:false});
    late({remove});
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  }finally{stop();vi.useRealTimers();}
});


it("recovers a lost required ad listener acknowledgement and retires its callback",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  let obsolete!:(event:unknown)=>void;
  let finish!:(h:{remove:()=>Promise<void>})=>void;
  const remove=vi.fn(async()=>{});
  mock.addListener.mockImplementationOnce((_name,cb)=>{obsolete=cb;return new Promise(resolve=>{finish=resolve;});});
  vi.useFakeTimers();
  const stop=activateNativeAdSlot();
  try{
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.addListener).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    expect(getNativeAdState()).toBe("CONSENT_PENDING");
    expect(mock.loadAd).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2001);
    expect(mock.addListener).toHaveBeenCalledTimes(6);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    finish({remove});
    obsolete({status:"none"});
    await vi.advanceTimersByTimeAsync(0);
    expect(remove).toHaveBeenCalledTimes(1);
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();vi.useRealTimers();}
});

it("recovers a lost native ad build identity and ignores its late reply",async()=>{
  const {activateNativeAdSlot,getNativeAdState,isTestAdsBuild}=await import("./native-ads");
  let finish!:(value:{testAds:boolean})=>void;
  mock.getBuildInfo.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  vi.useFakeTimers();
  const stop=activateNativeAdSlot();
  try{
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.getBuildInfo).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    expect(mock.loadAd).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2001);
    expect(mock.getBuildInfo).toHaveBeenCalledTimes(2);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    expect(isTestAdsBuild()).toBe(true);
    finish({testAds:false});
    await vi.advanceTimersByTimeAsync(0);
    expect(isTestAdsBuild()).toBe(true);
  }finally{stop();vi.useRealTimers();}
});

it("recovers a timed-out creative status read without a duplicate load",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  vi.useFakeTimers();
  const stop=activateNativeAdSlot();
  try{
    await vi.advanceTimersByTimeAsync(0);
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.advanceTimersByTimeAsync(0);
    let finish!:(value:{status:string})=>void;
    mock.getAdStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5001);
    mock.getAdStatus.mockResolvedValue({status:"LOADED"});
    window.dispatchEvent(new Event("pageshow"));
    await vi.advanceTimersByTimeAsync(0);
    expect(getNativeAdState()).toBe("LOADED");
    finish({status:"IDLE"});
    await vi.advanceTimersByTimeAsync(0);
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();vi.useRealTimers();}
});


it("retires a native status read across a rapid background and foreground transition",async()=>{
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
    let finish!:(value:{status:string})=>void;
    mock.getAdStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    expect(mock.getAdStatus).toHaveBeenCalledTimes(1);
    mock.events.get("appStateChange")!({isActive:false});
    mock.getAdStatus.mockResolvedValue({status:"LOADED"});
    mock.events.get("appStateChange")!({isActive:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("LOADED"));
    finish({status:"IDLE"});
    await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(getNativeAdState()).toBe("LOADED");
    expect(mock.loadAd).toHaveBeenCalledTimes(1);
  }finally{stop();}
});


it("does not admit an old consent grant after the gallery returns to the foreground",async()=>{
  let finish!:(value:{required:boolean;resolved:boolean;canRequestAds:boolean})=>void;
  mock.getConsentStatus.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(mock.getConsentStatus).toHaveBeenCalledTimes(1));
    await vi.waitFor(()=>expect(mock.events.has("appStateChange")).toBe(true));
    mock.events.get("appStateChange")!({isActive:false});
    mock.getConsentStatus.mockResolvedValue({required:true,resolved:true,canRequestAds:false});
    mock.events.get("appStateChange")!({isActive:true});
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    finish({required:false,resolved:true,canRequestAds:true});
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(getNativeAdState()).toBe("CONSENT_REQUIRED");
    expect(mock.loadAd).not.toHaveBeenCalled();
  }finally{stop();}
});


it("retires old network snapshots across background and foreground without starting an ad on stale online state",async()=>{
  mock.getNetworkState.mockResolvedValue({status:"none"});
  const {activateNativeAdSlot,getNativeAdState}=await import("./native-ads");
  const stop=activateNativeAdSlot();
  try{
    await vi.waitFor(()=>expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("consentUpdated")!({required:false,resolved:true,canRequestAds:true});
    expect(getNativeAdState()).toBe("NO_INTERNET");
    let old!:(value:{status:string})=>void;
    let fresh!:(value:{status:string})=>void;
    mock.getNetworkState.mockImplementationOnce(()=>new Promise(resolve=>{old=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    mock.events.get("appStateChange")!({isActive:false});
    mock.getNetworkState.mockImplementationOnce(()=>new Promise(resolve=>{fresh=resolve;}));
    mock.events.get("appStateChange")!({isActive:true});
    expect(mock.getNetworkState).toHaveBeenCalledTimes(3);
    old({status:"online"});
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(mock.loadAd).not.toHaveBeenCalled();
    fresh({status:"none"});
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(getNativeAdState()).toBe("NO_INTERNET");
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(()=>expect(mock.loadAd).toHaveBeenCalledTimes(1));
  }finally{stop();}
});


it("retires a privacy settings snapshot across a hidden screen and a new visit",async()=>{
  let old!:(value:{required:boolean})=>void;
  mock.privacyStatus.mockImplementationOnce(()=>new Promise(resolve=>{old=resolve;}));
  const {usePrivacyOptionsRequired}=await import("./native-ads");
  const hook=renderHook(()=>usePrivacyOptionsRequired());
  const visibility=vi.spyOn(document,"visibilityState","get");
  try{
    visibility.mockReturnValue("hidden");
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    mock.privacyStatus.mockResolvedValue({required:true});
    visibility.mockReturnValue("visible");
    await act(async()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current).toBe(true);
    await act(async()=>{old({required:false});});
    expect(hook.result.current).toBe(true);
    let retired!:(value:{required:boolean})=>void;
    mock.privacyStatus.mockImplementationOnce(()=>new Promise(resolve=>{retired=resolve;}));
    act(()=>window.dispatchEvent(new Event("focus")));
    hook.unmount();
    mock.privacyStatus.mockResolvedValue({required:true});
    const next=renderHook(()=>usePrivacyOptionsRequired());
    try{
      await act(async()=>{retired({required:false});});
      expect(next.result.current).toBe(true);
    }finally{next.unmount();}
  }finally{visibility.mockRestore();hook.unmount();}
});

it.each(["resolved", "rejected", "legacy"] as const)("recovers a missed final consent event after a %s privacy form", async outcome => {
  const {activateNativeAdSlot,getNativeAdState,showPrivacyOptions} = await import("./native-ads");
  const stop = activateNativeAdSlot();
  try {
    await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    let finish!: (value: unknown) => void;
    let fail!: (error: Error) => void;
    mock.privacyForm.mockImplementationOnce(() => new Promise((resolve,reject) => {finish=resolve;fail=reject;}));
    const pending = showPrivacyOptions();
    mock.events.get("consentUpdated")!({required:true,resolved:false,canRequestAds:false});
    expect(getNativeAdState()).toBe("CONSENT_PENDING");
    mock.getConsentStatus.mockResolvedValue({required:true,resolved:true,canRequestAds:false});
    if (outcome === "resolved")
      finish({required:true,resolved:true,canRequestAds:true});
    else if (outcome === "legacy") finish({required:true});
    else fail(new Error("lost final form callback"));
    expect(await pending).toBe(outcome !== "rejected");
    await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    expect(mock.getConsentStatus).toHaveBeenCalledTimes(2);
    expect(mock.loadAd).not.toHaveBeenCalled();
    expect(mock.privacyForm).toHaveBeenCalledTimes(1);
  } finally {stop();}
});

it("recovers pending UMP on actual reconnection without repeating reads or requesting ads after denial", async () => {
  mock.getNetworkState.mockResolvedValue({status:"none"});
  mock.getConsentStatus.mockResolvedValue({required:true,resolved:false,canRequestAds:false});
  const {activateNativeAdSlot,getNativeAdState} = await import("./native-ads");
  const stop = activateNativeAdSlot();
  try {
    await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_PENDING"));
    await vi.waitFor(() => expect(mock.getConsentStatus).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve,0));
    mock.getConsentStatus.mockResolvedValue({required:true,resolved:true,canRequestAds:false});
    mock.events.get("networkChanged")!({status:"online"});
    mock.events.get("networkChanged")!({status:"online"});
    await vi.waitFor(() => expect(getNativeAdState()).toBe("CONSENT_REQUIRED"));
    mock.events.get("networkChanged")!({status:"none"});
    mock.events.get("networkChanged")!({status:"online"});
    expect(mock.getConsentStatus).toHaveBeenCalledTimes(2);
    expect(mock.loadAd).not.toHaveBeenCalled();
  } finally {stop();}
});
