/** An Android media query can return rows but fail to decode every row.
 * Never interpret an entirely corrupt bridge response as an empty library.
 * A valid list of unsupported formats can still legitimately be empty. */
export function classifyNativeRows(
  totalRows: number, invalidRows: number, acceptedRows: number,
  nativeSkippedRows = 0,
): "success" | "empty" | "unavailable" {
  if (acceptedRows > 0) return "success";
  if (!Number.isSafeInteger(nativeSkippedRows) || nativeSkippedRows < 0) return "unavailable";
  // Native Java may drop invalid Cursor rows before serializing the JS
  // array. Never mistake that truncated result for a truly empty library.
  if (nativeSkippedRows > 0) return "unavailable";
  // Even one unrecognized provider row may be a real photo. If no valid
  // media survived, unsupported rows do not prove that the library is empty.
  if (!Number.isSafeInteger(totalRows) || !Number.isSafeInteger(invalidRows) ||
      totalRows < 0 || invalidRows < 0 || invalidRows > totalRows || invalidRows > 0)
    return "unavailable";
  return "empty";
}
