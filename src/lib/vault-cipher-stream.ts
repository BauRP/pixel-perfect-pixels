import { encodeBase64InBatches } from "./base64-batching";

/** Bounded native transfers for the existing raw AES-GCM ciphertext.
 * Each bridge message is independently encoded Base64. WebCrypto still
 * requires a complete buffer for AES-GCM; no file format changes here. */
export const VAULT_STREAM_MIN_BYTES = 4 * 1024 * 1024;
export const VAULT_CHUNK_BYTES = 768 * 1024;
const CHUNK_CHARS = (VAULT_CHUNK_BYTES / 3) * 4;
type Chunk = { data: string | Blob };
type Start = (callback: (chunk: Chunk | null, error?: unknown) => void) => Promise<string>;

export async function writeVaultCipherChunks(
  canonical: string,
  write: (data: string, append: boolean) => Promise<unknown>,
  assertCurrent: () => void,
): Promise<void> {
  if (!canonical || canonical.length % 4 !== 0) throw Error("Invalid encrypted Safe data");
  for (let offset = 0; offset < canonical.length; offset += CHUNK_CHARS) {
    assertCurrent();
    await write(canonical.slice(offset, offset + CHUNK_CHARS), offset !== 0);
    assertCurrent();
  }
}

/** No complete Base64 string for a large native import. */
export async function writeVaultCipherBytes(
  ciphertext: ArrayBuffer,
  write: (data: string, append: boolean) => Promise<unknown>,
  assertCurrent: () => void,
): Promise<void> {
  const input = new Uint8Array(ciphertext);
  if (input.length < 16) throw Error("Invalid encrypted Safe data");
  for (let offset = 0; offset < input.length; offset += VAULT_CHUNK_BYTES) {
    assertCurrent();
    const data = await encodeBase64InBatches(
      input.subarray(offset, Math.min(offset + VAULT_CHUNK_BYTES, input.length)),
      192 * 1024,
      assertCurrent,
    );
    assertCurrent();
    await write(data, offset !== 0);
    assertCurrent();
  }
}

type Sink<T> = {
  consume: (binary: string, offset: number) => void;
  finish: () => T;
  release: (failed: boolean) => void;
};

// The native callback stream is not a promise for its contents. Retain
// physical admission until its real EOF/error, even after a timeout or
// rejected chunk. Never fall back to a second full read after failure.
let outstanding = 0;
function readVaultCipher<T>(
  start: Start,
  expectedBytes: number,
  sink: Sink<T>,
  assertCurrent: () => void,
  deadlineMs = 600_000,
): Promise<T> {
  if (outstanding >= 2) {
    sink.release(true);
    return Promise.reject(Error("Encrypted Safe reader busy"));
  }
  outstanding++;
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    let retired = false;
    let total = 0;
    const retire = (error: unknown) => {
      if (retired || finished) return;
      retired = true;
      clearTimeout(timer);
      sink.release(true);
      reject(error);
    };
    const finish = (error?: unknown) => {
      if (finished) return;
      if (!retired) {
        try {
          if (error != null) throw error;
          assertCurrent();
          if (total !== expectedBytes) throw Error("Encrypted Safe copy could not be verified");
          const value = sink.finish();
          sink.release(false);
          resolve(value);
        } catch (failure) {
          retire(failure);
        }
      }
      finished = true;
      clearTimeout(timer);
      outstanding--;
    };
    const timer = setTimeout(() => retire(Error("Encrypted Safe read timed out")), deadlineMs);
    const receive = (chunk: Chunk | null, error?: unknown) => {
      if (finished) return;
      if (error != null) {
        finish(error);
        return;
      }
      if (chunk?.data === "") {
        finish();
        return;
      }
      if (retired) return;
      try {
        assertCurrent();
        const data = chunk?.data;
        if (typeof data !== "string" || !data || data.length > CHUNK_CHARS + 16)
          throw Error("Invalid encrypted Safe chunk");
        const binary = atob(data);
        if (
          binary.length === 0 ||
          binary.length > VAULT_CHUNK_BYTES ||
          total + binary.length > expectedBytes
        )
          throw Error("Encrypted Safe copy could not be verified");
        sink.consume(binary, total);
        total += binary.length;
      } catch (failure) {
        retire(failure);
      }
    };
    try {
      assertCurrent();
      void Promise.resolve(start(receive)).catch((error) => finish(error));
    } catch (error) {
      finish(error);
    }
  });
}

function ciphertextLength(canonical: string): number {
  if (!canonical || canonical.length % 4 !== 0) throw Error("Invalid encrypted Safe data");
  return (
    (canonical.length / 4) * 3 - (canonical.endsWith("==") ? 2 : canonical.endsWith("=") ? 1 : 0)
  );
}

/** Compare each independently padded native chunk against the corresponding
 * canonical byte range, including chunks that do not align to triples. */
export function verifyVaultCipherStream(
  start: Start,
  canonical: string,
  assertCurrent: () => void,
  deadlineMs?: number,
): Promise<void> {
  const expectedBytes = ciphertextLength(canonical);
  let expected = canonical;
  // Do not retain the whole expected string after a logically retired read.
  canonical = "";
  return readVaultCipher(
    start,
    expectedBytes,
    {
      consume(binary, offset) {
        const group = Math.floor(offset / 3);
        const endGroup = Math.ceil((offset + binary.length) / 3);
        const reference = atob(expected.slice(group * 4, endGroup * 4));
        const skip = offset - group * 3;
        for (let index = 0; index < binary.length; index++) {
          if (binary.charCodeAt(index) !== reference.charCodeAt(index + skip))
            throw Error("Encrypted Safe copy could not be verified");
        }
      },
      finish() {},
      release() {
        expected = "";
      },
    },
    assertCurrent,
    deadlineMs,
  );
}

/** Compare native readback directly against the original AES-GCM bytes. */
export function verifyVaultCipherBytes(
  start: Start,
  ciphertext: ArrayBuffer,
  assertCurrent: () => void,
  deadlineMs?: number,
): Promise<void> {
  let expected: Uint8Array | undefined = new Uint8Array(ciphertext);
  const length = expected.length;
  if (length < 16) return Promise.reject(Error("Invalid encrypted Safe data"));
  // A timed-out native callback must not retain the original large buffer.
  ciphertext = new ArrayBuffer(0);
  return readVaultCipher(
    start,
    length,
    {
      consume(binary, offset) {
        if (!expected) throw Error("Encrypted Safe read retired");
        for (let i = 0; i < binary.length; i++) {
          if (binary.charCodeAt(i) !== expected[offset + i])
            throw Error("Encrypted Safe copy could not be verified");
        }
      },
      finish() {},
      release() {
        expected = undefined;
      },
    },
    assertCurrent,
    deadlineMs,
  );
}

/** Allocate exactly the existing ciphertext length, not an additional
 * whole Base64 string or a second reconstructed media Blob. */
export function readVaultCipherBytes(
  start: Start,
  expectedBytes: number,
  assertCurrent: () => void,
  deadlineMs?: number,
): Promise<ArrayBuffer> {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 16)
    return Promise.reject(Error("Invalid encrypted Safe length"));
  let output: Uint8Array<ArrayBuffer> | undefined;
  // Allocate only after admission and the first valid chunk.
  return readVaultCipher(
    start,
    expectedBytes,
    {
      consume(binary, offset) {
        output ??= new Uint8Array(expectedBytes);
        for (let i = 0; i < binary.length; i++) output[offset + i] = binary.charCodeAt(i);
      },
      finish() {
        if (!output) throw Error("Encrypted data missing");
        return output.buffer;
      },
      release(failed) {
        if (failed) output?.fill(0);
        output = undefined;
      },
    },
    assertCurrent,
    deadlineMs,
  );
}
