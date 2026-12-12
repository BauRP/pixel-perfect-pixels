function prepareBase64Decode(data: string, batchChars: number, expectedBytes?: number) {
  // Browser atob() ignores HTML ASCII whitespace. Preserve that behavior
  // without allocating an additional copy for normal compact base64.
  const source = /[\t\n\f\r ]/.test(data)
    ? data.replace(/[\t\n\f\r ]/g, "")
    : data;
  const chars = Number.isFinite(batchChars)
    ? Math.max(4, Math.floor(batchChars / 4) * 4)
    : 256 * 1024;
  const padding = source.endsWith("==") ? 2 : source.endsWith("=") ? 1 : 0;
  // Independently valid padded chunks are NOT necessarily a valid whole
  // base64 payload. Reject an interior terminator before allocating bytes.
  const firstPadding = source.indexOf("=");
  if (source.length % 4 === 1 ||
      (firstPadding !== -1 && (source.length % 4 !== 0 ||
       firstPadding !== source.length - padding)))
    throw new Error("Invalid base64 padding");
  const length = Math.max(0, Math.floor(source.length * 3 / 4) - padding);
  // For destructive Safe moves, refuse a known mismatched source before
  // allocating or decoding its full byte buffer. Keep ordinary preview
  // reads and the original base64 compatibility behavior unchanged.
  if (expectedBytes !== undefined && length !== expectedBytes)
    throw new Error("Media changed or incomplete read");
  return {source, chars, length};
}

/**
 * Decode Capacitor Filesystem.readFile() base64 without materializing a
 * second, full-media binary string. This does NOT make the native bridge
 * streaming: Capacitor still returns one base64 string, and File still
 * needs the complete byte buffer. It does lower peak JS duplication and
 * yields to touch/paint between bounded chunks for large photos/videos.
 */
export async function decodeBase64InBatches(
  data: string,
  batchChars = 256 * 1024,
  assertCurrent: () => void = () => {},
  expectedBytes?: number,
): Promise<Uint8Array> {
  assertCurrent();
  const {source, chars, length} = prepareBase64Decode(data, batchChars, expectedBytes);
  const output = new Uint8Array(length);
  let offset = 0;
  try {
    for (let start = 0; start < source.length; start += chars) {
      // Every complete batch has a base64 quadruplet boundary. The final
      // batch may end with one/two padding marks or omit padding entirely.
      if (start > 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
      assertCurrent();
      const piece = atob(source.slice(start, start + chars));
      for (let i = 0; i < piece.length; i++) output[offset++] = piece.charCodeAt(i);
    }
    assertCurrent();
    return output.subarray(0, offset);
  } catch (error) {
    // This buffer may contain private source media. On cancellation or a
    // broken later chunk, retire only the bytes actually decoded so far.
    output.fill(0, 0, offset);
    throw error;
  }
}

/**
 * Build a Blob from bounded byte snapshots rather than allocating a second
 * whole-file Uint8Array before File construction. Browser Blob storage is
 * implementation-defined; this removes the full contiguous JS allocation,
 * not the full native base64 response. No plaintext temporary file is made.
 */
export async function decodeBase64BlobInBatches(
  data: string,
  batchChars = 256 * 1024,
  assertCurrent: () => void = () => {},
  expectedBytes?: number,
): Promise<Blob> {
  assertCurrent();
  const {source, chars, length} = prepareBase64Decode(data, batchChars, expectedBytes);
  const parts: Blob[] = [];
  let count = 0;
  try {
    for (let start = 0; start < source.length; start += chars) {
      if (start > 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
      assertCurrent();
      const piece = atob(source.slice(start, start + chars));
      const bytes = new Uint8Array(piece.length);
      try {
        for (let i = 0; i < piece.length; i++) bytes[i] = piece.charCodeAt(i);
        // Blob snapshots the mutable byte array before we clear it.
        parts.push(new Blob([bytes]));
        count += bytes.length;
      } finally { bytes.fill(0); }
    }
    assertCurrent();
    if (count !== length) throw new Error("Invalid decoded media length");
    return new Blob(parts);
  } finally {
    // Failed/cancelled decoding publishes no Blob; release all references.
    parts.length = 0;
  }
}

/**
 * Encode large encrypted media without a single long btoa() call or a
 * second full-size binary-string allocation. Every complete chunk is a
 * multiple of 3 bytes, so concatenation preserves the exact Base64 format
 * already stored in existing Safe vaults.
 */
export async function encodeBase64InBatches(
  bytes: ArrayBuffer | Uint8Array,
  batchBytes = 192 * 1024,
  assertCurrent: () => void = () => {},
): Promise<string> {
  assertCurrent();
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const size = Number.isFinite(batchBytes)
    ? Math.max(3, Math.floor(batchBytes / 3) * 3)
    : 192 * 1024;
  const parts: string[] = [];
  for (let start = 0; start < input.length; start += size) {
    if (start > 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    assertCurrent();
    const end = Math.min(input.length, start + size);
    let binary = "";
    // Spread at most 8192 values: older WebViews have small argument limits.
    for (let i = start; i < end; i += 8192) {
      binary += String.fromCharCode(...input.subarray(i, Math.min(i + 8192, end)));
    }
    parts.push(btoa(binary));
  }
  assertCurrent();
  return parts.join("");
}

/** Compare native readback against the canonical Base64 string without
 * allocating a second full-size normalized copy. Only the five ASCII
 * whitespace characters accepted by atob are ignored; every other byte,
 * including padding, must match exactly. Yield on large wrapped payloads
 * and revalidate ownership before reporting a verified copy. */
export async function matchesCanonicalBase64(
  stored: string,
  canonical: string,
  assertCurrent: () => void = () => {},
): Promise<boolean> {
  assertCurrent();
  if (stored === canonical) return true;
  let offset = 0;
  for (let start = 0; start < stored.length; start += 256 * 1024) {
    if (start > 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    assertCurrent();
    const end = Math.min(stored.length, start + 256 * 1024);
    for (let index = start; index < end; index++) {
      const code = stored.charCodeAt(index);
      if (code === 9 || code === 10 || code === 12 || code === 13 || code === 32) continue;
      if (offset >= canonical.length || code !== canonical.charCodeAt(offset++)) return false;
    }
  }
  assertCurrent();
  return offset === canonical.length;
}
