import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ check: vi.fn(), request: vi.fn(), items: vi.fn(), read: vi.fn(), convert: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, convertFileSrc: mock.convert },
  registerPlugin: () => ({
    checkMediaPermission: mock.check, requestMediaPermission: mock.request, getMediaItems: mock.items,
  }),
}));
vi.mock("@capacitor/filesystem", () => ({Directory: {}, Filesystem: {readFile:mock.read}}));
const row = {uri:"content://media/external/file/1", name:"photo.jpg", mime:"image/jpeg", relativePath:"DCIM", size:3, mtime:1};
beforeEach(() => { vi.resetModules(); vi.resetAllMocks(); mock.items.mockResolvedValue({items:[row]}); mock.convert.mockImplementation((s:string)=>s); });
// Some deletion/reselect scenarios queue a 600ms follow-up. Retire that
// module's timer before resetModules replaces its store but reuses mocks.
afterEach(async () => {
  const { deviceScan } = await import("./device-scan");
  deviceScan.cancelDeferredRescan();
});
describe("native permission changes", () => {
  it("can retry a failed first permission request rather than disabling it forever", async () => {
    mock.check.mockResolvedValue({state:"prompt"});
    mock.request.mockRejectedValueOnce(new Error("bridge unavailable")).mockResolvedValueOnce({state:"granted"});
    const { deviceScan } = await import("./device-scan");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    await deviceScan.scan();
    expect(mock.request).toHaveBeenCalledTimes(2);
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  });
  it("drops previously granted albums on confirmed narrower access even if the new scan fails", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const { deviceScan } = await import("./device-scan");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
    mock.check.mockResolvedValue({state:"partial"});
    mock.items.mockRejectedValueOnce(new Error("query unavailable"));
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  });
  it("finishes reselect with the new authorized index, not an older query", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    let finish!: (value: {items: typeof row[]}) => void;
    mock.items.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
    const {deviceScan} = await import("./device-scan");
    const oldScan = deviceScan.scan();
    await vi.waitFor(() => expect(mock.items).toHaveBeenCalledTimes(1));
    mock.request.mockResolvedValue({state:"partial"});
    mock.check.mockResolvedValue({state:"partial"});
    const selected = {...row,uri:"content://media/external/file/2",name:"selected.jpg"};
    mock.items.mockResolvedValue({items:[selected]});
    const change = deviceScan.changeMediaAccess();
    await vi.waitFor(() => expect(mock.request).toHaveBeenCalledTimes(1));
    finish({items:[row]});
    await oldScan;
    await change;
    expect(deviceScan.getAlbum("DCIM")?.items.map(item => item.name)).toEqual(["selected.jpg"]);
  });
  it("rejects malformed permission replies without treating them as deletion", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const { deviceScan } = await import("./device-scan");
    await deviceScan.scan();
    mock.check.mockResolvedValue({state:"garbage"});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
    expect(mock.items).toHaveBeenCalledTimes(1);
  });
});

describe("confirmed deletion versus a running native scan", () => {
  it.each(["paths", "ids"] as const)("cannot republish a deleted row after removal by %s", async (method) => {
    mock.check.mockResolvedValue({state:"granted"});
    const retained = {...row,uri:"content://media/external/file/2",name:"kept.jpg"};
    mock.items.mockResolvedValue({items:[row,retained]});
    const {deviceScan} = await import("./device-scan");
    await deviceScan.scan();
    const original = deviceScan.getAlbum("DCIM")!.items.find(i => i.nativeUri === row.uri)!;
    let finish!: (value: {items: typeof row[]}) => void;
    mock.items.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
    const old = deviceScan.scan();
    await vi.waitFor(() => expect(mock.items).toHaveBeenCalledTimes(2));
    if (method === "paths") deviceScan.removeByPaths([row.uri]);
    else deviceScan.removeItems("DCIM",new Set([original.id]));
    finish({items:[row,retained]});
    await old;
    expect(deviceScan.getAlbum("DCIM")?.items.map(i => i.name)).toEqual(["kept.jpg"]);
    mock.items.mockResolvedValue({items:[retained]});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items.map(i => i.name)).toEqual(["kept.jpg"]);
  });
});

describe("native scan snapshot and explicit recovery", () => {
  it("preserves unchanged album objects and recovers after a provider failure", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan,getLastScanResult} = await import("./device-scan");
    await deviceScan.scan();
    const original = deviceScan.getAlbum("DCIM");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBe(original);
    mock.items.mockRejectedValueOnce(new Error("temporary provider failure"));
    await deviceScan.scan();
    expect(getLastScanResult()?.status).toBe("unavailable");
    expect(deviceScan.getAlbum("DCIM")).toBe(original);
    mock.items.mockResolvedValue({items:[]});
    await deviceScan.scan();
    expect(getLastScanResult()?.status).toBe("empty");
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  });
});

describe("restricted gallery access after external permission changes", () => {
  it("blocks old full-grant bytes and destructive admission until a successful foreground scan", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan,materializeFile} = await import("./device-scan");
    const visibility = vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
    try {
      await deviceScan.scan();
      const item = deviceScan.getAlbum("DCIM")!.items[0];
      mock.read.mockResolvedValue({data:"AQID"});
      await materializeFile(item);
      visibility.mockReturnValue("hidden");
      deviceScan.onVisibilityChanged();
      expect(item.file).toBeNull();
      expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
      expect([...deviceScan.authorizedNativeRows()]).toEqual([]);
      await expect(materializeFile(item,{fresh:true})).rejects.toThrow("Media access changed");
      visibility.mockReturnValue("visible");
      mock.items.mockRejectedValueOnce(new Error("provider unavailable"));
      await deviceScan.scan();
      expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
      await expect(materializeFile(item)).rejects.toThrow("Media access changed");
      mock.check.mockResolvedValue({state:"partial"});
      mock.items.mockResolvedValue({items:[{...row,uri:"content://media/external/file/2",name:"new.jpg"}]});
      await deviceScan.scan();
      expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.name)).toEqual(["new.jpg"]);
      await expect(materializeFile(item)).rejects.toThrow("Media no longer available");
      expect(mock.read).toHaveBeenCalledTimes(1);
    } finally {visibility.mockRestore();}
  });


  it("retires cached selected media and an old query before foreground rescan", async () => {
    mock.check.mockResolvedValue({state:"partial"});
    const {deviceScan,materializeFile} = await import("./device-scan");
    const visibility = vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
    try {
      await deviceScan.scan();
      const item = deviceScan.getAlbum("DCIM")!.items[0];
      mock.read.mockResolvedValueOnce({data:"AQID"});
      await materializeFile(item);
      let finish!: (value:{items:typeof row[]})=>void;
      mock.items.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
      const old = deviceScan.scan();
      await vi.waitFor(()=>expect(mock.items).toHaveBeenCalledTimes(2));
      visibility.mockReturnValue("hidden");
      deviceScan.onVisibilityChanged();
      expect(item.file).toBeNull();
      expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
      await expect(materializeFile(item)).rejects.toThrow("Media no longer available");
      finish({items:[row]});
      await old;
      expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
      visibility.mockReturnValue("visible");
      mock.items.mockResolvedValue({items:[{...row,uri:"content://media/external/file/2",name:"new.jpg"}]});
      await deviceScan.scan();
      expect(deviceScan.getAlbum("DCIM")?.items.map(i=>i.name)).toEqual(["new.jpg"]);
    } finally {visibility.mockRestore();}
  });

  it("does not retain an old selected-photo set after a partial refresh fails", async () => {
    mock.check.mockResolvedValue({state:"partial"});
    const {deviceScan,getLastScanResult} = await import("./device-scan");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
    mock.items.mockRejectedValueOnce(new Error("provider unavailable"));
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(getLastScanResult()?.status).toBe("unavailable");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  });
  it("clears a previous grant when Android returns to a permission prompt", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan} = await import("./device-scan");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
    mock.check.mockResolvedValue({state:"prompt"});
    mock.request.mockResolvedValue({state:"prompt"});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(mock.items).toHaveBeenCalledTimes(1);
  });
});

describe("native scan permission receipt and cached file invalidation", () => {
  it("does not publish a full-access result after a narrower native grant", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan,getLastScanResult} = await import("./device-scan");
    await deviceScan.scan();
    mock.items.mockResolvedValueOnce({items:[row],permissionState:"partial",permissionChanged:true});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(getLastScanResult()?.status).toBe("unavailable");
    mock.check.mockResolvedValue({state:"partial"});
    mock.items.mockResolvedValue({items:[row],permissionState:"partial",permissionChanged:false});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  });
  it.each([{permissionChanged:true},{permissionChanged:"true",permissionState:"granted"},
    {permissionState:"invalid"}])("discards stale media on an invalid permission receipt %j", async (receipt) => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan,getLastScanResult,materializeFile} = await import("./device-scan");
    await deviceScan.scan();
    const item = deviceScan.getAlbum("DCIM")!.items[0];
    mock.read.mockResolvedValueOnce({data:"AQID"});
    await materializeFile(item);
    mock.items.mockResolvedValueOnce({items:[row],...receipt});
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(item.file).toBeNull();
    expect(getLastScanResult()?.status).toBe("unavailable");
    await expect(materializeFile(item)).rejects.toThrow("Media no longer available");
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  });
  it("rejects a fresh Safe read of the original row after access is revoked", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan,materializeFile} = await import("./device-scan");
    await deviceScan.scan();
    const item = deviceScan.getAlbum("DCIM")!.items[0];
    let finish!: (value:{data:string})=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const failure = expect(materializeFile(item,{fresh:true})).rejects.toThrow("Media no longer available");
    mock.check.mockResolvedValue({state:"denied"});
    await deviceScan.scan();
    finish({data:"AQID"});
    await failure;
    expect(item.file).toBeNull();
    await expect(materializeFile(item,{fresh:true})).rejects.toThrow("Media no longer available");
    expect(mock.read).toHaveBeenCalledTimes(1);
  });
  it("releases materialized media and rejects late reads on access loss", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const second = {...row,uri:"content://media/external/file/2",name:"other.jpg"};
    mock.items.mockResolvedValue({items:[row,second]});
    const {deviceScan,materializeFile} = await import("./device-scan");
    await deviceScan.scan();
    const items = deviceScan.getAlbum("DCIM")!.items;
    mock.read.mockResolvedValueOnce({data:"AQID"});
    await materializeFile(items[0]);
    let finish!: (value:{data:string})=>void;
    mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const pending = materializeFile(items[1]);
    const failure = expect(pending).rejects.toThrow("Media no longer available");
    mock.check.mockResolvedValue({state:"denied"});
    await deviceScan.scan();
    expect(items[0].file).toBeNull();
    finish({data:"AQID"});
    await failure;
    expect(items[1].file).toBeNull();
    await expect(materializeFile(items[0])).rejects.toThrow("Media no longer available");
  });
});

it("clears the previous selected set during a reselect even if the bridge fails", async () => {
  mock.check.mockResolvedValue({state:"partial"});
  const {deviceScan} = await import("./device-scan");
  await deviceScan.scan();
  expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  let fail!: (reason: Error)=>void;
  mock.request.mockImplementationOnce(()=>new Promise((_resolve,reject)=>{fail=reject;}));
  const changing = deviceScan.changeMediaAccess();
  expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  await vi.waitFor(()=>expect(mock.request).toHaveBeenCalledTimes(1));
  mock.items.mockRejectedValueOnce(new Error("query unavailable"));
  fail(new Error("permission callback lost"));
  await changing;
  expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  await deviceScan.scan();
  expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
});

describe("live authorization for sharing and deletion", () => {
  it("retains visible full-access albums during a failed scan without authorizing actions", async () => {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan} = await import("./device-scan");
    await deviceScan.scan();
    const original = deviceScan.getAlbum("DCIM")!.items[0];
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items[0]).toBe(original);
    expect([...deviceScan.authorizedNativeRows()]).toEqual([original]);
    let finish!: (value:{items: typeof row[]})=>void;
    mock.items.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const scan = deviceScan.scan();
    await vi.waitFor(()=>expect(mock.items).toHaveBeenCalledTimes(2));
    expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
    expect([...deviceScan.authorizedNativeRows()]).toEqual([]);
    finish({items:[row]});
    await scan;
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items[0]).toBe(original);
    mock.items.mockRejectedValueOnce(new Error("query unavailable"));
    await deviceScan.scan();
    expect(deviceScan.getAlbum("DCIM")?.items[0]).toBe(original);
    expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
    expect([...deviceScan.authorizedNativeRows()]).toEqual([]);
    await deviceScan.scan();
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items[0]).toBe(original);
  });
});

it("keeps unaffected album and media references after confirmed removal",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const other={...row,uri:"content://media/external/file/2",relativePath:"Pictures"};
  const remaining={...row,uri:"content://media/external/file/3",name:"remaining.jpg"};
  mock.items.mockResolvedValue({items:[row,other,remaining]});
  const {deviceScan}=await import("./device-scan");
  await deviceScan.scan();
  const pictures=deviceScan.getAlbum("Pictures");
  const dcim=deviceScan.getAlbum("DCIM")!;
  const kept=dcim.items.find(i=>i.nativeUri===remaining.uri);
  deviceScan.removeByPaths(["content://media/external/file/999"]);
  expect(deviceScan.getAlbum("DCIM")).toBe(dcim);
  deviceScan.removeByPaths([row.uri]);
  expect(deviceScan.getAlbum("Pictures")).toBe(pictures);
  expect(deviceScan.getAlbum("DCIM")?.items[0]).toBe(kept);
  const reduced=deviceScan.getAlbum("DCIM");
  deviceScan.removeItems("DCIM",new Set([pictures!.items[0].id]));
  expect(deviceScan.getAlbum("DCIM")).toBe(reduced);
  expect(deviceScan.getAlbum("Pictures")).toBe(pictures);
});

it("keeps a previous full-access album when a malformed empty receipt is returned",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  await deviceScan.scan();
  const old=deviceScan.getAlbum("DCIM");
  mock.items.mockResolvedValueOnce({items:[],skippedRows:"unknown"});
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("unavailable");
  expect(deviceScan.getAlbum("DCIM")).toBe(old);
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  mock.items.mockResolvedValueOnce({items:[],skippedRows:0});
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("empty");
  expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
});

it("continues scanning valid photos when a provider returns an unpaired surrogate in an album name",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  mock.items.mockResolvedValue({items:[row,{...row,uri:"content://media/external/file/2",relativePath:"DCIM/\uD800"}]});
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("success");
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri)).toEqual([row.uri]);
});

it("isolates failed media URL conversion and preserves a healthy duplicate",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const other={...row,uri:"content://media/external/file/2",name:"other.jpg"};
  mock.items.mockResolvedValue({items:[row,row,other]});
  mock.convert.mockImplementationOnce(()=>{throw new Error("bad provider URI");});
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("success");
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri).sort()).toEqual([row.uri,other.uri].sort());
  mock.items.mockResolvedValue({items:[row]});
  mock.convert.mockReturnValueOnce("");
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("unavailable");
  expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(2);
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
});

it("publishes a single gallery row for typed and untyped aliases without changing the retained URI",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const alias={...row,uri:"content://media/external/images/media/1"};
  const other={...row,uri:"content://media/external_primary/images/media/1",name:"other.jpg"};
  mock.items.mockResolvedValue({items:[row,alias,other]});
  const {deviceScan}=await import("./device-scan");
  await deviceScan.scan();
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri).sort()).toEqual([row.uri,other.uri].sort());
  expect(mock.convert.mock.calls.map(([uri])=>uri)).toEqual([row.uri,other.uri]);
});

it("rejects conflicting generic-MIME typed rows without hiding their valid aliases",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const bad={...row,uri:"content://media/external/video/media/1",mime:"application/octet-stream"};
  mock.items.mockResolvedValue({items:[bad,row]});
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  await deviceScan.scan();
  const old=deviceScan.getAlbum("DCIM");
  expect(getLastScanResult()?.status).toBe("success");
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri)).toEqual([row.uri]);
  mock.items.mockResolvedValue({items:[bad]});
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("unavailable");
  expect(deviceScan.getAlbum("DCIM")).toBe(old);
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
});

it("invalidates cached full-access media when an explicit permission change loses its receipt",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const {deviceScan,materializeFile}=await import("./device-scan");
  await deviceScan.scan();
  const original=deviceScan.getAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValueOnce({data:"AQID"});
  await materializeFile(original);
  mock.request.mockRejectedValueOnce(new Error("permission callback lost"));
  mock.check.mockRejectedValueOnce(new Error("permission bridge unavailable"));
  await deviceScan.changeMediaAccess();
  expect(original.file).toBeNull();
  expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  await expect(materializeFile(original)).rejects.toThrow("Media no longer available");
  await deviceScan.scan();
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
});

it("never authorizes contradictory photo and video aliases for the same native row",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const photo={...row,uri:"content://media/external_primary/images/media/7"};
  const video={...row,uri:"content://media/external_primary/video/media/7",name:"clip.mp4",mime:"video/mp4"};
  const card={...row,uri:"content://media/external_ABCD-1234/images/media/7",name:"card.jpg"};
  mock.items.mockResolvedValue({items:[photo,video,card]});
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  await deviceScan.scan();
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri)).toEqual([card.uri]);
  mock.items.mockResolvedValue({items:[video,photo]});
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("unavailable");
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  mock.items.mockResolvedValue({items:[photo,card]});
  await deviceScan.scan();
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri)).toEqual([photo.uri,card.uri]);
});

it("rejects conflicting known revisions even when the first native alias has unknown metadata",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const generic={...row,uri:"content://media/external_primary/file/7",size:0,mtime:0};
  const known={...row,uri:"content://media/external_primary/images/media/7",size:3,mtime:4};
  const conflict={...known,size:5};
  const healthy={...row,uri:"content://media/external_primary/images/media/8",name:"healthy.jpg"};
  mock.items.mockResolvedValue({items:[generic,known,conflict,healthy]});
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  await deviceScan.scan();
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri)).toEqual([healthy.uri]);
  mock.items.mockResolvedValue({items:[generic,known,{...known,mtime:5}]});
  await deviceScan.scan();
  expect(getLastScanResult()?.status).toBe("unavailable");
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  mock.items.mockResolvedValue({items:[generic,known,healthy]});
  await deviceScan.scan();
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.nativeUri).sort()).toEqual([generic.uri,healthy.uri].sort());
});


it("publishes agreed known alias metadata without replacing the retained URI and rejects stale fresh bytes",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const generic={...row,uri:"content://media/external_primary/file/7",size:0,mtime:0};
  const known={...row,uri:"content://media/external_primary/images/media/7",size:3,mtime:12};
  mock.items.mockResolvedValue({items:[generic,known]});
  const {deviceScan,materializeFile}=await import("./device-scan");
  await deviceScan.scan();
  const item=deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  expect(item.nativeUri).toBe(generic.uri);
  expect(item.id).toBe(generic.uri+":3:12");
  expect(item.size).toBe(3);
  expect(item.mtime).toBe(12);
  expect(mock.convert).toHaveBeenCalledTimes(1);
  mock.read.mockResolvedValueOnce({data:"AQI="});
  await expect(materializeFile(item,{fresh:true})).rejects.toThrow("Media changed or incomplete read");
  mock.read.mockResolvedValueOnce({data:"AQID"});
  expect((await materializeFile(item,{fresh:true})).size).toBe(3);
});

it("retires a lost permission snapshot and ignores its late grant after a new denial",async()=>{
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  vi.useFakeTimers();
  try{
    let late!:(value:{state:string})=>void;
    mock.check.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}));
    const first=deviceScan.scan();
    await vi.waitFor(()=>expect(mock.check).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(5001);
    await first;
    expect(getLastScanResult()?.status).toBe("unavailable");
    mock.check.mockResolvedValue({state:"denied"});
    await deviceScan.scan();
    late({state:"granted"});
    await vi.advanceTimersByTimeAsync(0);
    expect(getLastScanResult()?.status).toBe("permission_denied");
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(mock.items).not.toHaveBeenCalled();
  }finally{vi.useRealTimers();}
});

it("recovers a lost MediaStore query and never republishes its late rows",async()=>{
  const {deviceScan,getLastScanResult}=await import("./device-scan");
  mock.check.mockResolvedValue({state:"granted"});
  vi.useFakeTimers();
  try{
    let late!:(value:{items:typeof row[]})=>void;
    mock.items.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}));
    const first=deviceScan.scan();
    await vi.waitFor(()=>expect(mock.items).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(120001);
    await first;
    expect(getLastScanResult()?.status).toBe("unavailable");
    const selected={...row,uri:"content://media/external/file/2",name:"new.jpg"};
    mock.items.mockResolvedValue({items:[selected]});
    await deviceScan.scan();
    late({items:[row]});
    await vi.advanceTimersByTimeAsync(0);
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items.map(i=>i.name)).toEqual(["new.jpg"]);
  }finally{vi.useRealTimers();}
});

it("blocks cached and pending native reads during an explicit full-access reselect",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  const {deviceScan,materializeFile}=await import("./device-scan");
  await deviceScan.scan();
  const original=deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValueOnce({data:"AQID"});
  await materializeFile(original);
  let finishRead!:(value:{data:string})=>void;
  mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finishRead=resolve;}));
  const reading=expect(materializeFile(original,{fresh:true})).rejects.toThrow("Media access changed");
  let finishGrant!:(value:{state:string})=>void;
  mock.request.mockImplementationOnce(()=>new Promise(resolve=>{finishGrant=resolve;}));
  const change=deviceScan.changeMediaAccess();
  await vi.waitFor(()=>expect(mock.request).toHaveBeenCalledTimes(1));
  await expect(materializeFile(original)).rejects.toThrow("Media access changed");
  finishRead({data:"AQID"});
  await reading;
  finishGrant({state:"granted"});
  await change;
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
});


it("retires cached bytes and separates pending reads across an unchanged full grant",async()=>{
  mock.check.mockResolvedValue({state:"granted"});
  mock.request.mockResolvedValue({state:"granted"});
  const {deviceScan,materializeFile}=await import("./device-scan");
  await deviceScan.scan();
  const original=deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValueOnce({data:"AQID"});
  await materializeFile(original);
  await deviceScan.changeMediaAccess();
  expect(original.file).toBeNull();
  let finish!:(value:{data:string})=>void;
  mock.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const old=expect(materializeFile(original)).rejects.toThrow("Media access changed");
  await deviceScan.changeMediaAccess();
  const current=deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValueOnce({data:"BAUG"});
  const newFile=await materializeFile(current);
  finish({data:"AQID"});
  await old;
  expect(new Uint8Array(await newFile.arrayBuffer())).toEqual(new Uint8Array([4,5,6]));
  expect(current.file).toBe(newFile);
  expect(mock.read).toHaveBeenCalledTimes(3);
});

it("keeps old full-grant bytes inaccessible when explicit reselect succeeds but its index fails", async () => {
  mock.check.mockResolvedValue({state:"granted"});
  mock.request.mockResolvedValue({state:"granted"});
  const {deviceScan,materializeFile} = await import("./device-scan");
  await deviceScan.scan();
  const original = deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValue({data:"AQID"});
  await materializeFile(original);
  mock.items.mockRejectedValueOnce(new Error("provider unavailable"));
  await deviceScan.changeMediaAccess();
  expect(deviceScan.getAlbum("DCIM")?.items).toHaveLength(1);
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  expect(original.file).toBeNull();
  await expect(materializeFile(original)).rejects.toThrow("Media access changed");
  await expect(materializeFile(original,{fresh:true})).rejects.toThrow("Media access changed");
  expect(mock.read).toHaveBeenCalledTimes(1);
  await deviceScan.scan();
  const current = deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  await expect(materializeFile(current)).resolves.toBeInstanceOf(File);
});

it.each(["same-full-receipt", "partial-to-full-check"] as const)("retires old row bytes after %s access change", async mode => {
  mock.check.mockResolvedValue({state:mode === "same-full-receipt" ? "granted" : "partial"});
  const {deviceScan,materializeFile} = await import("./device-scan");
  await deviceScan.scan();
  const original = deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValueOnce({data:"AQID"});
  await materializeFile(original);
  let finish!: (value:{data:string}) => void;
  mock.read.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
  const pending = expect(materializeFile(original,{fresh:true})).rejects.toThrow("Media no longer available");
  await vi.waitFor(() => expect(mock.read).toHaveBeenCalledTimes(2));
  mock.check.mockResolvedValue({state:"granted"});
  if (mode === "same-full-receipt")
    mock.items.mockResolvedValueOnce({items:[],permissionState:"granted",permissionChanged:true});
  else mock.items.mockRejectedValueOnce(new Error("provider unavailable"));
  await deviceScan.scan();
  expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
  expect(original.file).toBeNull();
  await deviceScan.scan();
  const current = deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  expect(current).not.toBe(original);
  finish({data:"AQID"});
  await pending;
  await expect(materializeFile(original)).rejects.toThrow("Media no longer available");
  mock.read.mockResolvedValueOnce({data:"BAUG"});
  await expect(materializeFile(current)).resolves.toBeInstanceOf(File);
});

it("expires a gallery action across a full-grant reselect even if the same row is reused", async () => {
  mock.check.mockResolvedValue({state:"granted"});
  mock.request.mockResolvedValue({state:"granted"});
  const {deviceScan}=await import("./device-scan");
  await deviceScan.scan();
  const original=deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  const admitted=deviceScan.captureAuthorizedMedia("DCIM", original);
  expect(admitted()).toBe(true);
  await deviceScan.changeMediaAccess();
  expect(admitted()).toBe(false);
  const current=deviceScan.getAuthorizedAlbum("DCIM")!.items[0];
  expect(deviceScan.captureAuthorizedMedia("DCIM",current)()).toBe(true);
});

it("retires a confirmed lost grant before the next permission dialog and keeps it retired on failure", async () => {
  mock.check.mockResolvedValue({state:"granted"});
  const {deviceScan,materializeFile} = await import("./device-scan");
  await deviceScan.scan();
  const item = deviceScan.getAlbum("DCIM")!.items[0];
  mock.read.mockResolvedValue({data:"AQID"});
  await materializeFile(item);
  mock.check.mockResolvedValue({state:"prompt"});
  let fail!: (error: Error)=>void;
  mock.request.mockImplementationOnce(()=>new Promise((_resolve,reject)=>{fail=reject;}));
  const scan=deviceScan.scan();
  try {
    await vi.waitFor(()=>expect(mock.request).toHaveBeenCalledTimes(1));
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(item.file).toBeNull();
    await expect(materializeFile(item)).rejects.toThrow();
  } finally {
    fail?.(new Error("permission dialog interrupted"));
    await scan;
  }
  expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
  expect(mock.items).toHaveBeenCalledTimes(1);
});

it("does not prompt or publish a native index in the background", async () => {
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  try {
    let finish!: (value:{state:string})=>void;
    mock.check.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const {deviceScan}=await import("./device-scan");
    const scan=deviceScan.scan();
    await vi.waitFor(()=>expect(mock.check).toHaveBeenCalledTimes(1));
    visibility.mockReturnValue("hidden");
    finish({state:"prompt"});
    await scan;
    expect(mock.request).not.toHaveBeenCalled();
    expect(mock.items).not.toHaveBeenCalled();
    await deviceScan.scan();
    expect(mock.check).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue("visible");
    mock.check.mockResolvedValue({state:"granted"});
    await deviceScan.scan();
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
  } finally {visibility.mockRestore();}
});

it("blocks hidden native read admission even before a visibility listener runs", async () => {
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  try {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan,materializeFile}=await import("./device-scan");
    await deviceScan.scan();
    const item=deviceScan.getAlbum("DCIM")!.items[0];
    mock.read.mockResolvedValue({data:"AQID"});
    await materializeFile(item);
    visibility.mockReturnValue("hidden");
    expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
    expect([...deviceScan.authorizedNativeRows()]).toEqual([]);
    await expect(materializeFile(item)).rejects.toThrow("Media access changed");
    expect(mock.read).toHaveBeenCalledTimes(1);
  } finally {visibility.mockRestore();}
});

it("retires a deferred native rescan when its lifecycle owner ends", async () => {
  const {deviceScan}=await import("./device-scan");
  vi.useFakeTimers();
  try {
    mock.check.mockResolvedValue({state:"granted"});
    deviceScan.requestRescan();
    deviceScan.cancelDeferredRescan();
    await vi.advanceTimersByTimeAsync(601);
    expect(mock.check).not.toHaveBeenCalled();
    expect(mock.items).not.toHaveBeenCalled();
  } finally {deviceScan.cancelDeferredRescan(); vi.useRealTimers();}
});

it("discards a provider index returned after backgrounding before normalizing any row",async()=>{
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  try {
    mock.check.mockResolvedValue({state:"granted"});
    let finish!:(value:{items:typeof row[]})=>void;
    mock.items.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const {deviceScan}=await import("./device-scan");
    const scan=deviceScan.scan();
    await vi.waitFor(()=>expect(mock.items).toHaveBeenCalledTimes(1));
    visibility.mockReturnValue("hidden");
    finish({items:[row]});
    await scan;
    expect(mock.convert).not.toHaveBeenCalled();
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    visibility.mockReturnValue("visible");
    await deviceScan.scan();
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
  } finally {visibility.mockRestore();}
});

it("joins an existing automatic Android permission dialog instead of launching a second one",async()=>{
  mock.check.mockResolvedValue({state:"prompt"});
  let complete!:(value:{state:string})=>void;
  mock.request.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
  const {deviceScan}=await import("./device-scan");
  const scan=deviceScan.scan();
  await vi.waitFor(()=>expect(mock.request).toHaveBeenCalledTimes(1));
  const changing=deviceScan.changeMediaAccess();
  mock.check.mockResolvedValue({state:"partial"});
  complete({state:"partial"});
  await Promise.all([scan,changing]);
  expect(mock.request).toHaveBeenCalledTimes(1);
  expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
});

it("does not launch an explicit permission dialog from a hidden gallery",async()=>{
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("hidden");
  try {
    const {deviceScan}=await import("./device-scan");
    await deviceScan.changeMediaAccess();
    expect(mock.request).not.toHaveBeenCalled();
    expect(mock.check).not.toHaveBeenCalled();
  } finally {visibility.mockRestore();}
});

it("retires the first unknown permission snapshot across a complete background cycle",async()=>{
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  try {
    let complete!:(value:{state:string})=>void;
    mock.check.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
    const {deviceScan}=await import("./device-scan");
    const initial=deviceScan.scan();
    await vi.waitFor(()=>expect(mock.check).toHaveBeenCalledTimes(1));
    visibility.mockReturnValue("hidden");
    deviceScan.onVisibilityChanged();
    visibility.mockReturnValue("visible");
    deviceScan.onVisibilityChanged();
    mock.check.mockResolvedValue({state:"denied"});
    complete({state:"granted"});
    await initial;
    expect(mock.items).not.toHaveBeenCalled();
    expect(deviceScan.getAuthorizedAlbum("DCIM")).toBeUndefined();
    await deviceScan.scan();
    expect(mock.items).not.toHaveBeenCalled();
  }finally{visibility.mockRestore();}
});

it("does not publish an explicit permission result until a fresh foreground read",async()=>{
  const visibility=vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");
  try {
    mock.check.mockResolvedValue({state:"granted"});
    const {deviceScan}=await import("./device-scan");
    await deviceScan.scan();
    let complete!:(value:{state:string})=>void;
    mock.request.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
    const change=deviceScan.changeMediaAccess();
    await vi.waitFor(()=>expect(mock.request).toHaveBeenCalledTimes(1));
    visibility.mockReturnValue("hidden");
    deviceScan.onVisibilityChanged();
    complete({state:"granted"});
    await change;
    expect(deviceScan.getAlbum("DCIM")).toBeUndefined();
    expect(mock.items).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue("visible");
    deviceScan.onVisibilityChanged();
    mock.check.mockResolvedValue({state:"partial"});
    await deviceScan.scan();
    expect(deviceScan.getAuthorizedAlbum("DCIM")?.items).toHaveLength(1);
  }finally{visibility.mockRestore();}
});
