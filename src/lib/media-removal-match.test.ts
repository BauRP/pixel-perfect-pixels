import { describe, expect, it } from "vitest";
import { createRemovalMatcher } from "./media-removal-match";

describe("media removal on large gallery/Safe batches", () => {
  it("matches original content URIs exactly, not another image with the same name", () => {
    const match = createRemovalMatcher(["content://media/external/images/media/101"]);
    expect(match({ path: "DCIM/Camera/a.jpg", nativeUri: "content://media/external/images/media/101" })).toBe(true);
    expect(match({ path: "DCIM/Camera/a.jpg", nativeUri: "content://media/external/images/media/102" })).toBe(false);
    expect(match({ path: "DCIM/Camera/a.jpg", nativeUri: "content://media/external/images/media/1010" })).toBe(false);
    expect(match({ path: "images/media/101", nativeUri: "content://media/external/file/202" })).toBe(false);
  });

  it("retains legacy absolute-to-relative folder path and file URI behavior", () => {
    const match = createRemovalMatcher(["file:///storage/emulated/0/DCIM/Camera/a.jpg"]);
    expect(match({ path: "DCIM/Camera/a.jpg" })).toBe(true);
    expect(match({ path: "/storage/emulated/0/DCIM/Camera/a.jpg" })).toBe(true);
    expect(match({ path: "Pictures/Camera/a.jpg" })).toBe(false);
    expect(match({ path: "DCIM/Camera/a.jpg.bak" })).toBe(false);
    expect(match({ path: "DCIM/Camera/a.jp" })).toBe(false);
  });

  it("does not accidentally match paths that merely share a name prefix", () => {
    const match = createRemovalMatcher(["/storage/DCIM/Screenshots/photo.jpg"]);
    expect(match({ path: "DCIM/Screenshots/photo.jpg" })).toBe(true);
    expect(match({ path: "DCIM/Screenshots/photo.jpg2" })).toBe(false);
    expect(match({ path: "Other/Screenshots/photo.jpg" })).toBe(false);
    expect(match({ path: "DCIM/Screenshots/photo.jpg", nativeUri: "content://unrelated" })).toBe(true);
  });

  it("scales across a large delete batch without changing matched files", () => {
    const deleted = Array.from({ length: 3000 }, (_, i) =>
      `/storage/emulated/0/DCIM/Camera/photo-${i}.jpg`);
    const match = createRemovalMatcher(deleted);
    for (let i = 0; i < 3000; i++) {
      expect(match({ path: `DCIM/Camera/photo-${i}.jpg` })).toBe(true);
      expect(match({ path: `DCIM/Camera/photo-${i}.jpg.old` })).toBe(false);
    }
    expect(createRemovalMatcher([])({ path: "DCIM/Camera/photo-1.jpg" })).toBe(false);
  });
});

describe("removal receipts preserve unrelated gallery media", () => {
  it("does not match every browser item from an empty receipt", () => {
    expect(createRemovalMatcher(["", "file://"])({path:"DCIM/a.jpg"})).toBe(false);
  });
  it("never removes another folder's same-named file by a bare suffix", () => {
    const removed = createRemovalMatcher(["/storage/emulated/0/DCIM/Camera/a.jpg"]);
    expect(removed({path:"a.jpg"})).toBe(false);
    expect(removed({path:"Pictures/a.jpg"})).toBe(false);
    expect(removed({path:"DCIM/Camera/a.jpg"})).toBe(true);
  });
});

it("does not hide a distinct MediaStore row on another volume after a legacy deletion",()=>{
  const internal={path:"DCIM/Camera/a.jpg",nativeUri:"content://media/external_primary/file/7"};
  const card={path:"DCIM/Camera/a.jpg",nativeUri:"content://media/external_ABCD-1234/file/7"};
  const legacy=createRemovalMatcher(["/storage/emulated/0/DCIM/Camera/a.jpg"]);
  expect(legacy(internal)).toBe(false);
  expect(legacy(card)).toBe(false);
  const scoped=createRemovalMatcher([internal.nativeUri]);
  expect(scoped(internal)).toBe(true);
  expect(scoped(card)).toBe(false);
});

it("removes a confirmed public row from the display even if a rescan changed its URI alias",()=>{
  const match=createRemovalMatcher(["content://media/external_primary/images/media/7"]);
  expect(match({path:"DCIM/a.jpg",nativeUri:"content://media/external_primary/file/7"})).toBe(true);
  expect(match({path:"DCIM/a.jpg",nativeUri:"content://media/external_ABCD-1234/file/7"})).toBe(false);
  expect(match({path:"DCIM/a.jpg",nativeUri:"content://media/external_primary/file/70"})).toBe(false);
});
