import { describe, expect, it } from "vitest";
import { currentAlbumMedia, currentAlbumSelection, currentWholeAlbum } from "./current-album-media";

describe("current authorized album media", () => {
  const first = { id: "uri:10:1", name: "first.jpg" };
  const second = { id: "uri2:20:1", name: "second.jpg" };
  it("returns the current objects in exactly the requested order", () => {
    expect(currentAlbumMedia([first, second], [second.id, first.id, second.id])).toEqual([second, first]);
    expect(currentAlbumMedia([first, second], [first.id])?.[0]).toBe(first);
  });
  it("never shares a subset after permission or selection changes", () => {
    expect(currentAlbumMedia([first], [first.id, second.id])).toBeNull();
    expect(currentAlbumMedia(undefined, [first.id])).toBeNull();
    expect(currentAlbumMedia([first], [])).toBeNull();
  });
  it("does not substitute a changed file version for the selected original", () => {
    expect(currentAlbumMedia([{ ...first, id: "uri:10:2" }], [first.id])).toBeNull();
  });
});

it("rejects same-ID native replacements rather than sharing or deleting an unseen row", () => {
  const original = {id:"same",name:"old.jpg"};
  const replacement = {...original,name:"new.jpg"};
  const other = {id:"other",name:"other.jpg"};
  expect(currentAlbumSelection([original,other],[other,original],true)).toEqual([other,original]);
  expect(currentAlbumSelection([replacement,other],[original,other],true)).toBeNull();
  expect(currentAlbumSelection([replacement],[original],false)).toEqual([replacement]);
});

it("rejects ambiguous selected IDs without blocking unrelated items or identical references",()=>{
  const a={id:"a",name:"old.jpg"}, replacement={id:"a",name:"new.jpg"}, b={id:"b",name:"other.jpg"};
  expect(currentAlbumMedia([a,replacement,b],["a","b"])).toBeNull();
  expect(currentAlbumMedia([a,replacement,b],["b"])).toEqual([b]);
  expect(currentAlbumMedia([a,a,b],["a","a"])).toEqual([a]);
  expect(currentAlbumSelection([replacement],[a,replacement],true)).toBeNull();
});


it("refuses an album share if rows appeared, vanished or changed identity",()=>{
  const a={id:"a"},b={id:"b"},c={id:"c"};
  expect(currentWholeAlbum([a,b],[b,a],true)).toEqual([b,a]);
  expect(currentWholeAlbum([a,b,c],[a,b],true)).toBeNull();
  expect(currentWholeAlbum([a],[a,b],true)).toBeNull();
  expect(currentWholeAlbum([a,c],[a,b],true)).toBeNull();
  expect(currentWholeAlbum([{...a},b],[a,b],true)).toBeNull();
  expect(currentWholeAlbum([a,a],[a,a],true)).toBeNull();
});
