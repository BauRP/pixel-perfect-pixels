import type { ScannedItem } from "./device-scan";
import { currentAlbumSelection } from "./current-album-media";
import { publicMediaRowKey } from "./native-media-normalize";

/** Never pass a photo marked 'protected from deletion' to public MediaStore
 * deletion, including when the user selects protected and ordinary media
 * together. Keep the original items and selection IDs unchanged. */
export function partitionDeletableMedia<T extends Pick<ScannedItem, "id">>(
  items: readonly T[],
  isProtected: (id: string) => boolean,
): { allowed: T[]; protectedItems: T[] } {
  const allowed: T[] = [];
  const protectedItems: T[] = [];
  for (const item of items) {
    if (isProtected(item.id)) protectedItems.push(item);
    else allowed.push(item);
  }
  return { allowed, protectedItems };
}

/** Index the original selection once for large Android confirmation batches.
 * Each batch still requires the exact current authorized objects and freshly
 * checked protection flags. Ambiguous source paths never authorize deletion. */
export function createMediaDeleteBatchGuard<T extends {id:string;path:string;nativeUri?:string}>(
  selected: readonly T[],
  readCurrent: () => readonly T[] | undefined,
  refreshProtection: () => boolean,
  isProtected: (id:string) => boolean,
): (batch: readonly string[]) => boolean {
  const byPath = new Map<string,T>();
  const ambiguous = new Set<string>();
  for (const item of selected) {
    const path = item.nativeUri ?? item.path;
    const prior = byPath.get(path);
    if (prior && prior !== item) ambiguous.add(path);
    else byPath.set(path,item);
  }
  return batch => {
    if (!refreshProtection() || batch.length === 0) return false;
    const requested: T[] = [];
    for (const path of batch) {
      const item = byPath.get(path);
      if (!item || ambiguous.has(path)) return false;
      requested.push(item);
    }
    const snapshot = readCurrent();
    const current = currentAlbumSelection(snapshot,requested,true);
    if (!current || !snapshot || current.some(item=>isProtected(item.id))) return false;
    const selectedRows = new Map<string,T>();
    for (const item of current) {
      const key = publicMediaRowKey(item.nativeUri ?? item.path);
      if (!key) continue;
      const previous = selectedRows.get(key);
      if (previous && previous !== item) return false;
      selectedRows.set(key,item);
    }
    // A second live object claiming the same public provider row can
    // invalidate the original selection even when its visible ID differs.
    for (const item of snapshot) {
      const key = publicMediaRowKey(item.nativeUri ?? item.path);
      const selected = key && selectedRows.get(key);
      if (selected && selected !== item) return false;
    }
    return true;
  };
}
