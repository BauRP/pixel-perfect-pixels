/** Conservative preflight for encrypted Safe imports on a shared disk.
 * Unknown space is handled by the ordinary filesystem error/rollback path.
 * Files are still individually encrypted, and originals are never touched
 * by this guard. The reserve covers AES-GCM overhead and metadata writes. */
export function safeImportHasSpace(freeBytes: number | null, fileSizes: readonly number[]): boolean {
  if (fileSizes.some(size => !Number.isSafeInteger(size) || size < 0)) return false;
  if (fileSizes.length === 0 || freeBytes === null) return true;
  if (!Number.isSafeInteger(freeBytes) || freeBytes < 0) return true;
  const RESERVE_BYTES = 1024 * 1024;
  const PER_FILE_OVERHEAD_BYTES = 4096;
  let required = RESERVE_BYTES;
  for (const size of fileSizes) {
    // The native private file stores UTF-8 Base64 ciphertext. AES-GCM
    // adds a 16-byte authentication tag before the 4:3 expansion.
    const cipherBytes = size + 16;
    const encodedBytes = Math.ceil(cipherBytes / 3) * 4;
    if (!Number.isSafeInteger(cipherBytes) || !Number.isSafeInteger(encodedBytes)) return false;
    required += encodedBytes + PER_FILE_OVERHEAD_BYTES;
    if (!Number.isSafeInteger(required)) return false;
    if (required > freeBytes) return false;
  }
  return true;
}
