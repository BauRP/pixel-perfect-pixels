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
  for (const item of current) if (candidates.has(item)) present.add(item);
  const paths = new Set<string>();
  for (const item of secured) {
    if (present.has(item) && item.nativeUri && !isProtected(item.id)) paths.add(item.nativeUri);
  }
  return [...paths];
}
