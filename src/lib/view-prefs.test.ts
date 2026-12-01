import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
let writes = 0;
let blocked = false;
beforeEach(() => {
  vi.resetModules();
  store.clear();
  writes = 0;
  blocked = false;
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes++;
      if (blocked) throw new Error("quota exceeded");
      store.set(key, value);
    },
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("gallery/media view preference resilience", () => {
  it("preserves valid saved settings for both independent grid scopes", async () => {
    store.set("vault.viewprefs.v1", JSON.stringify({
      folders: { columns: 4, field: "size", dir: "asc" },
      media: { columns: 2, field: "name", dir: "desc" },
    }));
    const { getPrefs } = await import("./view-prefs");
    expect(getPrefs("folders")).toEqual({ columns: 4, field: "size", dir: "asc" });
    expect(getPrefs("media")).toEqual({ columns: 2, field: "name", dir: "desc" });
  });

  it("repairs invalid saved sort fields and column counts without erasing valid choices", async () => {
    store.set("vault.viewprefs.v1", JSON.stringify({
      folders: { columns: 100, field: "corrupted", dir: "asc" },
      media: { columns: 3, field: "name", dir: "sideways" },
    }));
    const { getPrefs } = await import("./view-prefs");
    expect(getPrefs("folders")).toEqual({ columns: 2, field: "created", dir: "asc" });
    expect(getPrefs("media")).toEqual({ columns: 3, field: "name", dir: "desc" });
  });

  it("ignores non-object and malformed storage without crashing gallery bootstrap", async () => {
    store.set("vault.viewprefs.v1", "[not-json");
    let { getPrefs } = await import("./view-prefs");
    expect(getPrefs("folders").columns).toBe(2);
    vi.resetModules();
    store.set("vault.viewprefs.v1", "null");
    ({ getPrefs } = await import("./view-prefs"));
    expect(getPrefs("media").columns).toBe(3);
  });

  it("normalizes invalid updates before persisting them, preserving the other scope", async () => {
    const { getPrefs, setPrefs } = await import("./view-prefs");
    setPrefs("folders", { columns: 4, field: "name", dir: "asc" });
    setPrefs("media", { columns: 123 as never, dir: "bad" as never });
    expect(getPrefs("folders")).toEqual({ columns: 4, field: "name", dir: "asc" });
    expect(getPrefs("media")).toEqual({ columns: 3, field: "created", dir: "desc" });
    const written = JSON.parse(store.get("vault.viewprefs.v1")!);
    expect(written).toEqual({ folders: getPrefs("folders"), media: getPrefs("media") });
  });
  it("keeps gallery sorting deterministic when MediaStore supplies invalid times or sizes", async () => {
    const { sortRows } = await import("./view-prefs");
    const items = [
      { name: "a", size: Number.NaN, mtime: Number.POSITIVE_INFINITY, createdAt: 7 },
      { name: "b", size: 10, mtime: 3 },
      { name: "c", size: 20, mtime: 5 },
    ];
    expect(sortRows(items, "size", "asc").map(x => x.name)).toEqual(["a", "b", "c"]);
    expect(sortRows(items, "modified", "asc").map(x => x.name)).toEqual(["b", "c", "a"]);
    expect(items.map(x => x.name)).toEqual(["a", "b", "c"]);
  });

  it("keeps saved layout settings unchanged when storage rejects a write", async () => {
    const { getPrefs, setPrefs } = await import("./view-prefs");
    setPrefs("folders", { columns: 4 });
    const before = getPrefs("folders");
    blocked = true;
    setPrefs("folders", { columns: 2 });
    expect(getPrefs("folders")).toEqual(before);
    blocked = false;
    setPrefs("folders", { columns: 2 });
    expect(getPrefs("folders").columns).toBe(2);
  });

  it("does not re-save or notify for a repeated identical grid preference", async () => {
    const { getPrefs, setPrefs } = await import("./view-prefs");
    setPrefs("media", { field: "name" });
    expect(writes).toBe(1);
    const reference = getPrefs("media");
    setPrefs("media", { field: "name" });
    expect(writes).toBe(1);
    expect(getPrefs("media")).toBe(reference);
  });

});

it("evaluates each large-album sort key once and retains original row identity and stable ties",async()=>{
  const {sortRows}=await import("./view-prefs");
  let reads=0;
  const rows=Array.from({length:1000},(_,i)=>({name:String(i),get size(){reads++;return 1000-i;}}));
  const sorted=sortRows(rows,"size","asc");
  expect(reads).toBe(rows.length);
  expect(sorted[0]).toBe(rows[999]);
  expect(rows[0].name).toBe("0");
  const a={name:"A"},b={name:"a"};
  expect(sortRows([b,a],"name","desc")).toEqual([b,a]);
});


it("keeps both last known layouts and refuses writes over a damaged preference document",async()=>{
  const {getPrefs,setPrefs}=await import("./view-prefs");
  setPrefs("folders",{columns:4,field:"size"});
  setPrefs("media",{columns:2,field:"name"});
  const folders=getPrefs("folders"),media=getPrefs("media"),priorWrites=writes;
  for(const bad of ["","{","null","[]","42"]){
    store.set("vault.viewprefs.v1",bad);
    setPrefs("folders",{columns:2});
    expect(getPrefs("folders")).toBe(folders);
    expect(getPrefs("media")).toBe(media);
    expect(writes).toBe(priorWrites);
    expect(store.get("vault.viewprefs.v1")).toBe(bad);
  }
  store.set("vault.viewprefs.v1",JSON.stringify({folders,media}));
  setPrefs("folders",{columns:3});
  expect(getPrefs("folders").columns).toBe(3);
  expect(getPrefs("media")).toBe(media);
});
