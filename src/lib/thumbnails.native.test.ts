import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { ScannedItem } from "./device-scan";
const mock=vi.hoisted(()=>({thumbnail:vi.fn()}));
vi.mock("./native-vault",()=>({isNative:()=>true,SecureVault:{getImageThumbnail:mock.thumbnail}}));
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
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.thumbnail).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_001);
    expect(await first).toBe(item.url);
    expect(await second).toBe(item.url);
    expect(await third).toBe("blob:recovered-native");
    finish({supported:true,base64:jpeg});
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});
