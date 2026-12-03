import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScannedItem } from "./device-scan";

function nativeItem(id: string, kind: "image" | "video", url = `capacitor://media/${id}`): ScannedItem {
  return {
    id, kind, url, file: null, name: id + (kind === "video" ? ".mp4" : ".jpg"),
    path: id, nativeUri: url, mtime: 0, size: 1024,
  };
}

const revocations = vi.fn();
const urls = vi.fn(() => "blob:generated-poster");

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  // Keep URL as a constructor: jsdom, Capacitor mocks and Vitest's
  // environment create URL instances while this test is running.
  const OriginalURL = URL;
  vi.stubGlobal("URL", class extends OriginalURL {
    static createObjectURL = urls;
    static revokeObjectURL = revocations;
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("thumbnail cache ownership and decoder lifetimes", () => {
  it("never revokes borrowed original photo/video URLs during 400-entry LRU eviction", async () => {
    const { getThumb } = await import("./thumbnails");
    const source = nativeItem("original", "image", "blob:gallery-owned-original");
    expect(await getThumb(source)).toBe(source.url);
    for (let i = 0; i < 405; i++) {
      await getThumb(nativeItem("photo-" + i, "image"));
    }
    expect(revocations).not.toHaveBeenCalledWith(source.url);
    expect(revocations).not.toHaveBeenCalled();
  });

  it("a stuck video decoder times out, releases the decoder and returns its original URL", async () => {
    vi.useFakeTimers();
    const video = document.createElement("video");
    const pause = vi.spyOn(video, "pause").mockImplementation(() => {});
    const load = vi.spyOn(video, "load").mockImplementation(() => {});
    const remove = vi.spyOn(video, "removeAttribute");
    const originalCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag, options) =>
      tag === "video" ? video : originalCreate(tag, options));
    const { getThumb } = await import("./thumbnails");
    const target = nativeItem("timeout-video", "video");
    const result = getThumb(target);
    await vi.advanceTimersByTimeAsync(5100);
    expect(await result).toBe(target.url);
    expect(pause).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith("src");
    expect(load).toHaveBeenCalledOnce();
    expect(revocations).not.toHaveBeenCalledWith(target.url);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("limits concurrent poster decodes to two and releases queued jobs", async () => {
    const { withVideoDecoder } = await import("./thumbnails");
    const started: number[] = [];
    const finish: Array<() => void> = [];
    const jobs = [1, 2, 3].map((i) => withVideoDecoder(() => {
      started.push(i);
      return new Promise<number>((resolve) => {
        finish[i] = () => resolve(i);
      });
    }));
    expect(started).toEqual([1, 2]);
    finish[1]!();
    await vi.waitFor(() => expect(started).toEqual([1, 2, 3]));
    finish[2]!();
    finish[3]!();
    expect(await Promise.all(jobs)).toEqual([1, 2, 3]);
  });

  it("hands a released decoder permit to the queued job before admitting a new thumbnail", async () => {
    const {withVideoDecoder} = await import("./thumbnails");
    const started: number[] = [];
    const release: Array<() => void> = [];
    const work = (i: number) => withVideoDecoder(() => {
      started.push(i);
      return new Promise<void>(resolve => {release[i] = resolve;});
    });
    const a = work(1), b = work(2), c = work(3);
    release[1]!();
    // This continuation runs after the permit handoff but before the
    // queued decoder resumes. It must not steal the reserved slot.
    const d = Promise.resolve().then(() => work(4));
    await vi.waitFor(() => expect(started).toEqual([1,2,3]));
    release[2]!();
    await vi.waitFor(() => expect(started).toEqual([1,2,3,4]));
    release[3]!(); release[4]!();
    await Promise.all([a,b,c,d]);
  });
  it("does not open a queued video decoder after its source is removed", async () => {
    const {withVideoDecoder,getThumb,dropThumbnails} = await import("./thumbnails");
    const release: Array<()=>void> = [];
    const a = withVideoDecoder(()=>new Promise<void>(resolve=>release.push(resolve)));
    const b = withVideoDecoder(()=>new Promise<void>(resolve=>release.push(resolve)));
    const spy = vi.spyOn(document,"createElement");
    try {
      const item = nativeItem("removed-queued-video","video");
      const queued = getThumb(item);
      await Promise.resolve();
      dropThumbnails([item.id]);
      release[0]!();
      expect(await queued).toBe(item.url);
      expect(spy.mock.calls.filter(([tag])=>tag==="video")).toHaveLength(0);
    } finally {
      release[0]!(); release[1]!();
      await Promise.all([a,b]);
      spy.mockRestore();
    }
  });
  it("reclaims generated poster blobs but never revokes original media URLs", async () => {
    const { touch } = await import("./thumbnails");
    touch("generated-poster", { url: "blob:generated-poster", owned: true });
    touch("original-photo", { url: "blob:gallery-owned", owned: false });
    for (let i = 0; i < 400; i++) {
      touch("photo-" + i, { url: "capacitor://photo/" + i, owned: false });
    }
    expect(revocations).toHaveBeenCalledWith("blob:generated-poster");
    expect(revocations).not.toHaveBeenCalledWith("blob:gallery-owned");
  });
});

describe("bounded image thumbnail work", () => {
  it("limits image decodes separately and releases permits even after a failure", async () => {
    const { withImageDecoder, withVideoDecoder } = await import("./thumbnails");
    const started: number[] = [];
    const finish: Array<() => void> = [];
    const work = (n: number) => withImageDecoder(async () => {
      started.push(n);
      await new Promise<void>(resolve => { finish[n] = resolve; });
      if (n === 1) throw new Error("broken image");
      return n;
    });
    const a = work(1).catch(() => -1), b = work(2), c = work(3);
    expect(started).toEqual([1, 2]);
    expect(await withVideoDecoder(async () => 4)).toBe(4);
    finish[1]!();
    expect(await a).toBe(-1);
    await vi.waitFor(() => expect(started).toEqual([1, 2, 3]));
    finish[2]!(); finish[3]!();
    expect(await Promise.all([b,c])).toEqual([2,3]);
  });
  it("does not allocate a bitmap for a removed image waiting for a permit", async () => {
    const { withImageDecoder, getThumb, dropThumbnails } = await import("./thumbnails");
    const release: Array<() => void> = [];
    const a = withImageDecoder(() => new Promise<void>(resolve => release.push(resolve)));
    const b = withImageDecoder(() => new Promise<void>(resolve => release.push(resolve)));
    const bitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", bitmap);
    const item = nativeItem("removed-queued-image", "image");
    item.file = new File(["image"], "image.jpg", {type:"image/jpeg"});
    const queued = getThumb(item);
    await Promise.resolve();
    dropThumbnails([item.id]);
    release[0]!();
    expect(await queued).toBe(item.url);
    expect(bitmap).not.toHaveBeenCalled();
    release[1]!();
    await Promise.all([a,b]);
  });
});

it("retries a failed video poster only after its fallback cooldown on a new request",async()=>{
  vi.useFakeTimers();
  const originalCreate=document.createElement.bind(document);
  const create=vi.spyOn(document,"createElement").mockImplementation((tag,options)=>{
    const element=originalCreate(tag,options);
    if(tag==="video"){
      vi.spyOn(element as HTMLVideoElement,"pause").mockImplementation(()=>{});
      vi.spyOn(element as HTMLVideoElement,"load").mockImplementation(()=>{});
    }
    return element;
  });
  try{
    const {getThumb}=await import("./thumbnails");
    const item=nativeItem("recover-video","video");
    const first=getThumb(item);
    await vi.advanceTimersByTimeAsync(5100);
    expect(await first).toBe(item.url);
    expect(await getThumb(item)).toBe(item.url);
    expect(create.mock.calls.filter(([tag])=>tag==="video")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(31000);
    const retry=getThumb(item);
    await vi.advanceTimersByTimeAsync(5100);
    expect(await retry).toBe(item.url);
    expect(create.mock.calls.filter(([tag])=>tag==="video")).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  }finally{create.mockRestore();}
});


it("bounds stalled browser bitmap decodes and closes late physical results",async()=>{
  vi.useFakeTimers();
  const {readBoundedBitmap}=await import("./thumbnails");
  const file=new File(["image"],"photo.jpg",{type:"image/jpeg"});
  const late={close:vi.fn()} as unknown as ImageBitmap;
  const recovered={close:vi.fn()} as unknown as ImageBitmap;
  let finish!:(bitmap:ImageBitmap)=>void;
  const decode=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockImplementationOnce(()=>new Promise(()=>{})).mockResolvedValueOnce(recovered);
  vi.stubGlobal("createImageBitmap",decode);
  const a=readBoundedBitmap(file),b=readBoundedBitmap(file);
  await vi.advanceTimersByTimeAsync(8001);
  expect(await a).toBeNull();
  expect(await b).toBeNull();
  expect(await readBoundedBitmap(file)).toBeNull();
  expect(decode).toHaveBeenCalledTimes(2);
  finish(late);
  await vi.advanceTimersByTimeAsync(0);
  expect(late.close).toHaveBeenCalledTimes(1);
  expect(await readBoundedBitmap(file)).toBe(recovered);
  expect(decode).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});

it("bounds stalled offscreen encoders and releases their physical slot only after settlement",async()=>{
  vi.useFakeTimers();
  const {boundedOffscreenBlob}=await import("./thumbnails");
  let finish!:(blob:Blob)=>void;
  const blob=new Blob(["poster"]);
  const encode=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockImplementationOnce(()=>new Promise(()=>{})).mockResolvedValueOnce(blob);
  const canvas={convertToBlob:encode} as unknown as OffscreenCanvas;
  const a=boundedOffscreenBlob(canvas).catch(()=>null);
  const b=boundedOffscreenBlob(canvas).catch(()=>null);
  await vi.advanceTimersByTimeAsync(4001);
  expect(await a).toBeNull();
  expect(await b).toBeNull();
  await expect(boundedOffscreenBlob(canvas)).rejects.toThrow("busy");
  expect(encode).toHaveBeenCalledTimes(2);
  finish(blob);
  await vi.advanceTimersByTimeAsync(0);
  expect(await boundedOffscreenBlob(canvas)).toBe(blob);
  expect(vi.getTimerCount()).toBe(0);
});


it("keeps stalled HTML canvas callbacks physically bounded and falls back to small PNG",async()=>{
  vi.useFakeTimers();
  const {boundedCanvasBlob}=await import("./thumbnails");
  let late!:(blob:Blob|null)=>void;
  const encoded=new Blob(["poster"]);
  const toBlob=vi.fn().mockImplementationOnce(cb=>{late=cb;})
    .mockImplementationOnce(()=>{}).mockImplementationOnce(cb=>cb(encoded));
  const toDataURL=vi.fn(()=> "data:image/png;base64,AQID");
  const canvas={toBlob,toDataURL} as unknown as HTMLCanvasElement;
  const first=boundedCanvasBlob(canvas).catch(()=>null);
  const second=boundedCanvasBlob(canvas).catch(()=>null);
  await vi.advanceTimersByTimeAsync(4001);
  expect(await first).toBeNull();
  expect(await second).toBeNull();
  expect((await boundedCanvasBlob(canvas)).size).toBe(3);
  expect(toBlob).toHaveBeenCalledTimes(2);
  expect(toDataURL).toHaveBeenCalledTimes(1);
  late(encoded); late(encoded);
  expect(await boundedCanvasBlob(canvas)).toBe(encoded);
  expect(toBlob).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
});

it("releases physical bitmap capacity if an older browser throws synchronously",async()=>{
  const {readBoundedBitmap}=await import("./thumbnails");
  const bitmap={close:vi.fn()} as unknown as ImageBitmap;
  const decode=vi.fn().mockImplementationOnce(()=>{throw Error("unsupported");})
    .mockImplementationOnce(()=>{throw Error("unsupported");})
    .mockResolvedValueOnce(bitmap);
  vi.stubGlobal("createImageBitmap",decode);
  const file=new File(["photo"],"photo.jpg");
  expect(await readBoundedBitmap(file)).toBeNull();
  expect(await readBoundedBitmap(file)).toBeNull();
  expect(await readBoundedBitmap(file)).toBe(bitmap);
});
