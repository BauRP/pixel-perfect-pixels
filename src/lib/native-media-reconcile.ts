import type { ScannedAlbum, ScannedItem } from "./device-scan";

// Retain only precisely unchanged native rows. Never copy stale metadata or
// retain rows missing from the newly authorized MediaStore result.
function sameMedia(a: ScannedItem, b: ScannedItem): boolean {
  return a.id === b.id && a.nativeUri === b.nativeUri && a.path === b.path &&
    a.name === b.name && a.kind === b.kind && a.mtime === b.mtime &&
    a.size === b.size && a.nativeMime === b.nativeMime && a.url === b.url;
}

export function reconcileNativeAlbums(
  previous: ScannedAlbum[], incoming: ScannedAlbum[],
): ScannedAlbum[] {
  const byAlbum = new Map(previous.map(album => [album.id, album]));
  const byItem = new Map<string, ScannedItem>();
  for (const album of previous)
    for (const item of album.items) byItem.set(item.id, item);

  const next = incoming.map(album => {
    const old = byAlbum.get(album.id);
    const items = album.items.map(item => {
      const candidate = byItem.get(item.id);
      return candidate && sameMedia(candidate, item) ? candidate : item;
    });
    if (old && old.name === album.name && old.items.length === items.length &&
        items.every((item, index) => item === old.items[index])) return old;
    return { ...album, items };
  });
  return next.length === previous.length &&
    next.every((album, index) => album === previous[index]) ? previous : next;
}
