import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { ScannedItem } from "./device-scan";
const mock=vi.hoisted(()=>({thumbnail:vi.fn(),videoThumbnail:vi.fn()}));
vi.mock("./native-vault",()=>({isNative:()=>true,SecureVault:{getImageThumbnail:mock.thumbnail,getVideoThumbnail:mock.videoThumbnail}}));
const item:ScannedItem={id:"native:1",name:"photo.jpg",kind:"image",file:null,url:"capacitor://media/1",nativeUri:"content://media/external/file/1",mtime:1,size:10000000,path:"DCIM/photo.jpg"};
const jpeg=btoa(String.fromCharCode(255,216,255,217));
beforeEach(()=>{vi.resetModules();vi.resetAllMocks();});
afterEach(()=>{vi.restoreAllMocks();});
it("uses a bounded native JPEG instead of the full original for an Android grid thumbnail",async()=>{
  mock.thumbnail.mockResolvedValue({supported:true,base64:jpeg});
  const create=vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:small-native");
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  const {getThumb,dropThumbnails}=await import("./thumbnails");
  expect(await getThumb(item)).toBe("blob:small-native");
  expect(await getThumb(item)).toBe("blob:small-native");
  expect(mock.thumbnail).toHaveBeenCalledExactlyOnceWith({uri:"content://media/external/images/media/1"});
  expect(create.mock.calls[0][0]).toBeInstanceOf(Blob);
  expect((create.mock.calls[0][0] as Blob).size).toBe(4);
  dropThumbnails([item.id]);
  expect(revoke).toHaveBeenCalledWith("blob:small-native");
  expect(revoke).not.toHaveBeenCalledWith(item.url);
});
it("keeps the existing source on unsupported or malformed thumbnail receipts",async()=>{
  mock.thumbnail.mockResolvedValueOnce({supported:false}).mockResolvedValueOnce({supported:true,base64:"AAAA"});
  const create=vi.spyOn(URL,"createObjectURL");
  const {getThumb}=await import("./thumbnails");
  expect(await getThumb(item)).toBe(item.url);
  expect(await getThumb({...item,id:"bad"})).toBe(item.url);
  expect(create).not.toHaveBeenCalled();
});
it("does not retain a native thumbnail if the media disappears during decoding",async()=>{
  let finish!:(value:{supported:boolean;base64:string})=>void;
  mock.thumbnail.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:late-native");
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  const {getThumb,dropThumbnails}=await import("./thumbnails");
  const pending=getThumb(item);
  await vi.waitFor(()=>expect(mock.thumbnail).toHaveBeenCalledTimes(1));
  dropThumbnails([item.id]);
  finish({supported:true,base64:jpeg});
  expect(await pending).toBe(item.url);
  expect(revoke).toHaveBeenCalledWith("blob:late-native");
});


it("releases both JS decoder permits after a stalled native provider without caching late thumbnails",async()=>{
  vi.useFakeTimers();
  let finish!:(value:{supported:boolean;base64:string})=>void;
  mock.thumbnail.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockImplementationOnce(()=>new Promise(()=>{}))
    .mockResolvedValueOnce({supported:true,base64:jpeg});
  const create=vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:recovered-native");
  try{
    const {getThumb}=await import("./thumbnails");
    const first=getThumb(item);
    const second=getThumb({...item,id:"second"});
    const third=getThumb({...item,id:"third"});
    // Dynamic bridge imports may complete on separate event-loop turns.
    // Start the timeout clock only after both physical calls are admitted.
    await vi.waitFor(()=>expect(mock.thumbnail).toHaveBeenCalledTimes(2),{interval:10,timeout:1000});
    await vi.advanceTimersByTimeAsync(10_010);
    await vi.waitFor(()=>expect(mock.thumbnail).toHaveBeenCalledTimes(3),{interval:10,timeout:1000});
    expect(await first).toBe(item.url);
    expect(await second).toBe(item.url);
    expect(await third).toBe("blob:recovered-native");
    finish({supported:true,base64:jpeg});
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});


it("uses the native video poster without decoding the full video in the WebView",async()=>{
  mock.videoThumbnail.mockResolvedValue({supported:true,base64:jpeg});
  vi.spyOn(URL,"createObjectURL").mockReturnValue("blob:native-video");
  const create=vi.spyOn(document,"createElement");
  const {getThumb}=await import("./thumbnails");
  const video:ScannedItem={...item,kind:"video",name:"clip.mp4",nativeUri:"content://media/external/file/2"};
  expect(await getThumb(video)).toBe("blob:native-video");
  expect(mock.videoThumbnail).toHaveBeenCalledExactlyOnceWith({uri:"content://media/external/video/media/2"});
  expect(mock.thumbnail).not.toHaveBeenCalled();
  expect(create.mock.calls.filter(([tag])=>tag==="video")).toHaveLength(0);
});
it("falls back to the existing video decoder if the native video poster is unavailable",async()=>{
  mock.videoThumbnail.mockRejectedValueOnce(Error("provider unavailable"));
  const original=document.createElement.bind(document);
  const create=vi.spyOn(document,"createElement").mockImplementation((tag,options)=>{
    const el=original(tag,options);
    if(tag==="video"){
      vi.spyOn(el as HTMLVideoElement,"pause").mockImplementation(()=>{});
      vi.spyOn(el as HTMLVideoElement,"load").mockImplementation(()=>{});
      // Fail immediately after the video has installed its error listener.
      Promise.resolve().then(()=>el.dispatchEvent(new Event("error")));
    }
    return el;
  });
  const {getThumb}=await import("./thumbnails");
  const video:ScannedItem={...item,kind:"video",name:"clip.mp4",nativeUri:"content://media/external/file/2"};
  expect(await getThumb(video)).toBe(video.url);
  expect(create.mock.calls.filter(([tag])=>tag==="video")).toHaveLength(1);
});
it("replaces a cached thumbnail if the exact native source changes even when its displayed URL is unchanged",async()=>{
  mock.thumbnail.mockResolvedValue({supported:true,base64:jpeg});
  const create=vi.spyOn(URL,"createObjectURL").mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
  const revoke=vi.spyOn(URL,"revokeObjectURL").mockImplementation(()=>{});
  const {getThumb}=await import("./thumbnails");
  expect(await getThumb(item)).toBe("blob:first");
  expect(await getThumb({...item,nativeUri:"content://media/external/file/2"})).toBe("blob:second");
  expect(mock.thumbnail).toHaveBeenCalledTimes(2);
  expect(create).toHaveBeenCalledTimes(2);
  expect(revoke).toHaveBeenCalledWith("blob:first");
});
