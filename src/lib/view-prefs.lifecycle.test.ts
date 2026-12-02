import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
beforeEach(()=>{vi.resetModules();localStorage.clear();});
const key="vault.viewprefs.v1";
const saved=(columns:number)=>JSON.stringify({folders:{columns,field:"name",dir:"asc"},media:{columns:3,field:"created",dir:"desc"}});
it("refreshes a missed persisted layout update on focus without writing or changing the other scope",async()=>{
  localStorage.setItem(key,saved(2));
  const {useViewPrefs,getPrefs}=await import("./view-prefs");
  const hook=renderHook(()=>useViewPrefs("folders"));
  try{
    const media=getPrefs("media");
    expect(hook.result.current[0].columns).toBe(2);
    localStorage.setItem(key,saved(4));
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(hook.result.current[0].columns).toBe(4);
    expect(getPrefs("media")).toBe(media);
    expect(localStorage.getItem(key)).toBe(saved(4));
  }finally{hook.unmount();}
});
it("recovers a persisted change made while no settings subscriber was mounted",async()=>{
  localStorage.setItem(key,saved(2));
  const {getPrefs,useViewPrefs}=await import("./view-prefs");
  expect(getPrefs("folders").columns).toBe(2);
  localStorage.setItem(key,saved(4));
  const hook=renderHook(()=>useViewPrefs("folders"));
  try{expect(hook.result.current[0].columns).toBe(4);}
  finally{hook.unmount();}
});


it("recovers saved grid preferences when the WebView becomes visible or returns from page cache",async()=>{
  localStorage.setItem(key,saved(2));
  const {useViewPrefs,getPrefs}=await import("./view-prefs");
  const hook=renderHook(()=>useViewPrefs("folders"));
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  try{
    const media=getPrefs("media");
    localStorage.setItem(key,saved(4));
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current[0].columns).toBe(2);
    visibility.mockReturnValue("visible");
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current[0].columns).toBe(4);
    localStorage.setItem(key,saved(3));
    act(()=>window.dispatchEvent(new Event("pageshow")));
    expect(hook.result.current[0].columns).toBe(3);
    expect(getPrefs("media")).toBe(media);
  }finally{visibility.mockRestore();hook.unmount();}
});
