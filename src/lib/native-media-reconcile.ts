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

/** Large native rescans must not freeze the WebView while comparing two
 * complete libraries. Keep the same object/album identity semantics as the
 * synchronous helper, without publishing a partially reconciled index. */
export async function reconcileNativeAlbumsInBatches(
  previous: ScannedAlbum[], incoming: ScannedAlbum[],
  assertCurrent: () => void, batchSize = 2048,
): Promise<ScannedAlbum[]> {
  const size = Number.isFinite(batchSize) ? Math.max(1, Math.floor(batchSize)) : 2048;
  const byAlbum = new Map<string, ScannedAlbum>();
  const byItem = new Map<string, ScannedItem>();
  let processed = 0;
  const checkpoint = async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    assertCurrent();
  };
  assertCurrent();
  for (const album of previous) {
    byAlbum.set(album.id, album);
    if (++processed % size === 0) await checkpoint();
    for (const item of album.items) {
      byItem.set(item.id, item);
      if (++processed % size === 0) await checkpoint();
    }
  }
  const next: ScannedAlbum[] = [];
  for (const album of incoming) {
    const old = byAlbum.get(album.id);
    const items: ScannedItem[] = [];
    let unchanged = !!old && old.name === album.name && old.items.length === album.items.length;
    if (++processed % size === 0) await checkpoint();
    for (const item of album.items) {
      const candidate = byItem.get(item.id);
      const retained = candidate && sameMedia(candidate,item) ? candidate : item;
      if (unchanged && old!.items[items.length] !== retained) unchanged = false;
      items.push(retained);
      if (++processed % size === 0) await checkpoint();
    }
    next.push(unchanged ? old! : {...album,items});
  }
  assertCurrent();
  return next.length === previous.length &&
    next.every((album,index) => album === previous[index]) ? previous : next;
}
