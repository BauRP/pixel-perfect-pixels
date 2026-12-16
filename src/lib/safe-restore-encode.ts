/** Convert a decrypted Safe Blob to the existing native base64 protocol
 * without allocating an extra full-size Uint8Array and binary string.
 * This does NOT change the AES storage format or log any private bytes.
 */
export function encodeSlice(blob: Blob, assertCurrent: () => void): Promise<string> {
  return new Promise((resolve, reject) => {
    assertCurrent();
    const reader = new FileReader();
    const check = () => {
      try {
        assertCurrent();
        return true;
      } catch (error) {
        reject(error);
        if (reader.readyState === FileReader.LOADING) reader.abort();
        return false;
      }
    };
    reader.onprogress = () => {
      check();
    };
    reader.onload = () => {
      if (!check()) return;
      const result = reader.result;
      if (typeof result !== "string" || !/^data:[^,]*;base64,/i.test(result)) {
        reject(new Error("Safe restore encoding failed"));
      } else {
        resolve(result.slice(result.indexOf(",") + 1));
      }
    };
    reader.onerror = () => reject(new Error("Safe restore encoding failed"));
    reader.onabort = () => reject(new Error("Safe restore encoding cancelled"));
    try {
      reader.readAsDataURL(blob);
    } catch (error) {
      reject(error);
    }
  });
}

// Multiples of three keep all intermediate base64 chunks unpadded.
// FileReader no longer produces a single full-size data URL for a large
// decrypted video. The bridge still requires the final joined base64.
const RESTORE_SLICE_BYTES = 3 * 1024 * 1024;

export async function encodeSafeRestoreBlob(
  blob: Blob,
  assertCurrent: () => void = () => {},
): Promise<string> {
  assertCurrent();
  if (blob.size <= RESTORE_SLICE_BYTES) return encodeSlice(blob, assertCurrent);
  const parts: string[] = [];
  try {
    for (let offset = 0; offset < blob.size; offset += RESTORE_SLICE_BYTES) {
      assertCurrent();
      const slice = blob.slice(
        offset,
        Math.min(blob.size, offset + RESTORE_SLICE_BYTES),
        blob.type,
      );
      const encoded = await encodeSlice(slice, assertCurrent);
      // No malformed or truncated FileReader result may become a restore.
      if (encoded.length !== Math.ceil(slice.size / 3) * 4)
        throw new Error("Safe restore encoding failed");
      parts.push(encoded);
    }
    assertCurrent();
    return parts.join("");
  } finally {
    parts.length = 0;
  }
}
