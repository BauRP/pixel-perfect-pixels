import { describe, expect, it, vi } from "vitest";
import {
  readVaultCipherBytes,
  verifyVaultCipherStream,
  writeVaultCipherChunks,
  writeVaultCipherBytes,
  verifyVaultCipherBytes,
  VAULT_CHUNK_BYTES,
} from "./vault-cipher-stream";

function callbackStream() {
  let callback!: (chunk: { data: string } | null, error?: unknown) => void;
  return {
    start: async (receive: typeof callback) => {
      callback = receive;
      return "id";
    },
    send: (data: string) => callback({ data }),
    error: (error: unknown) => callback(null, error),
  };
}
describe("bounded existing-format Safe ciphertext transfer", () => {
  it("writes only aligned, bounded, ordered chunks and stops on lock", async () => {
    const data = "AQID".repeat(VAULT_CHUNK_BYTES / 3 + 2);
    const chunks: string[] = [];
    await writeVaultCipherChunks(
      data,
      async (value, append) => {
        expect(append).toBe(chunks.length > 0);
        expect(value.length).toBeLessThanOrEqual((VAULT_CHUNK_BYTES / 3) * 4);
        chunks.push(value);
      },
      () => {},
    );
    expect(chunks.join("")).toBe(data);
    let current = true;
    const write = vi.fn(async () => {
      current = false;
    });
    await expect(
      writeVaultCipherChunks(data, write, () => {
        if (!current) throw Error("locked");
      }),
    ).rejects.toThrow("locked");
    expect(write).toHaveBeenCalledTimes(1);
  });
  it("compares independently padded chunks across nonaligned byte offsets and waits for EOF", async () => {
    const s = callbackStream();
    const result = verifyVaultCipherStream(s.start, "AQIDBAU=", () => {});
    const done = vi.fn();
    void result.then(done);
    s.send("AQ==");
    s.send("AgM=");
    s.send("BAU=");
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    s.send("");
    await result;
  });
  it("rejects corrupt or truncated readback and drains late callbacks", async () => {
    const s = callbackStream();
    const bad = verifyVaultCipherStream(s.start, "AQIDBAU=", () => {});
    const rejected = expect(bad).rejects.toThrow("could not be verified");
    s.send("AQM=");
    s.send("BAU=");
    s.send("");
    await rejected;
    const short = callbackStream();
    const p = verifyVaultCipherStream(short.start, "AQIDBAU=", () => {});
    short.send("AQI=");
    short.send("");
    await expect(p).rejects.toThrow("could not be verified");
  });
  it("bounds the allocated buffer and checks ownership at EOF", async () => {
    const s = callbackStream();
    const p = readVaultCipherBytes(s.start, 16, () => {});
    s.send(btoa("12345678"));
    s.send(btoa("abcdefgh"));
    s.send("");
    expect(new TextDecoder().decode(await p)).toBe("12345678abcdefgh");
    const t = callbackStream();
    let current = true;
    const pending = readVaultCipherBytes(t.start, 16, () => {
      if (!current) throw Error("locked");
    });
    t.send(btoa("1234567890123456"));
    current = false;
    t.send("");
    await expect(pending).rejects.toThrow("locked");
  });
  it("retires timed-out verification without admitting unlimited native streams", async () => {
    vi.useFakeTimers();
    try {
      const a = callbackStream(),
        b = callbackStream(),
        c = callbackStream();
      const p = verifyVaultCipherStream(a.start, "AQID", () => {}, 10);
      const q = verifyVaultCipherStream(b.start, "AQID", () => {}, 10);
      const pFail = expect(p).rejects.toThrow("timed out"),
        qFail = expect(q).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(10);
      await pFail;
      await qFail;
      await expect(verifyVaultCipherStream(c.start, "AQID", () => {})).rejects.toThrow("busy");
      a.send("");
      b.send("");
      const ok = verifyVaultCipherStream(c.start, "AQID", () => {});
      c.send("AQID");
      c.send("");
      await ok;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("raw ciphertext transfer without a whole Base64 allocation", () => {
  it("preserves every byte, including a non-aligned final chunk", async () => {
    const bytes = new Uint8Array(VAULT_CHUNK_BYTES + 5);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i & 255;
    const chunks: string[] = [];
    await writeVaultCipherBytes(
      bytes.buffer,
      async (data, append) => {
        expect(append).toBe(chunks.length > 0);
        expect(data.length).toBeLessThanOrEqual((VAULT_CHUNK_BYTES / 3) * 4);
        chunks.push(data);
      },
      () => {},
    );
    expect(chunks).toHaveLength(2);
    const s = callbackStream();
    const verified = verifyVaultCipherBytes(s.start, bytes.buffer, () => {});
    for (const chunk of chunks) s.send(chunk);
    s.send("");
    await verified;
    expect(atob(chunks[1]).length).toBe(5);
  });
  it("rejects corrupted raw readback without accepting an incomplete file", async () => {
    const bytes = new Uint8Array(16);
    const s = callbackStream();
    const pending = verifyVaultCipherBytes(s.start, bytes.buffer, () => {});
    const rejected = expect(pending).rejects.toThrow("could not be verified");
    s.send(btoa("1234567890123456"));
    s.send("");
    await rejected;
  });
});
