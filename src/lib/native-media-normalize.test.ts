import { describe, it, expect } from "vitest";
import { normalizeNativeMedia, createNativeMediaDeduplicator } from "./native-media-normalize";

describe("Android MediaStore bridge metadata", () => {
  it("preserves a valid content URI and media details", () => {
    expect(normalizeNativeMedia({ uri: "content://media/external/images/media/4",
      name: "shot.jpg", mime: "image/jpeg", relativePath: "DCIM/Camera/",
      size: 231, mtime: 45 })).toEqual({
      uri: "content://media/external/images/media/4",
      name: "shot.jpg", mime: "image/jpeg", relativePath: "DCIM/Camera/",
      size: 231, mtime: 45,
    });
  });
  it("normalizes missing or invalid numeric fields rather than losing an album", () => {
    expect(normalizeNativeMedia({ uri: "content://media/external/file/5", name: "clip.mp4",
      size: -19, mtime: Number.NaN, mime: null, relativePath: undefined })).toEqual({
      uri: "content://media/external/file/5", name: "clip.mp4", size: 0, mtime: 0,
      mime: "", relativePath: "",
    });
  });
  it("rejects only malformed rows while retaining correctly formatted ones", () => {
    for (const row of [null, undefined, {}, "media", 7,
      {uri:"",name:"pic.jpg"}, {uri:"file:///bad",name:"pic.jpg"},
      {uri:"content://media/external/file/5"}, {uri:"content://media/external/file/6",name:""}])
      expect(normalizeNativeMedia(row)).toBeNull();
    expect(normalizeNativeMedia({uri:"content://media/external/file/7",name:"valid.jpg"})).not.toBeNull();
  });
});

describe("public MediaStore row identity", () => {
  it("rejects private providers, invalid IDs and modified URIs", () => {
    for (const uri of ["content://private.app/files/1", "content://media/internal/file/4",
      "content://media/external/file/0", "content://media/external/file/1?x=1",
      "content://media/external/file/1\n", "content://media/external/file/../4"])
      expect(normalizeNativeMedia({uri, name: "photo.jpg"})).toBeNull();
    expect(normalizeNativeMedia({uri: "content://media/external_primary/video/media/12", name: "clip.mp4"})).not.toBeNull();
  });
  it("keeps different provider rows, drops duplicate URI only within one scan", () => {
    const accept = createNativeMediaDeduplicator();
    expect(accept("content://media/external/file/1")).toBe(true);
    expect(accept("content://media/external/file/1")).toBe(false);
    expect(accept("content://media/external/file/2")).toBe(true);
    expect(createNativeMediaDeduplicator()("content://media/external/file/1")).toBe(true);
  });
});

it("rejects contradictory typed collection and MIME while preserving generic and untyped rows",()=>{
  expect(normalizeNativeMedia({uri:"content://media/external/images/media/1",name:"clip.mp4",mime:" VIDEO/MP4 "})).toBeNull();
  expect(normalizeNativeMedia({uri:"content://media/external/video/media/2",name:"photo.jpg",mime:"image/jpeg"})).toBeNull();
  expect(normalizeNativeMedia({uri:"content://media/external/video/media/2",name:"clip.mp4",mime:"application/octet-stream"})).not.toBeNull();
  expect(normalizeNativeMedia({uri:"content://media/external/file/2",name:"photo.jpg",mime:"image/jpeg"})).not.toBeNull();
});

it("preserves valid emoji names and skips malformed Unicode or a filename posing as a path",()=>{
  const row={uri:"content://media/external/file/1",name:"📷.jpg",relativePath:"DCIM/🌅/"};
  expect(normalizeNativeMedia(row)?.relativePath).toBe(row.relativePath);
  for(const bad of [{name:"bad\uD800.jpg"},{relativePath:"DCIM/\uDC00"},{name:"nested/photo.jpg"}])
    expect(normalizeNativeMedia({...row,...bad})).toBeNull();
});

it("deduplicates typed aliases of one MediaStore row but preserves different volumes and IDs",()=>{
  const accept=createNativeMediaDeduplicator();
  expect(accept("content://media/external_primary/file/7")).toBe(true);
  expect(accept("content://media/external_primary/images/media/7")).toBe(false);
  expect(accept("content://media/external_primary/video/media/8")).toBe(true);
  expect(accept("content://media/external_primary/file/8")).toBe(false);
  expect(accept("content://media/external_1234-5678/images/media/7")).toBe(true);
});
