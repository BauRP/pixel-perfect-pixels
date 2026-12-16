import { createBoundedSnapshotReader } from "./single-flight-refresh";

export const PUBLIC_PULL_BYTES = 192 * 1024;
type Request = { uri: string; token?: string; offset: string };
type Receipt = { token: string; offset: string; data: string; done: boolean };

export function createPublicMediaPullReader(read: (request: Request) => Promise<Receipt>) {
  let request: Request;
  const bounded = createBoundedSnapshotReader(() => read(request), 30_000, 2);
  return async (
    uri: string,
    expectedSize: number | undefined,
    assertCurrent: () => void,
  ): Promise<Blob> => {
    let token: string | undefined;
    let offset = 0;
    const parts: Blob[] = [];
    try {
      for (;;) {
        assertCurrent();
        request = { uri, token, offset: String(offset) };
        const page = await bounded();
        assertCurrent();
        if (
          !page ||
          typeof page.token !== "string" ||
          !/^[0-9a-f-]{36}$/.test(page.token) ||
          (token !== undefined && page.token !== token) ||
          page.offset !== String(offset) ||
          typeof page.done !== "boolean" ||
          typeof page.data !== "string" ||
          page.data.length > (PUBLIC_PULL_BYTES / 3) * 4
        )
          throw Error("Invalid Android media chunk receipt");
        const data = atob(page.data);
        if (
          data.length > PUBLIC_PULL_BYTES ||
          (!page.done && data.length !== PUBLIC_PULL_BYTES) ||
          !Number.isSafeInteger(offset + data.length) ||
          (expectedSize !== undefined && offset + data.length > expectedSize)
        )
          throw Error("Media changed or incomplete read");
        const bytes = new Uint8Array(data.length);
        try {
          for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
          if (bytes.length) parts.push(new Blob([bytes]));
        } finally {
          bytes.fill(0);
        }
        offset += data.length;
        token = page.token;
        if (page.done) {
          if (expectedSize !== undefined && offset !== expectedSize)
            throw Error("Media changed or incomplete read");
          assertCurrent();
          return new Blob(parts);
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      parts.length = 0;
    }
  };
}
