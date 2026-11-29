/** Before a destructive move, never treat an empty or visibly truncated
 * native read as a verified encrypted copy. MediaStore size 0 means unknown;
 * the existing native write/rollback flow still protects nonempty reads. */
export function isCompleteMediaForSafeMove(expectedBytes: number, actualBytes: number): boolean {
  if (!Number.isSafeInteger(actualBytes) || actualBytes <= 0) return false;
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) return false;
  return expectedBytes === 0 || expectedBytes === actualBytes;
}
