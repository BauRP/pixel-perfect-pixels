/** Reject ASCII control characters without changing Unicode text or spaces by default. */
export function hasAsciiControl(value: string, includeSpace = false): boolean {
  const limit = includeSpace ? 32 : 31;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= limit || code === 127) return true;
  }
  return false;
}
