import { describe, it, expect } from "vitest";
import { persistentPhotoFlagKey } from "./photo-flag-key";

describe("permanent media identity for protected photos", () => {
  it("keeps a media row stable across file size and modified time changes", () => {
    expect(persistentPhotoFlagKey("content://media/external/file/120:100:500"))
      .toBe(persistentPhotoFlagKey("content://media/external/file/120:101:900"));
    expect(persistentPhotoFlagKey("content://media/external_primary/images/media/99:100:500"))
      .toBe("native:content://media/external_primary/file/99");
  });
  it("does not change browser IDs, private URIs, or malformed MediaStore IDs", () => {
    for (const id of ["Pictures/family.jpg:100:500",
      "content://evil/file/123:20:40",
      "content://media/external/file/0:20:40",
      "content://media/external/file/6:abc:40"])
      expect(persistentPhotoFlagKey(id)).toBe(id);
  });
});

it("keeps existing native flag keys equivalent across typed aliases and volumes separate",()=>{
  const file="native:content://media/external_primary/file/17";
  for(const id of ["content://media/external_primary/images/media/17:100:50","native:content://media/external_primary/video/media/17",file])
    expect(persistentPhotoFlagKey(id)).toBe(file);
  expect(persistentPhotoFlagKey("native:content://media/external_ABCD-1234/images/media/17")).not.toBe(file);
  for(const id of ["native:content://private/files/17","native:content://media/external/file/17?x=1","content://media/external/file/17:1:2\n"])
    expect(persistentPhotoFlagKey(id)).toBe(id);
});
