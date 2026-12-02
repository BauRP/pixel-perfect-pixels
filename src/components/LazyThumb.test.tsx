import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, render, waitFor, cleanup } from "@testing-library/react";
import { LazyThumb } from "./LazyThumb";
import type { ScannedItem } from "@/lib/device-scan";

const mocks = vi.hoisted(()=>({getThumb:vi.fn()}));
vi.mock("@/lib/thumbnails",()=>({
  getThumb:mocks.getThumb,
  thumbnailSourceKey:(item:ScannedItem)=>JSON.stringify([item.kind,item.url,item.nativeUri,item.size,item.mtime]),
}));
const photo:ScannedItem={id:"same",kind:"image",name:"photo.jpg",path:"DCIM/photo.jpg",url:"blob:old",file:null,mtime:1,size:10};
beforeEach(()=>{mocks.getThumb.mockReset();});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it("loads the already-virtualized tile when IntersectionObserver is absent",async()=>{
  vi.stubGlobal("IntersectionObserver",undefined);
  mocks.getThumb.mockResolvedValue("blob:small");
  const view=render(<LazyThumb item={photo}/>);
  await waitFor(()=>expect(view.container.querySelector("img")?.getAttribute("src")).toBe("blob:small"));
  expect(mocks.getThumb).toHaveBeenCalledTimes(1);
});

it("recovers when a legacy observer rejects registration and never starts duplicate loads",async()=>{
  const disconnect=vi.fn();
  vi.stubGlobal("IntersectionObserver",class {
    disconnect=disconnect;
    observe(){throw Error("observer unavailable");}
  });
  mocks.getThumb.mockResolvedValue("blob:small");
  const view=render(<LazyThumb item={photo}/>);
  await waitFor(()=>expect(view.container.querySelector("img")?.getAttribute("src")).toBe("blob:small"));
  expect(mocks.getThumb).toHaveBeenCalledTimes(1);
  expect(disconnect).toHaveBeenCalled();
});

it("immediately hides the old source and ignores a superseded asynchronous result",async()=>{
  vi.stubGlobal("IntersectionObserver",undefined);
  let finishMiddle!:(url:string)=>void,finishNew!:(url:string)=>void;
  mocks.getThumb.mockResolvedValueOnce("blob:first")
    .mockImplementationOnce(()=>new Promise<string>(resolve=>{finishMiddle=resolve;}))
    .mockImplementationOnce(()=>new Promise<string>(resolve=>{finishNew=resolve;}));
  const view=render(<LazyThumb item={photo}/>);
  await waitFor(()=>expect(view.container.querySelector("img")?.getAttribute("src")).toBe("blob:first"));
  view.rerender(<LazyThumb item={{...photo,url:"blob:middle"}}/>);
  expect(view.container.querySelector("img")).toBeNull();
  view.rerender(<LazyThumb item={{...photo,url:"blob:new"}}/>);
  await act(async()=>{finishMiddle("blob:stale");});
  expect(view.container.querySelector("img")).toBeNull();
  await act(async()=>{finishNew("blob:current");});
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("blob:current");
});


it("preserves lazy original album covers if visibility observation is unavailable",async()=>{
  vi.stubGlobal("IntersectionObserver",undefined);
  const view=render(<LazyThumb item={photo} albumCover/>);
  await waitFor(()=>expect(view.container.querySelector("img")?.getAttribute("src")).toBe(photo.url));
  expect(mocks.getThumb).not.toHaveBeenCalled();
});

it("generates a small album cover only on visibility and recovers an expired cache URL",async()=>{
  let callback!:(entries:{isIntersecting:boolean}[])=>void;
  vi.stubGlobal("IntersectionObserver",class {
    constructor(cb:typeof callback){callback=cb;}
    observe(){}
    disconnect(){}
  });
  mocks.getThumb.mockResolvedValue("blob:small-cover");
  const view=render(<LazyThumb item={photo} albumCover/>);
  expect(mocks.getThumb).not.toHaveBeenCalled();
  await act(async()=>{callback([{isIntersecting:true}]);});
  const img=view.container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe("blob:small-cover");
  await act(async()=>{img.dispatchEvent(new Event("error"));});
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe(photo.url);
});
