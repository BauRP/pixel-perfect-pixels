import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ readFile: vi.fn() }));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Data: "DATA" }, Filesystem: native,
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, convertFileSrc: (s: string) => s },
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  native.readFile.mockResolvedValue({ data: "AQIDBA==" });
});
function item(size: number) {
  return {
    id: "one", name: "video.mp4", kind: "video" as const,
    file: null as File | null, url: "content://media/1",
    mtime: 2, size, path: "content://media/1", nativeUri: "content://media/1",
  };
}
describe("materialization cache of native media", () => {
  it("caches small files to avoid repeated reads", async () => {
    const { materializeFile } = await import("./device-scan");
    const media = item(4);
    const a = await materializeFile(media);
    expect(await materializeFile(media)).toBe(a);
    expect(native.readFile).toHaveBeenCalledTimes(1);
    expect(a.type).toBe("video/mp4");
  });
  it("reads fresh bytes for a Safe move without replacing or retaining the preview cache", async () => {
    const {materializeFile} = await import("./device-scan");
    const media = item(4);
    const cached = await materializeFile(media);
    native.readFile.mockResolvedValueOnce({data:"BQYHCA=="});
    const fresh = await materializeFile(media,{fresh:true});
    expect([...new Uint8Array(await fresh.arrayBuffer())]).toEqual([5,6,7,8]);
    expect(media.file).toBe(cached);
    expect(native.readFile).toHaveBeenCalledTimes(2);
    const uncached = item(4);
    await materializeFile(uncached,{fresh:true});
    expect(uncached.file).toBeNull();
  });
  it("does not retain big or unknown-size videos on album state", async () => {
    const { materializeFile } = await import("./device-scan");
    for (const size of [9 * 1024 * 1024, 0]) {
      const media = item(size);
      const a = await materializeFile(media);
      expect(media.file).toBeNull();
      const b = await materializeFile(media);
      expect(b).not.toBe(a);
    }
    expect(native.readFile).toHaveBeenCalledTimes(4);
  });
  it("keeps Android MediaStore MIME when an image has a misleading extension", async () => {
    const { materializeFile } = await import("./device-scan");
    const media = { ...item(4), name: "camera.bin", nativeMime: "image/heic" };
    const photo = await materializeFile(media);
    expect(photo.type).toBe("image/heic");
    expect(photo.name).toBe("camera.bin");
    const fallback = { ...item(4), name: "camera.jpg", nativeMime: "application/octet-stream" };
    const jpg = await materializeFile(fallback);
    expect(jpg.type).toBe("image/jpeg");
  });

  it("uses Android MIME for external sharing, with a safe extension fallback", async () => {
    const { mediaMime } = await import("./device-scan");
    expect(mediaMime({ name: "wrong.bin", nativeMime: "image/heic" })).toBe("image/heic");
    expect(mediaMime({ name: "photo.jpg", nativeMime: "application/octet-stream" })).toBe("image/jpeg");
    expect(mediaMime({ name: "clip.MP4", nativeMime: "" })).toBe("video/mp4");
  });

  it("accepts a binary Blob from Capacitor without corrupting its contents", async () => {
    native.readFile.mockResolvedValueOnce({ data: new Blob([new Uint8Array([7, 0, 255, 3])]) });
    const { materializeFile } = await import("./device-scan");
    const media = item(4);
    const file = await materializeFile(media);
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([7, 0, 255, 3]);
    expect(file.type).toBe("video/mp4");
  });

  it("rejects malformed native results and can recover on a retry", async () => {
    native.readFile.mockResolvedValueOnce({ data: { invalid: true } });
    const { materializeFile } = await import("./device-scan");
    const media = item(4);
    await expect(materializeFile(media)).rejects.toThrow("Invalid Android media data");
    const file = await materializeFile(media);
    expect(file.size).toBe(4);
    expect(native.readFile).toHaveBeenCalledTimes(2);
  });

  it("preserves supplied web File without native I/O", async () => {
    const { materializeFile } = await import("./device-scan");
    const media = item(4);
    media.file = new File(["foo"], "video.mp4", {type:"video/mp4"});
    expect(await materializeFile(media)).toBe(media.file);
    expect(native.readFile).not.toHaveBeenCalled();
  });
  it("coalesces simultaneous share and Safe reads without retaining large Files", async () => {
    let complete!: (value: { data: string }) => void;
    native.readFile.mockImplementationOnce(() => new Promise((resolve) => {
      complete = resolve;
    }));
    const { materializeFile } = await import("./device-scan");
    const media = item(20 * 1024 * 1024);
    const share = materializeFile(media);
    const safeImport = materializeFile(media);
    expect(native.readFile).toHaveBeenCalledTimes(1);
    complete({ data: "AQIDBA==" });
    const [shared, imported] = await Promise.all([share, safeImport]);
    expect(imported).toBe(shared);
    expect(media.file).toBeNull();
    await materializeFile(media);
    expect(native.readFile).toHaveBeenCalledTimes(2);
  });
  it("releases failed in-flight reads so a permission retry can succeed", async () => {
    native.readFile.mockRejectedValueOnce(new Error("transient read failure"));
    const { materializeFile } = await import("./device-scan");
    const media = item(20 * 1024 * 1024);
    const first = materializeFile(media);
    const second = materializeFile(media);
    await expect(first).rejects.toThrow("transient read failure");
    await expect(second).rejects.toThrow("transient read failure");
    expect(native.readFile).toHaveBeenCalledTimes(1);
    await expect(materializeFile(media)).resolves.toBeInstanceOf(File);
    expect(native.readFile).toHaveBeenCalledTimes(2);
  });

  it("recognizes valid photos and videos when a MediaStore provider omits MIME", async () => {
    const { inferNativeMediaKind } = await import("./device-scan");
    expect(inferNativeMediaKind("", "Camera/IMG_0001.HEIC")).toBe("image");
    expect(inferNativeMediaKind(null, "movie.MP4")).toBe("video");
    expect(inferNativeMediaKind("application/octet-stream", "photo.webp")).toBe("image");
    expect(inferNativeMediaKind("video/mp4", "unusual_extension")).toBe("video");
    expect(inferNativeMediaKind("", "document.pdf")).toBeNull();
    expect(inferNativeMediaKind("application/pdf", "photo.jpg")).toBeNull();
    expect(inferNativeMediaKind("IMAGE/JPEG", "photo")).toBe("image");
  });

});

describe("bounded total native file cache", () => {
  it("evicts least recently used files without invalidating a caller's File", async () => {
    const {materializeFile} = await import("./device-scan");
    const entries = Array.from({length:33},(_,i)=>({...item(4),id:"item-"+i}));
    const first = await materializeFile(entries[0]);
    for (const entry of entries.slice(1,32)) await materializeFile(entry);
    await materializeFile(entries[0]);
    await materializeFile(entries[32]);
    expect(entries[1].file).toBeNull();
    expect(entries[0].file).toBe(first);
    expect(first.size).toBe(4);
    await materializeFile(entries[1]);
    expect(native.readFile).toHaveBeenCalledTimes(34);
  });
  it("caps aggregate retained bytes even below the item count cap", async () => {
    const {materializeFile} = await import("./device-scan");
    const bytes = new Blob([new Uint8Array(8*1024*1024)]);
    native.readFile.mockResolvedValue({data:bytes});
    const entries = Array.from({length:5},(_,i)=>({...item(bytes.size),id:"large-"+i}));
    for (const entry of entries) await materializeFile(entry);
    expect(entries[0].file).toBeNull();
    expect(entries.filter(entry=>entry.file)).toHaveLength(4);
  });
});

describe("complete source bytes for a fresh Safe move", () => {
  it("refuses a shorter or longer source before returning a destructive move candidate", async () => {
    const {materializeFile}=await import("./device-scan");
    const media=item(4);
    for (const data of ["AQI=", "AQIDBAU=", ""]) {
      native.readFile.mockResolvedValueOnce({data});
      await expect(materializeFile(media,{fresh:true})).rejects.toThrow("Media changed or incomplete read");
      expect(media.file).toBeNull();
    }
    await expect(materializeFile(media,{fresh:true})).resolves.toHaveProperty("size",4);
  });
  it("supports a nonempty unknown-size source, but never a zero-byte Safe move", async () => {
    const {materializeFile}=await import("./device-scan");
    const media=item(0);
    native.readFile.mockResolvedValueOnce({data:""});
    await expect(materializeFile(media,{fresh:true})).rejects.toThrow("Media changed or incomplete read");
    await expect(materializeFile(media,{fresh:true})).resolves.toHaveProperty("size",4);
  });
});

it("rejects a fresh read completed after the Safe locks, without filling the preview cache",async()=>{
  const {materializeFile}=await import("./device-scan");
  const media=item(4);
  let resolve!: (value:{data:string})=>void;
  native.readFile.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
  let active=true;
  const guard=()=>{if(!active)throw new Error("Vault locked");};
  const task=materializeFile(media,{fresh:true,assertCurrent:guard});
  active=false;
  resolve({data:"AQIDBA=="});
  await expect(task).rejects.toThrow("Vault locked");
  expect(media.file).toBeNull();
  expect(await materializeFile(media)).toHaveProperty("size",4);
});

it("does not start native source reading for a cancelled Safe session",async()=>{
  const {materializeFile}=await import("./device-scan");
  await expect(materializeFile(item(4),{fresh:true,assertCurrent:()=>{throw new Error("Vault locked");}})).rejects.toThrow("Vault locked");
  expect(native.readFile).not.toHaveBeenCalled();
});

it("keeps the materialized file intact while retiring the separate decoded byte buffer",async()=>{
  const {materializeFile}=await import("./device-scan");
  const fill=vi.spyOn(Uint8Array.prototype,"fill");
  try{
    const file=await materializeFile(item(4),{fresh:true});
    expect(fill).toHaveBeenCalledWith(0);
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1,2,3,4]);
  }finally{fill.mockRestore();}
});

it("does not cache bytes that differ from the scanned metadata revision",async()=>{
  const {materializeFile}=await import("./device-scan");
  const media=item(4);
  native.readFile.mockResolvedValueOnce({data:"AQI="});
  expect((await materializeFile(media)).size).toBe(2);
  expect(media.file).toBeNull();
  const full=await materializeFile(media);
  expect(full.size).toBe(4);
  expect(await materializeFile(media)).toBe(full);
  expect(native.readFile).toHaveBeenCalledTimes(2);
});


it("limits complete native reads across different items and preserves queued cancellation",async()=>{
  const {materializeFile}=await import("./device-scan");
  const pending:Array<(result:{data:string})=>void>=[];
  native.readFile.mockImplementation(()=>new Promise(resolve=>pending.push(resolve)));
  const first=materializeFile({...item(4),id:"first"});
  const second=materializeFile({...item(4),id:"second"});
  let current=true;
  const third=materializeFile({...item(4),id:"third"},{fresh:true,assertCurrent:()=>{
    if(!current)throw Error("Vault locked");
  }});
  const cancelled=expect(third).rejects.toThrow("Vault locked");
  const fourth=materializeFile({...item(4),id:"fourth"});
  expect(native.readFile).toHaveBeenCalledTimes(2);
  current=false;
  pending[0]({data:"AQIDBA=="});
  await first;
  await cancelled;
  await vi.waitFor(()=>expect(native.readFile).toHaveBeenCalledTimes(3));
  pending[1]({data:"AQIDBA=="});
  pending[2]({data:"AQIDBA=="});
  expect((await second).size).toBe(4);
  expect((await fourth).size).toBe(4);
});

it("refuses mismatched fresh source size before decoding it",async()=>{
  const {materializeFile}=await import("./device-scan");
  const decode=vi.spyOn(globalThis,"atob");
  try{
    native.readFile.mockResolvedValueOnce({data:"AQIDBAUGBwg="});
    await expect(materializeFile(item(4),{fresh:true})).rejects.toThrow("Media changed or incomplete read");
    expect(decode).not.toHaveBeenCalled();
  }finally{decode.mockRestore();}
});


it("expires waiting media reads without starting them or releasing an active native slot",async()=>{
  const {materializeFile}=await import("./device-scan");
  vi.useFakeTimers();
  try{
    const pending:Array<(value:{data:string})=>void>=[];
    native.readFile.mockImplementation(()=>new Promise(resolve=>pending.push(resolve)));
    const first=materializeFile({...item(4),id:"first"});
    const second=materializeFile({...item(4),id:"second"});
    const waiting=Array.from({length:16},(_,i)=>materializeFile({...item(4),id:"wait-"+i}));
    const rejected=waiting.map(p=>expect(p).rejects.toThrow("Media reader busy"));
    await expect(materializeFile({...item(4),id:"excess"})).rejects.toThrow("Media reader busy");
    expect(native.readFile).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60001);
    await Promise.all(rejected);
    expect(native.readFile).toHaveBeenCalledTimes(2);
    const next=materializeFile({...item(4),id:"next"});
    pending[0]({data:"AQIDBA=="});
    await first;
    await vi.advanceTimersByTimeAsync(0);
    expect(native.readFile).toHaveBeenCalledTimes(3);
    pending[1]({data:"AQIDBA=="});
    pending[2]({data:"AQIDBA=="});
    await Promise.all([second,next]);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});


it("retires timed-out active reads without reusing physical slots or caching late bytes",async()=>{
  const {materializeFile}=await import("./device-scan");
  vi.useFakeTimers();
  try{
    const pending:Array<(value:{data:string})=>void>=[];
    native.readFile.mockImplementation(()=>new Promise(resolve=>pending.push(resolve)));
    const media=item(4);
    const first=materializeFile(media);
    const second=materializeFile({...item(4),id:"second"},{fresh:true});
    const rejected=[first,second].map(p=>expect(p).rejects.toThrow("Media read timed out"));
    await vi.advanceTimersByTimeAsync(120001);
    await Promise.all(rejected);
    expect(media.file).toBeNull();
    const retry=materializeFile(media);
    expect(native.readFile).toHaveBeenCalledTimes(2);
    pending[0]({data:"AQIDBA=="});
    await vi.advanceTimersByTimeAsync(0);
    expect(native.readFile).toHaveBeenCalledTimes(3);
    expect(media.file).toBeNull();
    pending[1]({data:"AQIDBA=="});
    pending[2]({data:"BQYHCA=="});
    const file=await retry;
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([5,6,7,8]));
    expect(media.file).toBe(file);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});

it("reserves the full native budget for large reads without letting smaller work jump the queue",async()=>{
  const {materializeFile}=await import("./device-scan");
  const pending:Array<(value:{data:string})=>void>=[];
  native.readFile.mockImplementation(()=>new Promise(resolve=>pending.push(resolve)));
  const small=materializeFile({...item(4),id:"small"});
  const large=materializeFile({...item(32*1024*1024),id:"large"});
  const next=materializeFile({...item(4),id:"next"});
  expect(native.readFile).toHaveBeenCalledTimes(1);
  pending[0]({data:"AQIDBA=="});
  await small;
  await vi.waitFor(()=>expect(native.readFile).toHaveBeenCalledTimes(2));
  pending[1]({data:"AQIDBA=="});
  await large;
  await vi.waitFor(()=>expect(native.readFile).toHaveBeenCalledTimes(3));
  pending[2]({data:"AQIDBA=="});
  await next;
});

it("does not overlap an unknown-size native response with another read",async()=>{
  const {materializeFile}=await import("./device-scan");
  const pending:Array<(value:{data:string})=>void>=[];
  native.readFile.mockImplementation(()=>new Promise(resolve=>pending.push(resolve)));
  const unknown=materializeFile(item(0));
  const small=materializeFile({...item(4),id:"small"});
  expect(native.readFile).toHaveBeenCalledTimes(1);
  pending[0]({data:"AQIDBA=="});
  await unknown;
  await vi.waitFor(()=>expect(native.readFile).toHaveBeenCalledTimes(2));
  pending[1]({data:"AQIDBA=="});
  await small;
});


it("uses native chunks for a large source without calling the whole-file reader",async()=>{
  const {materializeFile}=await import("./device-scan");
  const bridge=native as typeof native & {readFileInChunks?: ReturnType<typeof vi.fn>};
  let emit!:(chunk:{data:string})=>void;
  bridge.readFileInChunks=vi.fn(async (_options,cb)=>{emit=cb;return "callback";});
  try{
    const media=item(0);
    const task=materializeFile(media,{fresh:true});
    expect(bridge.readFileInChunks).toHaveBeenCalledWith({path:media.nativeUri,chunkSize:768*1024},expect.any(Function));
    expect(native.readFile).not.toHaveBeenCalled();
    emit({data:"AQI="});emit({data:"AwQ="});emit({data:""});
    expect(new Uint8Array(await (await task).arrayBuffer())).toEqual(new Uint8Array([1,2,3,4]));
    expect(media.file).toBeNull();
  }finally{delete bridge.readFileInChunks;}
});
