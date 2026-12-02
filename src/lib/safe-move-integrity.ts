import { publicMediaRowKey } from "./native-media-normalize";

/** Before a destructive move, never treat an empty or visibly truncated
 * native read as a verified encrypted copy. MediaStore size 0 means unknown;
 * the existing native write/rollback flow still protects nonempty reads. */
export function isCompleteMediaForSafeMove(expectedBytes: number, actualBytes: number): boolean {
  if (!Number.isSafeInteger(actualBytes) || actualBytes <= 0) return false;
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) return false;
  return expectedBytes === 0 || expectedBytes === actualBytes;
}

/** Recheck the actual secured row just before destructive publication cleanup.
 * A replaced row may have the same ID but a different source/authorization.
 * Never delete a row that disappeared, changed, or became protected during
 * encryption. Keeping both copies is safer than deleting an uncertain source. */
export function currentSecuredNativePaths<T extends {id:string; nativeUri?:string}>(
  secured: readonly T[], current: Iterable<T>, isProtected: (id:string)=>boolean,
): string[] {
  const candidates = new Set(secured);
  const present = new Set<T>();
  const byPath = new Map<string,T>();
  const byId = new Map<string,T>();
  const ambiguousPaths = new Set<string>();
  const ambiguousIds = new Set<string>();
  // A repeated reference is harmless; distinct records claiming the same
  // source path or selection ID cannot authorize deleting that source.
  const index = (item:T) => {
    const previousId = byId.get(item.id);
    if (previousId && previousId !== item) ambiguousIds.add(item.id);
    else byId.set(item.id,item);
    if (!item.nativeUri) return;
    const pathKey = publicMediaRowKey(item.nativeUri) ?? item.nativeUri;
    const previousPath = byPath.get(pathKey);
    if (previousPath && previousPath !== item) ambiguousPaths.add(pathKey);
    else byPath.set(pathKey,item);
  };
  for (const item of secured) index(item);
  for (const item of current) {
    index(item);
    if (candidates.has(item)) present.add(item);
  }
  const paths = new Set<string>();
  for (const item of secured) {
    if (present.has(item) && item.nativeUri && !ambiguousPaths.has(publicMediaRowKey(item.nativeUri) ?? item.nativeUri) &&
        !ambiguousIds.has(item.id) && !isProtected(item.id)) paths.add(item.nativeUri);
  }
  return [...paths];
}
