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
