import { describe, expect, it } from "vitest";
import { partitionDeletableMedia, createMediaDeleteBatchGuard } from "./media-delete-protection";

describe("protected public media deletion policy", () => {
  const rows = [
    { id: "photo-protected", path: "content://media/external/images/media/1" },
    { id: "normal", path: "content://media/external/images/media/2" },
    { id: "another-protected", path: "content://media/external/images/media/3" },
  ];
  const protectedIds = new Set(["photo-protected", "another-protected"]);
  const partition = () => partitionDeletableMedia(rows, id => protectedIds.has(id));

  it("sends only unprotected media for deletion without changing input", () => {
    const { allowed, protectedItems } = partition();
    expect(allowed.map(item => item.id)).toEqual(["normal"]);
    expect(protectedItems.map(item => item.id)).toEqual(["photo-protected", "another-protected"]);
    expect(rows).toHaveLength(3);
  });
  it("prevents transferring protected originals into Safe while allowing unprotected selection", () => {
    const result = partitionDeletableMedia(rows, id => protectedIds.has(id));
    expect(result.allowed.map(x => x.id)).toEqual(["normal"]);
    expect(result.protectedItems.map(x => x.id)).toEqual(["photo-protected", "another-protected"]);
    // The original selection remains available to the gallery.
    expect(rows.map(x => x.id)).toEqual(["photo-protected", "normal", "another-protected"]);
  });

  it("prevents deleting an album when every selected photo is protected", () => {
    const result = partitionDeletableMedia(rows.slice(0, 1), id => protectedIds.has(id));
    expect(result.allowed).toEqual([]);
    expect(result.protectedItems).toHaveLength(1);
  });
  it("preserves ordinary deletion when nothing is protected", () => {
    const result = partitionDeletableMedia(rows, () => false);
    expect(result.allowed).toEqual(rows);
    expect(result.protectedItems).toEqual([]);
  });
});

it("revalidates each deletion batch against current objects and protection without ambiguous paths",()=>{
  const a={id:"a",path:"DCIM/a.jpg",nativeUri:"content://media/external/file/1"};
  const b={id:"b",path:"DCIM/b.jpg",nativeUri:"content://media/external/file/2"};
  let current=[a,b], readable=true, protectedId="";
  const guard=createMediaDeleteBatchGuard([a,b],()=>current,()=>readable,id=>id===protectedId);
  expect(guard([a.nativeUri])).toBe(true);
  protectedId="b";
  expect(guard([b.nativeUri])).toBe(false);
  protectedId="";
  current=[a,{...b}];
  expect(guard([b.nativeUri])).toBe(false);
  expect(guard([a.nativeUri])).toBe(true);
  readable=false;
  expect(guard([a.nativeUri])).toBe(false);
  const conflict={...a,id:"other"};
  const ambiguous=createMediaDeleteBatchGuard([a,conflict],()=>[a,conflict],()=>true,()=>false);
  expect(ambiguous([a.nativeUri])).toBe(false);
  expect(ambiguous([b.nativeUri])).toBe(false);
});

it("rejects a live conflicting MediaStore alias before deleting the selected original",()=>{
  const a={id:"a",path:"DCIM/a.jpg",nativeUri:"content://media/external_primary/file/7"};
  const b={...a,id:"b",nativeUri:"content://media/external_primary/images/media/7"};
  const card={...a,id:"card",nativeUri:"content://media/external_ABCD-1234/file/7"};
  let snapshot=[a,card];
  const guard=createMediaDeleteBatchGuard([a],()=>snapshot,()=>true,()=>false);
  expect(guard([a.nativeUri])).toBe(true);
  snapshot=[a,b,card];
  expect(guard([a.nativeUri])).toBe(false);
  snapshot=[a,a,card];
  expect(guard([a.nativeUri])).toBe(true);
});
