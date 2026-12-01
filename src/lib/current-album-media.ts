/** Resolve a requested set against the current authorized album snapshot.
 * Never silently substitute an item with a newer version or share a subset.
 * Preserve requested order; duplicates represent the same selected item. */
export function currentAlbumMedia<T extends { id: string }>(
  items: readonly T[] | undefined, ids: readonly string[],
): T[] | null {
  if (!items || ids.length === 0) return null;
  const byId = new Map(items.map(item => [item.id, item]));
  const selected: T[] = [];
  for (const id of new Set(ids)) {
    const item = byId.get(id);
    if (!item) return null;
    selected.push(item);
  }
  return selected;
}

/** Resolve the requested objects, optionally refusing an identity replacement
 * even when a provider reused the same ID, size and timestamp. */
export function currentAlbumSelection<T extends {id:string}>(
  items: readonly T[] | undefined, requested: readonly T[], requireSameObject: boolean,
): T[] | null {
  const selected = currentAlbumMedia(items, requested.map(item=>item.id));
  if (!selected || !requireSameObject) return selected;
  const expected = new Map(requested.map(item=>[item.id,item]));
  return selected.every(item=>expected.get(item.id)===item) ? selected : null;
}
