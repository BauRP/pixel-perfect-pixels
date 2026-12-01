import { describe, expect, it, vi } from "vitest";
import { reconcileNativeAlbums, reconcileNativeAlbumsInBatches } from "./native-media-reconcile";
import type { ScannedAlbum, ScannedItem } from "./device-scan";

const media = (id: string): ScannedItem => ({
  id, nativeUri: "content://media/external/file/" + id,
  path: "DCIM/" + id + ".jpg", name: id + ".jpg", kind:"image",
  size:5, mtime:1, nativeMime:"image/jpeg", file:null, url:"native:" + id,
});
const album = (...items: ScannedItem[]): ScannedAlbum => ({id:"DCIM",name:"DCIM",items});
describe("native gallery reconciliation", () => {
  it("retains the whole unchanged snapshot and only replaces changed albums", () => {
    const old = [album(media("1"),media("2"))];
    expect(reconcileNativeAlbums(old,[album(media("1"),media("2"))])).toBe(old);
    const next = reconcileNativeAlbums(old,[album(media("1"),media("3"))]);
    expect(next[0]).not.toBe(old[0]);
    expect(next[0].items[0]).toBe(old[0].items[0]);
    expect(next[0].items.map(i=>i.id)).toEqual(["1","3"]);
  });
  it("does not preserve stale metadata or unauthorized rows", () => {
    const old = [album(media("1"),media("2"))];
    const renamed = {...media("1"),name:"renamed.jpg",path:"DCIM/renamed.jpg"};
    const next = reconcileNativeAlbums(old,[album(renamed)]);
    expect(next[0].items).toEqual([renamed]);
    expect(next[0].items[0]).toBe(renamed);
    expect(reconcileNativeAlbums(old,[])).toEqual([]);
  });
  it("preserves the incoming order even if only ordering changes", () => {
    const old = [album(media("1"),media("2"))];
    const next = reconcileNativeAlbums(old,[album(media("2"),media("1"))]);
    expect(next[0].items).toEqual([old[0].items[1],old[0].items[0]]);
    expect(next[0].items[0]).toBe(old[0].items[1]);
  });
});

describe("bounded native rescan reconciliation",()=>{
  it("matches synchronous results and retains unchanged row references",async()=>{
    const old=[album(media("1"),media("2"),media("3"))];
    const incoming=[album(media("3"),{...media("1"),name:"changed.jpg"},media("4"))];
    const next=await reconcileNativeAlbumsInBatches(old,incoming,()=>{},2);
    expect(next).toEqual(reconcileNativeAlbums(old,incoming));
    expect(next[0].items[0]).toBe(old[0].items[2]);
    expect(next[0].items[1]).toBe(incoming[0].items[1]);
    expect(await reconcileNativeAlbumsInBatches(old,[album(media("1"),media("2"),media("3"))],()=>{},2)).toBe(old);
  });
  it("abandons a superseded reconciliation at the next cooperative yield",async()=>{
    vi.useFakeTimers();
    try {
      let valid=true;
      const old=[album(media("1"),media("2"),media("3"))];
      const pending=reconcileNativeAlbumsInBatches(old,[album(media("2"))],()=>{
        if(!valid) throw new Error("obsolete");
      },2);
      const rejected=expect(pending).rejects.toThrow("obsolete");
      valid=false;
      await vi.runAllTimersAsync();
      await rejected;
      expect(old[0].items).toHaveLength(3);
    }finally{vi.useRealTimers();}
  });
});
