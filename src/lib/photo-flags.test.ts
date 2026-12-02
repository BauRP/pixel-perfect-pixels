import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => { vi.restoreAllMocks(); });

describe("photo flags: stable React snapshots and durable data", () => {
  it("returns identical snapshot objects between unrelated renders", async () => {
    const { usePhotoFlags } = await import("./photo-flags");
    const { result, rerender, unmount } = renderHook(() => usePhotoFlags());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    rerender();
    expect(result.current).toBe(first);
    unmount();
  });

  it("updates protection and name without replacing the unrelated snapshot field", async () => {
    const { usePhotoFlags, photoFlags } = await import("./photo-flags");
    const { result, unmount } = renderHook(() => usePhotoFlags());
    const original = result.current;
    act(() => photoFlags.setProtected("photo-1", true));
    expect(result.current.prot["photo-1"]).toBe(true);
    expect(result.current.names).toBe(original.names);
    const names = result.current.names;
    act(() => photoFlags.setName("photo-1", "Holiday.jpg"));
    expect(result.current.names["photo-1"]).toBe("Holiday.jpg");
    expect(result.current.names).not.toBe(names);
    expect(result.current.prot["photo-1"]).toBe(true);
    expect(photoFlags.getName("photo-1")).toBe("Holiday.jpg");
    unmount();
  });

  it("preserves protection and rename after Android rescans a changed photo", async () => {
    const { photoFlags } = await import("./photo-flags");
    const before = "content://media/external/file/77:200:5000";
    const after = "content://media/external/file/77:225:6000";
    photoFlags.setProtected(before, true);
    photoFlags.setName(before, "Holiday.jpg");
    expect(photoFlags.isProtected(after)).toBe(true);
    expect(photoFlags.getName(after)).toBe("Holiday.jpg");
    expect(JSON.parse(localStorage.getItem("vault.photo.protected.v1") || "{}"))
      .toHaveProperty("native:content://media/external/file/77", true);
    vi.resetModules();
    const restored = (await import("./photo-flags")).photoFlags;
    expect(restored.isProtected(after)).toBe(true);
    expect(restored.getName(after)).toBe("Holiday.jpg");
  });

  it("recognizes legacy protection and permits removing it permanently", async () => {
    const before = "content://media/external/file/88:10:100";
    const after = "content://media/external/file/88:11:200";
    localStorage.setItem("vault.photo.protected.v1", JSON.stringify({ [before]: true }));
    localStorage.setItem("vault.photo.names.v1", JSON.stringify({ [before]: "Old.jpg" }));
    const { photoFlags } = await import("./photo-flags");
    expect(photoFlags.isProtected(after)).toBe(true);
    expect(photoFlags.getName(after)).toBe("Old.jpg");
    photoFlags.setProtected(after, false);
    photoFlags.setName(after, "New.jpg");
    expect(photoFlags.isProtected(before)).toBe(false);
    expect(photoFlags.getName(before)).toBe("New.jpg");
    vi.resetModules();
    const reloaded = (await import("./photo-flags")).photoFlags;
    expect(reloaded.isProtected(after)).toBe(false);
    expect(reloaded.getName(before)).toBe("New.jpg");
  });

  it("sets or removes protection for selected photos in a single durable write", async () => {
    const { photoFlags } = await import("./photo-flags");
    const photos = [
      "content://media/external/file/4:100:3",
      "content://media/external/file/5:200:4",
      "content://media/external/file/5:201:5",
    ];
    const saved = localStorage.setItem.bind(localStorage);
    const writes = vi.spyOn(Storage.prototype, "setItem");
    photoFlags.setProtectedMany(photos, true);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(photoFlags.isProtected("content://media/external/file/4:105:8")).toBe(true);
    expect(photoFlags.isProtected("content://media/external/file/5:210:9")).toBe(true);
    photoFlags.setProtectedMany([photos[0]], false);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(photoFlags.isProtected(photos[0])).toBe(false);
    expect(photoFlags.isProtected(photos[1])).toBe(true);
    writes.mockRestore();
    saved("unrelated", "1");
  });

  it("keeps a mixed protected selection unchanged if localStorage rejects the batch", async () => {
    const { photoFlags } = await import("./photo-flags");
    photoFlags.setProtected("existing", true);
    const before = localStorage.getItem("vault.photo.protected.v1");
    const saved = photoFlags.isProtected("existing");
    const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => photoFlags.setProtectedMany(["existing", "new"], false)).toThrow("quota");
    expect(localStorage.getItem("vault.photo.protected.v1")).toBe(before);
    expect(photoFlags.isProtected("existing")).toBe(saved);
    expect(photoFlags.isProtected("new")).toBe(false);
    writes.mockRestore();
  });

  it("does not claim a write succeeded when localStorage fails", async () => {
    const { photoFlags, getPhotoFlagsSnapshot } = await import("./photo-flags");
    const original = getPhotoFlagsSnapshot();
    const previous = localStorage.setItem.bind(localStorage);
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => photoFlags.setProtected("photo", true)).toThrow("quota");
    expect(getPhotoFlagsSnapshot()).toBe(original);
    expect(photoFlags.isProtected("photo")).toBe(false);
    spy.mockRestore();
    previous("unrelated", "true");
  });

  it("refreshes flags on an external storage event without stale React data", async () => {
    const { usePhotoFlags } = await import("./photo-flags");
    const { result, unmount } = renderHook(() => usePhotoFlags());
    act(() => {
      localStorage.setItem("vault.photo.protected.v1", '{"external":true}');
      window.dispatchEvent(new StorageEvent("storage", {
        key: "vault.photo.protected.v1", newValue: '{"external":true}',
      }));
    });
    expect(result.current.prot.external).toBe(true);
    unmount();
  });

  it("fails closed on corrupt protection without mistaking inherited properties for flags", async () => {
    localStorage.setItem("vault.photo.names.v1", "null");
    localStorage.setItem("vault.photo.protected.v1", '["bad"]');
    const { photoFlags } = await import("./photo-flags");
    expect(photoFlags.getName("anything")).toBeNull();
    expect(photoFlags.refreshProtection()).toBe(false);
    expect(photoFlags.isProtected("0")).toBe(true);
    expect(()=>photoFlags.setProtected("0",false)).toThrow("storage unavailable");
    expect(localStorage.getItem("vault.photo.protected.v1")).toBe('["bad"]');
    localStorage.setItem("vault.photo.protected.v1","{}");
    expect(photoFlags.refreshProtection()).toBe(true);
    expect(photoFlags.isProtected("toString")).toBe(false);
    expect(photoFlags.isProtected("0")).toBe(false);
  });
});

it("persists unusual browser file IDs without treating them as object prototypes",async()=>{
  const {photoFlags}=await import("./photo-flags");
  photoFlags.setProtectedMany(["__proto__","constructor"],true);
  photoFlags.setName("__proto__","Saved.jpg");
  expect(photoFlags.isProtected("__proto__")).toBe(true);
  expect(photoFlags.getName("__proto__")).toBe("Saved.jpg");
  vi.resetModules();
  const restored=(await import("./photo-flags")).photoFlags;
  expect(restored.isProtected("__proto__")).toBe(true);
  expect(restored.isProtected("constructor")).toBe(true);
  expect(restored.getName("__proto__")).toBe("Saved.jpg");
  restored.setProtected("__proto__",false);
  expect(restored.isProtected("__proto__")).toBe(false);
  expect(restored.isProtected("constructor")).toBe(true);
});

it("blocks destructive actions and preserves flags when protection storage is temporarily unreadable", async () => {
  const {photoFlags,usePhotoFlags}=await import("./photo-flags");
  photoFlags.setProtected("saved",true);
  photoFlags.setName("saved","Saved.jpg");
  const hook=renderHook(()=>usePhotoFlags());
  const original=hook.result.current;
  const originalGet=Storage.prototype.getItem;
  const spy=vi.spyOn(Storage.prototype,"getItem").mockImplementation(function(this:Storage,key:string){
    if(key==="vault.photo.protected.v1") throw new Error("storage unavailable");
    return originalGet.call(this,key);
  });
  try {
    act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"vault.photo.protected.v1"})));
    expect(hook.result.current).toBe(original);
    expect(photoFlags.isProtected("saved")).toBe(true);
    expect(photoFlags.isProtected("unknown")).toBe(true);
    expect(()=>photoFlags.setProtected("saved",false)).toThrow("storage unavailable");
    expect(()=>photoFlags.setProtectedMany(["saved"],false)).toThrow("storage unavailable");
    expect(photoFlags.getName("saved")).toBe("Saved.jpg");
    spy.mockRestore();
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(photoFlags.isProtected("saved")).toBe(true);
    expect(photoFlags.isProtected("unknown")).toBe(false);
    expect(hook.result.current.names).toBe(original.names);
  } finally {spy.mockRestore();hook.unmount();}
});

it("refuses to overwrite name overrides after a transient read failure", async()=>{
  localStorage.setItem("vault.photo.names.v1",'{"saved":"Saved.jpg"}');
  const originalGet=Storage.prototype.getItem;
  const spy=vi.spyOn(Storage.prototype,"getItem").mockImplementation(function(this:Storage,key:string){
    if(key==="vault.photo.names.v1") throw new Error("storage unavailable");
    return originalGet.call(this,key);
  });
  const {photoFlags}=await import("./photo-flags");
  try {
    expect(()=>photoFlags.setName("new","New.jpg")).toThrow("storage unavailable");
    spy.mockRestore();
    photoFlags.setName("new","New.jpg");
    expect(photoFlags.getName("saved")).toBe("Saved.jpg");
    expect(photoFlags.getName("new")).toBe("New.jpg");
  } finally {spy.mockRestore();}
});

it("revalidates protection without a mounted gallery and preserves unchanged snapshots",async()=>{
  const {photoFlags,getPhotoFlagsSnapshot}=await import("./photo-flags");
  const original=getPhotoFlagsSnapshot();
  expect(photoFlags.refreshProtection()).toBe(true);
  expect(getPhotoFlagsSnapshot()).toBe(original);
  localStorage.setItem("vault.photo.protected.v1",'{"newlyProtected":true}');
  expect(photoFlags.refreshProtection()).toBe(true);
  expect(photoFlags.isProtected("newlyProtected")).toBe(true);
  const spy=vi.spyOn(Storage.prototype,"getItem").mockImplementation(()=>{throw new Error("unavailable");});
  try{
    expect(photoFlags.refreshProtection()).toBe(false);
    expect(photoFlags.isProtected("anything")).toBe(true);
  }finally{spy.mockRestore();}
  expect(photoFlags.refreshProtection()).toBe(true);
  expect(photoFlags.isProtected("anything")).toBe(false);
  expect(photoFlags.isProtected("newlyProtected")).toBe(true);
});

it("merges flag and rename changes with the latest durable maps without mounted listeners",async()=>{
  const {photoFlags}=await import("./photo-flags");
  photoFlags.setProtected("first",true);
  photoFlags.setName("first","First.jpg");
  localStorage.setItem("vault.photo.protected.v1",'{"first":true,"second":true}');
  localStorage.setItem("vault.photo.names.v1",'{"first":"First.jpg","second":"Second.jpg"}');
  photoFlags.setProtected("third",true);
  photoFlags.setName("third","Third.jpg");
  expect(photoFlags.isProtected("second")).toBe(true);
  expect(photoFlags.getName("second")).toBe("Second.jpg");
  photoFlags.setProtectedMany(["first"],false);
  expect(photoFlags.isProtected("second")).toBe(true);
  expect(photoFlags.isProtected("third")).toBe(true);
});

it("preserves malformed protection data and last known flags until storage recovers",async()=>{
  const {photoFlags,getPhotoFlagsSnapshot}=await import("./photo-flags");
  photoFlags.setProtected("saved",true);
  const before=getPhotoFlagsSnapshot();
  for(const bad of ["","{","null","[]"]){
    localStorage.setItem("vault.photo.protected.v1",bad);
    expect(photoFlags.refreshProtection()).toBe(false);
    expect(getPhotoFlagsSnapshot()).toBe(before);
    expect(photoFlags.isProtected("unseen")).toBe(true);
    expect(()=>photoFlags.setProtectedMany(["saved"],false)).toThrow("storage unavailable");
    expect(localStorage.getItem("vault.photo.protected.v1")).toBe(bad);
  }
  localStorage.setItem("vault.photo.protected.v1",'{"saved":true}');
  expect(photoFlags.refreshProtection()).toBe(true);
  expect(photoFlags.isProtected("unseen")).toBe(false);
});

it("retains legacy typed protection and rename across scan alias changes without touching another volume",async()=>{
  const typed="native:content://media/external_primary/images/media/17";
  const current="content://media/external_primary/file/17:200:500";
  const card="content://media/external_ABCD-1234/file/17:200:500";
  localStorage.setItem("vault.photo.protected.v1",JSON.stringify({[typed]:true,[card]:true}));
  localStorage.setItem("vault.photo.names.v1",JSON.stringify({[typed]:"Original.jpg"}));
  const {photoFlags}=await import("./photo-flags");
  expect(photoFlags.isProtected(current)).toBe(true);
  expect(photoFlags.getName(current)).toBe("Original.jpg");
  photoFlags.setName(current,"Updated.jpg");
  photoFlags.setProtectedMany([current],false);
  vi.resetModules();
  const restored=(await import("./photo-flags")).photoFlags;
  expect(restored.isProtected(current)).toBe(false);
  expect(restored.isProtected(typed)).toBe(false);
  expect(restored.isProtected(card)).toBe(true);
  expect(restored.getName(typed)).toBe("Updated.jpg");
  expect(restored.getName(card)).toBeNull();
});

it("fails closed on an individually corrupt protection flag and preserves the stored map",async()=>{
  const {photoFlags}=await import("./photo-flags");
  photoFlags.setProtected("saved",true);
  const bad=JSON.stringify({saved:true,damaged:"true"});
  localStorage.setItem("vault.photo.protected.v1",bad);
  expect(photoFlags.refreshProtection()).toBe(false);
  expect(photoFlags.isProtected("damaged")).toBe(true);
  expect(photoFlags.isProtected("unseen")).toBe(true);
  expect(()=>photoFlags.setProtected("saved",false)).toThrow("storage unavailable");
  expect(localStorage.getItem("vault.photo.protected.v1")).toBe(bad);
  localStorage.setItem("vault.photo.protected.v1",JSON.stringify({saved:true,legacy:false}));
  expect(photoFlags.refreshProtection()).toBe(true);
  expect(photoFlags.isProtected("saved")).toBe(true);
  expect(photoFlags.isProtected("legacy")).toBe(false);
});


it("preserves cached names and damaged durable name records until storage recovers",async()=>{
  const {photoFlags,getPhotoFlagsSnapshot}=await import("./photo-flags");
  photoFlags.setName("saved","Saved.jpg");
  const before=getPhotoFlagsSnapshot();
  for(const bad of ["","{","null","[]",JSON.stringify({saved:"Saved.jpg",damaged:7})]){
    localStorage.setItem("vault.photo.names.v1",bad);
    expect(()=>photoFlags.setName("new","New.jpg")).toThrow("storage unavailable");
    expect(getPhotoFlagsSnapshot()).toBe(before);
    expect(photoFlags.getName("saved")).toBe("Saved.jpg");
    expect(localStorage.getItem("vault.photo.names.v1")).toBe(bad);
  }
  localStorage.setItem("vault.photo.names.v1",JSON.stringify({saved:"Saved.jpg",other:"Other.jpg"}));
  photoFlags.setName("new","New.jpg");
  expect(photoFlags.getName("other")).toBe("Other.jpg");
  expect(photoFlags.getName("new")).toBe("New.jpg");
});

it("refreshes missed photo name and protection updates on focus while preserving unchanged snapshots",async()=>{
  const {photoFlags,usePhotoFlags}=await import("./photo-flags");
  photoFlags.setName("photo","Old.jpg");
  const hook=renderHook(()=>usePhotoFlags());
  try{
    const initial=hook.result.current;
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(hook.result.current).toBe(initial);
    localStorage.setItem("vault.photo.names.v1",JSON.stringify({photo:"New.jpg"}));
    localStorage.setItem("vault.photo.protected.v1",JSON.stringify({photo:true}));
    act(()=>window.dispatchEvent(new Event("focus")));
    expect(photoFlags.getName("photo")).toBe("New.jpg");
    expect(hook.result.current.prot.photo).toBe(true);
    expect(photoFlags.isProtected("photo")).toBe(true);
  }finally{hook.unmount();}
});
it("loads missed changes on returning to a gallery after all subscribers unmounted",async()=>{
  const {photoFlags,usePhotoFlags}=await import("./photo-flags");
  photoFlags.setName("photo","Old.jpg");
  const first=renderHook(()=>usePhotoFlags());
  first.unmount();
  localStorage.setItem("vault.photo.names.v1",JSON.stringify({photo:"New.jpg"}));
  const next=renderHook(()=>usePhotoFlags());
  try{expect(next.result.current.names.photo).toBe("New.jpg");}
  finally{next.unmount();}
});


it("recovers missed photo flags on visible resume and pageshow even without window focus",async()=>{
  const {photoFlags,usePhotoFlags}=await import("./photo-flags");
  const hook=renderHook(()=>usePhotoFlags());
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  try{
    localStorage.setItem("vault.photo.names.v1",JSON.stringify({photo:"New.jpg"}));
    localStorage.setItem("vault.photo.protected.v1",JSON.stringify({photo:true}));
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current.names.photo).toBeUndefined();
    visibility.mockReturnValue("visible");
    act(()=>document.dispatchEvent(new Event("visibilitychange")));
    expect(hook.result.current.names.photo).toBe("New.jpg");
    expect(photoFlags.isProtected("photo")).toBe(true);
    localStorage.setItem("vault.photo.names.v1",JSON.stringify({photo:"Restored.jpg"}));
    act(()=>window.dispatchEvent(new Event("pageshow")));
    expect(hook.result.current.names.photo).toBe("Restored.jpg");
  }finally{visibility.mockRestore();hook.unmount();}
});
