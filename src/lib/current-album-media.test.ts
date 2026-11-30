import { describe, expect, it } from "vitest";
import { currentAlbumMedia } from "./current-album-media";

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
