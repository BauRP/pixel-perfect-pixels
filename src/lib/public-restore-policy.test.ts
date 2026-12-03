import { describe, expect, it } from "vitest";
import { isPublishedMediaDestination, originalPublicRelativeDirectory } from "./public-restore-policy";

describe("Safe restored file publication receipts", () => {
  it("allows real public external MediaStore URIs and legacy public paths", () => {
    for (const path of [
      "content://media/external/images/media/44",
      "content://media/external_primary/video/media/20",
      "/storage/emulated/0/DCIM/photo.jpg",
      "/sdcard/Pictures/p.jpg",
      "/mnt/sdcard/Movies/v.mp4",
    ]) expect(isPublishedMediaDestination(path)).toBe(true);
  });
  it("does not permit removing encrypted originals for private or spoofed paths", () => {
    for (const path of [
      "content://media/internal/images/media/3",
      "content://media/external/images/media/0",
      "content://media/external/images/media/3?x=1",
      "/storage/emulated/0/Android/data/app/file",
      "/storage/emulated/0/Android/obb/secret",
      "/storage/emulated/0/android/DATA/app/file",
      "/storage/emulated/0/ANDROID/OBB/app/file",
      "/storage/emulated/0/../data/secret",
      "/storage/emulated/0/DCIM\\secret",
      "/data/data/private",
      "file:///storage/emulated/0/DCIM/a.jpg",
      "/storage/emulated/0/DCIM/",
      "",
    ]) expect(isPublishedMediaDestination(path)).toBe(false);
  });
});


it("rejects volume roots and incomplete legacy paths while retaining OEM storage aliases",()=>{
  for(const path of ["/storage/emulated","/storage/emulated/0","/storage/emulated/0/DCIM",
    "/storage/emulated/legacy/DCIM/a.jpg","/storage/1234-5678","/storage/1234-5678/Pictures",
    "/sdcard/Pictures","/mnt/sdcard/Movies","/storage/self/primary","/sdcard/ /a.jpg"])
    expect(isPublishedMediaDestination(path)).toBe(false);
  for(const path of ["/storage/1234-5678/DCIM/a.jpg","/storage/sdcard0/Pictures/a",
    "/storage/self/primary/DCIM/a.jpg","/storage/emulated/10/Movies/clip.mp4"])
    expect(isPublishedMediaDestination(path)).toBe(true);
});


describe("original Safe restore album", () => {
  it("preserves relative album names even when they contain Android mount words", () => {
    for (const folder of ["Pictures/storage/family", "DCIM/sdcard/Camera",
      "Pictures/emulated/0/Семья", "Movies/旅行📷"]) {
      expect(originalPublicRelativeDirectory(folder + "/photo.jpg", "image/jpeg")).toBe(folder);
    }
  });
  it("handles the exact legacy root prefixes, including self/primary", () => {
    for (const root of ["/storage/emulated/0", "/storage/emulated/10",
      "/storage/self/primary", "/storage/ABCD-1234", "/sdcard", "/mnt/sdcard"]) {
      expect(originalPublicRelativeDirectory(root + "/DCIM/Camera/a.jpg", "image/jpeg")).toBe("DCIM/Camera");
      expect(originalPublicRelativeDirectory(root + "/a.mp4", "video/mp4")).toBe("Movies");
    }
  });
  it("uses the media-kind fallback for unavailable historical album information", () => {
    for (const path of [undefined, "", "a.mp4", "content://media/external/video/media/3",
      "/data/private/a.mp4", "/storage/self/unknown/a.mp4", "/storage/emulated/legacy/a.mp4"]) {
      expect(originalPublicRelativeDirectory(path, "VIDEO/MP4")).toBe("Movies");
    }
  });
  it("refuses unsafe relative and recognized legacy destinations before writing", () => {
    for (const path of ["Pictures/../private/a.jpg", "Pictures//Camera/a.jpg",
      "Android/DATA/app/a.jpg", "/storage/emulated/0/Android/obb/app/a.jpg",
      "/sdcard/DCIM\\private/a.jpg", "Pictures/\x00bad/a.jpg", "Pictures/C:/a.jpg"]) {
      expect(() => originalPublicRelativeDirectory(path, "image/jpeg")).toThrow("Unsafe");
    }
  });
});
