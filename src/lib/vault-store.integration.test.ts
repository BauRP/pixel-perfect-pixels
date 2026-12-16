import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({
  blobs: new Map<string, string>(),
  publish: vi.fn(),
  seal: vi.fn(),
  unseal: vi.fn(),
  chunkReads: vi.fn(),
  appends: vi.fn(),
  wholeReads: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({
    ensurePrivateDir: async () => ({ path: "private", nomedia: true }),
    getStorageSpace: async () => ({ availableBytes: 1024 * 1024 * 1024 }),
    restoreFile: disk.publish,
    sealVaultMetadata: disk.seal,
    unsealVaultMetadata: disk.unseal,
    readPrivateCipherChunk: async ({
      path,
      offset,
      size,
    }: {
      path: string;
      offset: string;
      size: string;
    }) => {
      disk.chunkReads(path, offset, size);
      const value = disk.blobs.get(path);
      if (value === undefined) throw Error("missing encrypted file");
      const raw = Buffer.from(value, "base64");
      if (raw.length !== Number(size)) throw Error("length");
      return {
        offset,
        size,
        data: raw.subarray(Number(offset), Number(offset) + 192 * 1024).toString("base64"),
      };
    },
  }),
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Data: "DATA" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    mkdir: async () => {},
    writeFile: async ({ path, data }: { path: string; data: string }) => {
      disk.blobs.set(path, data);
      return { uri: path };
    },
    appendFile: async ({ path, data }: { path: string; data: string }) => {
      disk.appends(path, data.length);
      const prior = disk.blobs.get(path);
      if (prior === undefined) throw Error("missing encrypted file");
      disk.blobs.set(path, prior + data);
    },
    stat: async ({ path }: { path: string }) => {
      const value = disk.blobs.get(path);
      if (value === undefined) throw Error("missing encrypted file");
      return {
        size: (value.length / 4) * 3 - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0),
      };
    },
    readFileInChunks: async (
      { path, chunkSize }: { path: string; chunkSize: number },
      cb: (r: { data: string } | null, error?: unknown) => void,
    ) => {
      disk.chunkReads(path, chunkSize);
      const value = disk.blobs.get(path);
      if (value === undefined) {
        cb(null, Error("missing encrypted file"));
        return "callback";
      }
      for (let start = 0; start < value.length; start += (chunkSize / 3) * 4)
        cb({ data: value.slice(start, start + (chunkSize / 3) * 4) });
      cb({ data: "" });
      return "callback";
    },
    readFile: async ({ path }: { path: string }) => {
      disk.wholeReads(path);
      const data = disk.blobs.get(path);
      if (data === undefined) throw new Error("missing encrypted file");
      return { data };
    },
    deleteFile: async ({ path }: { path: string }) => {
      disk.blobs.delete(path);
    },
  },
}));
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("crypto", webcrypto);
  localStorage.clear();
  sessionStorage.clear();
  disk.blobs.clear();
  disk.publish.mockReset();
  disk.appends.mockClear();
  disk.chunkReads.mockClear();
  disk.wholeReads.mockClear();
  // Model a separate non-exported device key, retained across WebView reload.
  // Real AndroidKeyStore behavior is tested in Android instrumentation.
  const key = webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  disk.seal.mockReset().mockImplementation(async ({ metadata }: { metadata: string }) => {
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const cipher = await webcrypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await key,
      new TextEncoder().encode(metadata),
    );
    return {
      iv: Buffer.from(iv).toString("base64"),
      ciphertext: Buffer.from(cipher).toString("base64"),
    };
  });
  disk.unseal
    .mockReset()
    .mockImplementation(async ({ iv, ciphertext }: { iv: string; ciphertext: string }) => {
      const clear = await webcrypto.subtle.decrypt(
        { name: "AES-GCM", iv: Buffer.from(iv, "base64") },
        await key,
        Buffer.from(ciphertext, "base64"),
      );
      return { metadata: new TextDecoder().decode(clear) };
    });
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});
const KEY = "vault.store.v3";
const original = [9, 8, 0, 255, 7, 6];
const source = {
  name: "photo.jpg",
  type: "image/jpeg",
  size: original.length,
  arrayBuffer: async () => new Uint8Array(original).buffer,
} as File;

it("encrypts real bytes, survives restart, changes PIN and restores only after a verified publication", async () => {
  let { vault } = await import("./vault-store");
  let { safePin } = await import("./pin-store");
  const { establishSafePin } = await import("./safe-pin-auth");
  let { unlockSafeWithPin, changeSafePin } = await import("./safe-pin-auth");
  expect(await establishSafePin("1234")).toBe(true);
  const folder = vault.createFolder("Private");
  await vault.addFiles(folder, [source], [{ origPath: "DCIM/Camera/photo.jpg" }]);
  const entry = JSON.parse(localStorage.getItem(KEY)!).folders[0].files[0];
  const encrypted = disk.blobs.get(entry.blobPath)!;
  expect(encrypted).toBeTruthy();
  expect(encrypted).not.toBe(btoa(String.fromCharCode(...original)));
  expect(entry.cipher).toBeUndefined();
  expect(localStorage.getItem(KEY)).not.toContain(encrypted);
  const protectedRecord = JSON.parse(localStorage.getItem(KEY)!).crypto;
  expect(protectedRecord.format).toBe("android-keystore-v1");
  expect(protectedRecord).not.toHaveProperty("verifier");
  expect(protectedRecord).not.toHaveProperty("wrappedKey");
  safePin.lock();
  await expect(vault.decryptFile(entry)).rejects.toThrow("locked");
  vi.resetModules();
  ({ vault } = await import("./vault-store"));
  ({ safePin } = await import("./pin-store"));
  ({ unlockSafeWithPin, changeSafePin } = await import("./safe-pin-auth"));
  expect(safePin.isUnlocked()).toBe(false);
  expect(await unlockSafeWithPin("0000")).toBe(false);
  expect(await unlockSafeWithPin("1234")).toBe(true);
  expect(await changeSafePin("1234", "5678")).toBe(true);
  safePin.lock();
  expect(await unlockSafeWithPin("1234")).toBe(false);
  expect(await unlockSafeWithPin("5678")).toBe(true);
  const { readFileBytes } = await import("./file-bytes");
  const { encodeSafeRestoreBlob } = await import("./safe-restore-encode");
  const { restoreToPublic } = await import("./native-vault");
  const release = vault.beginFileRestore(folder, entry.id);
  const blob = await vault.decryptFile(entry);
  expect([...new Uint8Array(await readFileBytes(blob))]).toEqual(original);
  const base64 = await encodeSafeRestoreBlob(blob);
  const request = {
    base64,
    name: entry.name,
    mime: entry.type,
    relativePath: "DCIM/Camera",
    expectedBytes: original.length,
  };
  disk.publish.mockResolvedValueOnce({
    path: "content://media/external/images/media/42",
    bytesWritten: 1,
  });
  await expect(restoreToPublic(request)).rejects.toThrow("complete published");
  expect(disk.blobs.get(entry.blobPath)).toBe(encrypted);
  expect(() => vault.deleteFile(folder, entry.id)).toThrow("being restored");
  disk.publish.mockResolvedValueOnce({
    path: "content://media/external/images/media/42",
    bytesWritten: original.length,
  });
  expect(await restoreToPublic(request)).toBe("content://media/external/images/media/42");
  expect([...atob(disk.publish.mock.calls[1][0].base64)].map((c) => c.charCodeAt(0))).toEqual(
    original,
  );
  release();
  vault.deleteFile(folder, entry.id);
  await vi.waitFor(() => expect(disk.blobs.has(entry.blobPath)).toBe(false));
  expect(JSON.parse(localStorage.getItem(KEY)!).folders[0].files).toEqual([]);
}, 20000);

it("rejects tampered ciphertext after a verified import without discarding its index", async () => {
  const { vault } = await import("./vault-store");
  await vault.setInitialPassword("1234");
  const folder = vault.createFolder("Private");
  await vault.addFiles(folder, [source]);
  const entry = JSON.parse(localStorage.getItem(KEY)!).folders[0].files[0];
  const cipher = disk.blobs.get(entry.blobPath)!;
  disk.blobs.set(entry.blobPath, (cipher[0] === "A" ? "B" : "A") + cipher.slice(1));
  await expect(vault.decryptFile(entry)).rejects.toThrow();
  expect(JSON.parse(localStorage.getItem(KEY)!).folders[0].files).toHaveLength(1);
  disk.blobs.set(entry.blobPath, cipher);
  expect((await vault.decryptFile(entry)).size).toBe(original.length);
}, 15000);

it("repairs corrupt UI PIN metadata only with the real AES PIN and preserves ciphertext", async () => {
  let { vault } = await import("./vault-store");
  let { safePin } = await import("./pin-store");
  const { establishSafePin } = await import("./safe-pin-auth");
  let { unlockSafeWithPin } = await import("./safe-pin-auth");
  expect(await establishSafePin("1234")).toBe(true);
  const folder = vault.createFolder("Private");
  await vault.addFiles(folder, [source]);
  const index = localStorage.getItem(KEY)!;
  const entry = JSON.parse(index).folders[0].files[0];
  const ciphertext = disk.blobs.get(entry.blobPath);
  safePin.lock();
  localStorage.setItem("vault.safe.pin.v1", JSON.stringify({ salt: 42, hash: "bad" }));
  vi.resetModules();
  ({ vault } = await import("./vault-store"));
  ({ safePin } = await import("./pin-store"));
  ({ unlockSafeWithPin } = await import("./safe-pin-auth"));
  expect(safePin.hasPin()).toBe(true);
  expect(await unlockSafeWithPin("0000")).toBe(false);
  expect(safePin.isUnlocked()).toBe(false);
  expect(await unlockSafeWithPin("1234")).toBe(true);
  expect(safePin.isUnlocked()).toBe(true);
  expect(localStorage.getItem(KEY)).toBe(index);
  expect(disk.blobs.get(entry.blobPath)).toBe(ciphertext);
  expect((await vault.decryptFile(entry)).size).toBe(original.length);
}, 20000);

it("recovers the correct authentication path after a transient initial Safe index read failure", async () => {
  let { vault } = await import("./vault-store");
  let { safePin } = await import("./pin-store");
  const { establishSafePin } = await import("./safe-pin-auth");
  expect(await establishSafePin("1234")).toBe(true);
  const folder = vault.createFolder("Private");
  await vault.addFiles(folder, [source]);
  const index = localStorage.getItem(KEY)!;
  safePin.lock();
  vi.resetModules();
  const originalGet = Storage.prototype.getItem;
  let blocked = true;
  const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key: string,
  ) {
    if (blocked && key === KEY) throw new Error("storage unavailable");
    return originalGet.call(this, key);
  });
  try {
    ({ vault } = await import("./vault-store"));
    ({ safePin } = await import("./pin-store"));
    const { unlockSafeWithPin } = await import("./safe-pin-auth");
    await expect(unlockSafeWithPin("1234")).rejects.toThrow("Safe metadata could not be read");
    blocked = false;
    expect(await unlockSafeWithPin("1234")).toBe(true);
    expect(safePin.isUnlocked()).toBe(true);
    expect(localStorage.getItem(KEY)).toBe(index);
    expect((await vault.decryptFile(JSON.parse(index).folders[0].files[0])).size).toBe(
      original.length,
    );
  } finally {
    get.mockRestore();
  }
}, 20000);

it("does not treat a damaged legacy PIN record as permission to create a fresh encryption key", async () => {
  localStorage.setItem("vault.safe.pin.v1", "broken");
  const { safePin } = await import("./pin-store");
  const { establishSafePin, changeSafePin } = await import("./safe-pin-auth");
  expect(safePin.hasPin()).toBe(true);
  expect(await establishSafePin("1234")).toBe(false);
  expect(await changeSafePin("1234", "5678")).toBe(false);
  expect(localStorage.getItem(KEY)).toBeNull();
  expect(localStorage.getItem("vault.safe.pin.v1")).toBe("broken");
});

it("migrates a real legacy PIN only after authentication, preserving the old index on storage failure", async () => {
  const { initVaultSecrets, encryptBytes } = await import("./crypto");
  const { secrets, fileKey } = await initVaultSecrets("1234");
  const payload = new Uint8Array(original);
  const encrypted = await encryptBytes(payload.buffer, fileKey);
  const entry = {
    id: "file1",
    name: "photo.jpg",
    size: original.length,
    type: "image/jpeg",
    addedAt: 1,
    iv: encrypted.iv,
    blobPath: "nova_vault/folder1/file1.enc",
  };
  disk.blobs.set(entry.blobPath, encrypted.cipher);
  const before = JSON.stringify({
    folders: [{ id: "folder1", name: "Private", createdAt: 1, files: [entry] }],
    crypto: secrets,
  });
  localStorage.setItem(KEY, before);
  const { vault } = await import("./vault-store");
  expect(await vault.verifyPassword("0000")).toBe(false);
  expect(disk.seal).not.toHaveBeenCalled();
  expect(localStorage.getItem(KEY)).toBe(before);
  disk.seal.mockRejectedValueOnce(new Error("Keystore unavailable"));
  await expect(vault.verifyPassword("1234")).rejects.toThrow("Keystore unavailable");
  expect(vault.isUnlocked()).toBe(false);
  expect(localStorage.getItem(KEY)).toBe(before);
  const realSet = Storage.prototype.setItem;
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    k: string,
    v: string,
  ) {
    if (k === KEY) throw Error("storage quota");
    return realSet.call(this, k, v);
  });
  try {
    await expect(vault.verifyPassword("1234")).rejects.toThrow("storage quota");
    expect(vault.isUnlocked()).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(before);
  } finally {
    spy.mockRestore();
  }
  expect(await vault.verifyPassword("1234")).toBe(true);
  const protectedIndex = JSON.parse(localStorage.getItem(KEY)!);
  expect(protectedIndex.crypto.format).toBe("android-keystore-v1");
  expect(protectedIndex.crypto).not.toHaveProperty("verifier");
  expect(protectedIndex.folders[0].files[0]).toEqual(entry);
  expect(disk.blobs.get(entry.blobPath)).toBe(encrypted.cipher);
  const { readFileBytes } = await import("./file-bytes");
  expect([...new Uint8Array(await readFileBytes(await vault.decryptFile(entry)))]).toEqual(
    original,
  );
  vault.lock();
  vi.resetModules();
  const restarted = (await import("./vault-store")).vault;
  disk.unseal.mockRejectedValueOnce(new Error("Device key missing"));
  await expect(restarted.verifyPassword("1234")).rejects.toThrow("Device key missing");
  expect(restarted.isUnlocked()).toBe(false);
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(protectedIndex);
  expect(await restarted.verifyPassword("1234")).toBe(true);
}, 20000);

it("never writes new legacy metadata when Android protection fails", async () => {
  const { vault } = await import("./vault-store");
  disk.seal.mockRejectedValueOnce(new Error("Keystore unavailable"));
  await expect(vault.setInitialPassword("1234")).rejects.toThrow("Keystore unavailable");
  expect(vault.isUnlocked()).toBe(false);
  expect(localStorage.getItem(KEY)).toBeNull();
});

it("writes, verifies and decrypts a multi-megabyte Safe file via bounded native transfers", async () => {
  const { vault } = await import("./vault-store");
  const { VAULT_STREAM_MIN_BYTES, VAULT_CHUNK_BYTES } = await import("./vault-cipher-stream");
  await vault.setInitialPassword("1234");
  const folder = vault.createFolder("Private");
  const input = new Uint8Array(VAULT_STREAM_MIN_BYTES + 7);
  for (let i = 0; i < input.length; i++) input[i] = (i * 19) & 255;
  const file = new File([input], "large.mp4", { type: "video/mp4" });
  await vault.addFiles(folder, [file]);
  const entry = JSON.parse(localStorage.getItem(KEY)!).folders[0].files[0];
  expect(disk.appends.mock.calls.length).toBeGreaterThan(1);
  expect(disk.appends.mock.calls.every(([, length]) => length <= (VAULT_CHUNK_BYTES / 3) * 4)).toBe(
    true,
  );
  const count = Math.ceil((input.length + 16) / (192 * 1024));
  expect(disk.chunkReads).toHaveBeenCalledTimes(count);
  expect(disk.wholeReads).not.toHaveBeenCalled();
  const { readFileBytes } = await import("./file-bytes");
  const decrypted = new Uint8Array(await readFileBytes(await vault.decryptFile(entry)));
  expect(decrypted.length).toBe(input.length);
  expect(decrypted.every((byte, index) => byte === input[index])).toBe(true);
  expect(disk.chunkReads).toHaveBeenCalledTimes(count * 2);
  expect(disk.wholeReads).not.toHaveBeenCalled();
  // A closed/superseded viewer must stop before requesting further pages,
  // even when the PIN and encrypted index are still valid.
  const beforeRetired = disk.chunkReads.mock.calls.length;
  await expect(
    vault.decryptFile(entry, () => {
      if (disk.chunkReads.mock.calls.length > beforeRetired) throw Error("Preview retired");
    }),
  ).rejects.toThrow("Preview retired");
  expect(disk.chunkReads).toHaveBeenCalledTimes(beforeRetired + 1);
  disk.chunkReads.mockClear();
  // A forged descriptor must fail the index check before even stat/read.
  await expect(vault.decryptFile({ ...entry, size: entry.size + 100_000_000 })).rejects.toThrow(
    "Safe file no longer exists",
  );
  expect(disk.chunkReads).not.toHaveBeenCalled();
  // A genuine indexed descriptor with a truncated native file must fail
  // the stat preflight before allocating the ciphertext buffer.
  const cipher = disk.blobs.get(entry.blobPath)!;
  disk.blobs.set(entry.blobPath, cipher.slice(0, -4));
  await expect(vault.decryptFile(entry)).rejects.toThrow("length");
  expect(disk.chunkReads).not.toHaveBeenCalled();
  disk.blobs.set(entry.blobPath, cipher);
  disk.blobs.set(entry.blobPath, (cipher[0] === "A" ? "B" : "A") + cipher.slice(1));
  await expect(vault.decryptFile(entry)).rejects.toThrow();
  expect(JSON.parse(localStorage.getItem(KEY)!).folders[0].files).toHaveLength(1);
}, 30000);
