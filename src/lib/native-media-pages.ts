import type { NativeMediaIndex, NativeMediaPage, NativeMediaRow } from "./native-vault";
import { createBoundedSnapshotReader } from "./single-flight-refresh";

const PAGE_ROWS = 512;
type PageRequest = { token?: string; offset: number };
type PageReader = (request: PageRequest) => Promise<NativeMediaPage>;

/** Share physical admission across scans, including retired scans whose
 * bridge callback never returned. The native cursor already caps workers. */
export function createBoundedMediaPageReader(read: PageReader): PageReader {
  let request: PageRequest;
  const bounded = createBoundedSnapshotReader(() => read(request), 25_000, 2);
  return (next) => {
    request = next;
    return bounded();
  };
}

function validPermission(value: unknown): boolean {
  return value === "granted" || value === "partial" || value === "denied" || value === "prompt";
}

/** Consume one page at a time, under the original native cursor and grant.
 * Do not return a partial index or fall back to an unrestricted query. */
export async function collectNativeMediaPages(
  read: PageReader,
  assertCurrent: () => void,
  deadlineMs = 120_000,
  consume?: (rows: NativeMediaRow[]) => Promise<void>,
): Promise<NativeMediaIndex & { rowCount?: number }> {
  let token: string | undefined;
  let offset = 0;
  let skippedRows = 0;
  let rowCount = 0;
  let permission: NativeMediaPage["permissionState"];
  const items: NativeMediaRow[] = [];
  const started = Date.now();
  for (;;) {
    assertCurrent();
    const remaining = deadlineMs - (Date.now() - started);
    if (remaining <= 0) throw Error("MediaStore scan timed out");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(Error("MediaStore page timed out")),
        Math.min(remaining, 25_000),
      );
    });
    let page: NativeMediaPage;
    try {
      page = await Promise.race([read({ token, offset }), deadline]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    assertCurrent();
    if (
      !page ||
      !validPermission(page.permissionState) ||
      typeof page.permissionChanged !== "boolean"
    )
      // Route malformed grant receipts through the existing fail-closed
      // index consumer, which also invalidates cached access.
      return { items: [], permissionChanged: true };
    if (page.permissionChanged || (permission !== undefined && page.permissionState !== permission))
      return { items: [], permissionChanged: true, permissionState: page.permissionState };
    permission = page.permissionState;
    if (permission !== "granted" && permission !== "partial")
      return { items: [], permissionChanged: true, permissionState: permission };
    const pageToken = page.token;
    const next = page.offset;
    const skipped = page.skippedRows;
    if (
      typeof pageToken !== "string" ||
      !/^[0-9a-f-]{36}$/.test(pageToken) ||
      (token !== undefined && token !== pageToken) ||
      typeof next !== "number" ||
      !Number.isSafeInteger(next) ||
      next < offset ||
      !Array.isArray(page.items) ||
      typeof skipped !== "number" ||
      !Number.isSafeInteger(skipped) ||
      skipped < 0 ||
      page.items.length + skipped !== next - offset ||
      next - offset > PAGE_ROWS ||
      typeof page.done !== "boolean" ||
      (!page.done && next - offset !== PAGE_ROWS)
    )
      throw Error("Incomplete or invalid MediaStore page");
    if (consume) {
      await consume(page.items);
      assertCurrent();
    } else {
      for (const item of page.items) items.push(item);
    }
    rowCount += page.items.length;
    skippedRows += skipped;
    token = pageToken;
    offset = next;
    if (page.done) {
      return {
        items,
        skippedRows,
        permissionChanged: false,
        permissionState: permission,
        ...(consume ? { rowCount } : {}),
      };
    }
    // Allow permission/lifecycle events and painting before the next page.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}
