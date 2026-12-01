import {act,renderHook} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const key="vault.viewprefs.v1";
beforeEach(()=>{vi.resetModules();localStorage.clear();});
afterEach(()=>{localStorage.clear();});
describe("external view preference changes",()=>{
  it("restores defaults after a storage clear and keeps unchanged scope identity",async()=>{
    const {useViewPrefs,setPrefs,getPrefs}=await import("./view-prefs");
    const hook=renderHook(()=>useViewPrefs("folders"));
    try{
      const originalMedia=getPrefs("media");
      act(()=>setPrefs("folders",{columns:4}));
      expect(hook.result.current[0].columns).toBe(4);
      const originalFolders=hook.result.current[0];
      act(()=>window.dispatchEvent(new StorageEvent("storage",{key})));
      expect(hook.result.current[0]).toBe(originalFolders);
      expect(getPrefs("media")).toBe(originalMedia);
      act(()=>{
        localStorage.removeItem(key);
        window.dispatchEvent(new StorageEvent("storage",{key,newValue:null}));
      });
      expect(hook.result.current[0].columns).toBe(2);
      expect(getPrefs("media")).toBe(originalMedia);
    }finally{hook.unmount();}
  });
});

it("preserves saved view settings on a failed storage read and recovers on the next event",async()=>{
  const {useViewPrefs,setPrefs,getPrefs}=await import("./view-prefs");
  const hook=renderHook(()=>useViewPrefs("folders"));
  act(()=>setPrefs("folders",{columns:4}));
  const saved=hook.result.current[0];
  const originalGet=Storage.prototype.getItem;
  const spy=vi.spyOn(Storage.prototype,"getItem").mockImplementation(function(this:Storage,k:string){
    if(k===key) throw new Error("storage temporarily unavailable");
    return originalGet.call(this,k);
  });
  try{
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key})));
    expect(hook.result.current[0]).toBe(saved);
    act(()=>setPrefs("folders",{columns:3}));
    expect(getPrefs("folders")).toBe(saved);
    spy.mockRestore();
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key})));
    expect(getPrefs("folders").columns).toBe(4);
  }finally{spy.mockRestore();hook.unmount();}
});
