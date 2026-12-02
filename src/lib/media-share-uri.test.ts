import { describe, expect, it } from "vitest";
import { albumShareMime, mediaUriForSharing, nativeShareUrisForItems } from "./media-share-uri";

describe("native Android album sharing", () => {
  it("converts MediaStore.Files IDs to public image/video content URI", () => {
    expect(mediaUriForSharing("content://media/external/file/123", "image"))
      .toBe("content://media/external/images/media/123");
    expect(mediaUriForSharing("content://media/external/file/234", "video"))
      .toBe("content://media/external/video/media/234");
    expect(mediaUriForSharing("content://media/external_primary/file/345", "image"))
      .toBe("content://media/external_primary/images/media/345");
  });
  it("keeps existing valid photo/video URIs unchanged", () => {
    expect(mediaUriForSharing("content://media/external/images/media/41", "image"))
      .toBe("content://media/external/images/media/41");
    expect(mediaUriForSharing("content://media/external/video/media/42", "video"))
      .toBe("content://media/external/video/media/42");
  });
  it("rejects private, mismatched, malformed or query-modified URIs", () => {
    for (const uri of [
      "content://private.app/files/5", "content://media/internal/file/11",
      "content://media/external/file/0", "content://media/external/file/1?x=1",
      "content://media/external/file/../3", "file:///storage/emulated/0/Camera.jpg",
      "content://media/external/video/media/45",
    ]) expect(mediaUriForSharing(uri, "image")).toBeNull();
    expect(mediaUriForSharing("content://media/external/images/media/45", "video"))
      .toBeNull();
  });
  it("selects chooser MIME from the entire album, never only the first file", () => {
    const image = { kind: "image" as const };
    const video = { kind: "video" as const };
    expect(albumShareMime([])).toBe("*/*");
    expect(albumShareMime([image, image])).toBe("image/*");
    expect(albumShareMime([video, video])).toBe("video/*");
    expect(albumShareMime([image, video, image])).toBe("*/*");
  });
});

describe("exact native selected-files share", () => {
  const image = {kind:"image" as const,nativeUri:"content://media/external/file/18"};
  const video = {kind:"video" as const,nativeUri:"content://media/external/file/19"};
  it("shares every selected image/video in the original order", () => {
    expect(nativeShareUrisForItems([video,image])).toEqual([
      "content://media/external/video/media/19",
      "content://media/external/images/media/18",
    ]);
  });
  it("rejects a partial, private, empty or overlarge selection without leaking any URI", () => {
    expect(nativeShareUrisForItems([])).toBeNull();
    expect(nativeShareUrisForItems([image,{kind:"image"}])).toBeNull();
    expect(nativeShareUrisForItems([image,{kind:"video",nativeUri:"content://private/1"}])).toBeNull();
    expect(nativeShareUrisForItems(Array.from({length:1001},(_,i)=>({
      kind:"image",nativeUri:"content://media/external/file/"+(i+1),
    })))).toBeNull();
  });
});

it("does not send the same public row twice and rejects control characters", () => {
  expect(nativeShareUrisForItems([
    {kind:"image",nativeUri:"content://media/external/file/8"},
    {kind:"image",nativeUri:"content://media/external/images/media/8"},
    {kind:"video",nativeUri:"content://media/external/file/9"},
  ])).toEqual(["content://media/external/images/media/8","content://media/external/video/media/9"]);
  expect(mediaUriForSharing("content://media/external/file/8\n","image")).toBeNull();
});

it("rejects contradictory aliases of one row without conflating different storage volumes",()=>{
  const image={kind:"image" as const,nativeUri:"content://media/external_primary/images/media/17"};
  const video={kind:"video" as const,nativeUri:"content://media/external_primary/video/media/17"};
  expect(nativeShareUrisForItems([image,video])).toBeNull();
  expect(nativeShareUrisForItems([image,{...video,nativeUri:"content://media/external_ABCD-1234/video/media/17"}])).toEqual([image.nativeUri,"content://media/external_ABCD-1234/video/media/17"]);
});


it("applies the album selection limit to unique typed grants, not repeated rows",()=>{
  const items=Array.from({length:1000},(_,i)=>({kind:"image" as const,nativeUri:"content://media/external/file/"+(i+1)}));
  expect(nativeShareUrisForItems([items[0],...items,items[999]])).toEqual(items.map((_,i)=>"content://media/external/images/media/"+(i+1)));
  expect(nativeShareUrisForItems([...items,{kind:"image",nativeUri:"content://media/external/file/1001"}])).toBeNull();
});
