import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("language choice when Android WebView storage is unavailable", () => {
  it("keeps manual language in the session even when localStorage throws", async () => {
    vi.resetModules();
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("storage blocked"); },
      setItem: () => { throw new Error("storage blocked"); },
    });
    const { getLang, hasLang, setLang } = await import("./i18n");
    setLang("kk");
    expect(getLang()).toBe("kk");
    expect(hasLang()).toBe(true);
    setLang("ru");
    expect(getLang()).toBe("ru");
  });

  it("keeps a valid saved choice and never replaces it by detection", async () => {
    vi.resetModules();
    let saved = "ar";
    vi.stubGlobal("localStorage", {
      getItem: () => saved,
      setItem: (_key: string, value: string) => { saved = value; },
    });
    const { ensureLangResolved, setLang, getLang } = await import("./i18n");
    expect(ensureLangResolved()).toBe("ar");
    setLang("kk");
    expect(ensureLangResolved()).toBe("kk");
    expect(getLang()).toBe("kk");
  });
});

it("does not replace a saved language when startup storage is temporarily unreadable",async()=>{
  vi.resetModules();
  let blocked=true;
  const save=vi.fn();
  vi.stubGlobal("localStorage",{
    getItem:()=>{if(blocked)throw new Error("unavailable");return "kk";},
    setItem:save,
  });
  const {ensureLangResolved,getLang}=await import("./i18n");
  ensureLangResolved();
  expect(save).not.toHaveBeenCalled();
  blocked=false;
  expect(ensureLangResolved()).toBe("kk");
  expect(getLang()).toBe("kk");
  expect(save).not.toHaveBeenCalled();
});

it("preserves the current language on failed external reads and applies a later valid choice",async()=>{
  vi.resetModules();
  let blocked=false, stored="ar";
  vi.stubGlobal("localStorage",{
    getItem:()=>{if(blocked)throw new Error("unavailable");return stored;},
    setItem:(_key:string,value:string)=>{stored=value;},
  });
  const {ensureLangResolved,useLang}=await import("./i18n");
  expect(ensureLangResolved()).toBe("ar");
  const hook=renderHook(()=>useLang());
  try{
    blocked=true;
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"vault.lang"})));
    expect(hook.result.current[0]).toBe("ar");
    blocked=false;stored="kk";
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"vault.lang"})));
    expect(hook.result.current[0]).toBe("kk");
    expect(document.documentElement.getAttribute("dir")).toBe("ltr");
  }finally{hook.unmount();}
});

it("recovers a missed language update on focus without replacing the durable choice",async()=>{
  vi.resetModules();
  let blocked=false,stored="ar";
  const save=vi.fn();
  vi.stubGlobal("localStorage",{getItem:()=>{if(blocked)throw new Error("unavailable");return stored;},setItem:save});
  const {ensureLangResolved,useLang}=await import("./i18n");
  expect(ensureLangResolved()).toBe("ar");
  const hook=renderHook(()=>useLang());
  try{
    blocked=true;stored="kk";
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"vault.lang"})));
    expect(hook.result.current[0]).toBe("ar");
    blocked=false;
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(hook.result.current[0]).toBe("kk");
    expect(document.documentElement.getAttribute("lang")).toBe("kk");
    expect(save).not.toHaveBeenCalled();
  }finally{hook.unmount();}
});

it("uses a consistent detected language during startup failure and recovers on focus",async()=>{
  vi.resetModules();
  let blocked=true;
  const save=vi.fn();
  vi.stubGlobal("localStorage",{getItem:()=>{if(blocked)throw new Error("unavailable");return "kk";},setItem:save});
  const {ensureLangResolved,getLang,useLang}=await import("./i18n");
  const fallback=ensureLangResolved();
  expect(getLang()).toBe(fallback);
  const hook=renderHook(()=>useLang());
  try{
    expect(hook.result.current[0]).toBe(fallback);
    blocked=false;
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(hook.result.current[0]).toBe("kk");
    expect(save).not.toHaveBeenCalled();
  }finally{hook.unmount();}
});


it("recovers an unreadable startup language when the app becomes visible without focus",async()=>{
  vi.resetModules();
  let blocked=true;
  const save=vi.fn();
  vi.stubGlobal("localStorage",{getItem:()=>{if(blocked)throw Error("unavailable");return "kk";},setItem:save});
  const {ensureLangResolved,useLang}=await import("./i18n");
  const provisional=ensureLangResolved();
  const hook=renderHook(()=>useLang());
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  try{
    blocked=false;
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current[0]).toBe(provisional);
    visibility.mockReturnValue("visible");
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current[0]).toBe("kk");
    expect(save).not.toHaveBeenCalled();
  }finally{visibility.mockRestore();hook.unmount();}
});


it("finishes first-launch detection when previously unreadable storage is genuinely empty",async()=>{
  vi.resetModules();
  let blocked=true,stored:string|null=null;
  const save=vi.fn((_key:string,value:string)=>{stored=value;});
  vi.stubGlobal("localStorage",{getItem:()=>{if(blocked)throw Error("unavailable");return stored;},setItem:save});
  const locales=vi.spyOn(navigator,"languages","get").mockReturnValue(["kk-KZ"]);
  const {ensureLangResolved,useLang}=await import("./i18n");
  expect(ensureLangResolved()).toBe("kk");
  const hook=renderHook(()=>useLang());
  try{
    expect(save).not.toHaveBeenCalled();
    blocked=false;
    act(()=>window.dispatchEvent(new Event("pageshow")));
    expect(hook.result.current[0]).toBe("kk");
    expect(stored).toBe("kk");
    expect(save).toHaveBeenCalledTimes(1);
    expect(document.documentElement.getAttribute("dir")).toBe("ltr");
  }finally{hook.unmount();locales.mockRestore();}
});

it("persists a manual language choice after temporary storage write failure",async()=>{
  vi.resetModules();
  let blocked=true,stored="ru";
  const save=vi.fn((_key:string,value:string)=>{if(blocked)throw Error("unavailable");stored=value;});
  vi.stubGlobal("localStorage",{getItem:()=>stored,setItem:save});
  const {ensureLangResolved,setLang,useLang}=await import("./i18n");
  expect(ensureLangResolved()).toBe("ru");
  const hook=renderHook(()=>useLang());
  try{
    act(()=>setLang("kk"));
    expect(hook.result.current[0]).toBe("kk");
    expect(stored).toBe("ru");
    blocked=false;
    act(()=>window.dispatchEvent(new Event("pageshow")));
    expect(stored).toBe("kk");
    const calls=save.mock.calls.length;
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(save).toHaveBeenCalledTimes(calls);
  }finally{hook.unmount();}
});

it("does not overwrite a newer external language choice with a pending older write",async()=>{
  vi.resetModules();
  let blocked=true,stored="ru";
  const save=vi.fn((_key:string,value:string)=>{if(blocked)throw Error("unavailable");stored=value;});
  vi.stubGlobal("localStorage",{getItem:()=>stored,setItem:save});
  const {ensureLangResolved,setLang,useLang}=await import("./i18n");
  ensureLangResolved();
  const hook=renderHook(()=>useLang());
  try{
    act(()=>setLang("kk"));
    stored="ar";blocked=false;
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"vault.lang"})));
    act(()=>window.dispatchEvent(new Event("pageshow")));
    expect(hook.result.current[0]).toBe("ar");
    expect(stored).toBe("ar");
    expect(save).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dir).toBe("ltr");
  }finally{hook.unmount();}
});
