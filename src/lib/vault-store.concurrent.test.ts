import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCrypto = vi.hoisted(() => ({
  init: vi.fn(),
  unlock: vi.fn(),
  rewrap: vi.fn(),
  encrypt: vi.fn(),
  decrypt: vi.fn(),
}));
vi.mock("./crypto", () => ({
  initVaultSecrets: mockCrypto.init,
  unlockVault: mockCrypto.unlock,
  rewrapWithNewPassword: mockCrypto.rewrap,
  encryptBytes: mockCrypto.encrypt,
  decryptBytes: mockCrypto.decrypt,
}));

const secrets = {
  salt: "salt",
  iterations: 210000,
  wrappedKey: "wrapped",
  wrapIv: "wrapIv",
  verifier: "verifier",
  verifierIv: "verifierIv",
};
const fileKey = {} as CryptoKey;

beforeEach(() => {
  vi.resetAllMocks();
  vi.resetModules();
  localStorage.clear();
  mockCrypto.init.mockResolvedValue({ secrets, fileKey });
});

async function unlockedVault() {
  const { vault } = await import("./vault-store");
  await vault.setInitialPassword("correct");
  return vault;
}

describe("real Safe operations reject stale crypto results", () => {
  it("invalidates a previously authorized media operation on lock and re-unlock", async () => {
    const vault = await unlockedVault();
    const token = vault.captureAccessToken();
    expect(token).not.toBeNull();
    expect(vault.isAccessTokenCurrent(token)).toBe(true);
    vault.lock();
    expect(vault.isAccessTokenCurrent(token)).toBe(false);
    mockCrypto.unlock.mockResolvedValue(fileKey);
    expect(await vault.verifyPassword("correct")).toBe(true);
    expect(vault.isAccessTokenCurrent(token)).toBe(false);
    expect(vault.isAccessTokenCurrent(vault.captureAccessToken())).toBe(true);
  });
  it("cannot finish a pending password verification after the Safe locks", async () => {
    const vault = await unlockedVault();
    vault.lock();
    let finish!: (key: CryptoKey) => void;
    mockCrypto.unlock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = vault.verifyPassword("correct");
    vault.lock();
    finish(fileKey);
    expect(await pending).toBe(false);
    expect(vault.isUnlocked()).toBe(false);
  });

  it("does not expose a decrypted file when the Safe locks mid-preview", async () => {
    const vault = await unlockedVault();
    let finish!: (bytes: Uint8Array) => void;
    mockCrypto.decrypt.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
    const folder = vault.createFolder("Private");
    await vault.addFiles(folder, [
      {
        name: "photo.jpg",
        size: 3,
        type: "image/jpeg",
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      } as File,
    ]);
    const saved = JSON.parse(localStorage.getItem("vault.store.v3") || "{}");
    const pending = vault.decryptFile(saved.folders[0].files[0]);
    vault.lock();
    finish(new Uint8Array([1, 2, 3]));
    await expect(pending).rejects.toThrow("locked");
  });

  it("refuses deletion or metadata changes while locked", async () => {
    const vault = await unlockedVault();
    const id = vault.createFolder("Family");
    vault.lock();
    const original = localStorage.getItem("vault.store.v3");
    expect(() => vault.createFolder("Blocked")).toThrow("locked");
    expect(() => vault.renameFolder(id, "Blocked")).toThrow("locked");
    expect(() => vault.deleteFolder(id)).toThrow("locked");
    expect(() => vault.deleteFile(id, "file")).toThrow("locked");
    expect(localStorage.getItem("vault.store.v3")).toBe(original);
  });

  it("stops reading the remaining large files after a lock mid-import", async () => {
    const vault = await unlockedVault();
    const folder = vault.createFolder("Private");
    let finish!: (bytes: ArrayBuffer) => void;
    const nextRead = vi.fn(async () => new Uint8Array([4, 5, 6]).buffer);
    const first = Object.assign(
      new File([new Uint8Array(3)], "first.jpg", { type: "image/jpeg" }),
      {
        arrayBuffer: () =>
          new Promise<ArrayBuffer>((resolve) => {
            finish = resolve;
          }),
      },
    );
    const second = Object.assign(
      new File([new Uint8Array(3)], "second.mp4", { type: "video/mp4" }),
      {
        arrayBuffer: nextRead,
      },
    );
    const pending = vault.addFiles(folder, [first, second]);
    // The first file's read is suspended, so there is no need to process
    // the second file after a lock.
    vault.lock();
    finish(new Uint8Array([1, 2, 3]).buffer);
    await expect(pending).rejects.toThrow("locked");
    expect(nextRead).not.toHaveBeenCalled();
    expect(mockCrypto.encrypt).not.toHaveBeenCalled();
    const persisted = JSON.parse(localStorage.getItem("vault.store.v3") || "{}");
    expect(persisted.folders[0].files).toEqual([]);
  });

  it("does not encrypt the second item if the Safe locks during the first encryption", async () => {
    const vault = await unlockedVault();
    const folder = vault.createFolder("Private");
    let finish!: (payload: { iv: string; cipher: string }) => void;
    mockCrypto.encrypt.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const secondRead = vi.fn(async () => new Uint8Array([4, 5, 6]).buffer);
    const makeFile = (name: string, read: () => Promise<ArrayBuffer>) =>
      ({ name, type: "image/jpeg", size: 3, arrayBuffer: read }) as File;
    const pending = vault.addFiles(folder, [
      makeFile("one.jpg", async () => new Uint8Array([1, 2, 3]).buffer),
      makeFile("two.jpg", secondRead),
    ]);
    await Promise.resolve();
    vault.lock();
    finish({ iv: "nonce", cipher: "encrypted" });
    await expect(pending).rejects.toThrow("locked");
    expect(secondRead).not.toHaveBeenCalled();
    const persisted = JSON.parse(localStorage.getItem("vault.store.v3") || "{}");
    expect(persisted.folders[0].files).toEqual([]);
  });

  it("does not commit an import that finishes after locking", async () => {
    const vault = await unlockedVault();
    const folder = vault.createFolder("Private");
    let finish!: (result: { iv: string; cipher: string }) => void;
    mockCrypto.encrypt.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const file = {
      name: "photo.jpg",
      type: "image/jpeg",
      size: 3,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as File;
    const pending = vault.addFiles(folder, [file]);
    await Promise.resolve();
    vault.lock();
    finish({ iv: "nonce", cipher: "encrypted" });
    await expect(pending).rejects.toThrow("locked");
    const saved = JSON.parse(localStorage.getItem("vault.store.v3") || "{}");
    expect(saved.folders[0].files).toEqual([]);
  });
  it("protects a restored encrypted file and its folder until the native write completes", async () => {
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
    const vault = await unlockedVault();
    const folderId = vault.createFolder("Trips");
    await vault.addFiles(folderId, [
      {
        name: "trip.jpg",
        size: 3,
        type: "image/jpeg",
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      } as File,
    ]);
    const stored = JSON.parse(localStorage.getItem("vault.store.v3") || "{}");
    const fileId = stored.folders[0].files[0].id as string;
    const before = localStorage.getItem("vault.store.v3");
    const release = vault.beginFileRestore(folderId, fileId);
    expect(() => vault.beginFileRestore(folderId, fileId)).toThrow("already being restored");
    expect(() => vault.deleteFile(folderId, fileId)).toThrow("being restored");
    expect(() => vault.deleteFolder(folderId)).toThrow("being restored");
    expect(localStorage.getItem("vault.store.v3")).toBe(before);
    release();
    release(); // finally cleanup must be safe even if called twice
    vault.deleteFile(folderId, fileId);
    expect(JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files).toEqual([]);
  });

  it("allows cancelling a pending Safe restore after a lock without deleting the original", async () => {
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
    const vault = await unlockedVault();
    const folderId = vault.createFolder("Private");
    await vault.addFiles(folderId, [
      {
        name: "movie.mp4",
        size: 2,
        type: "video/mp4",
        arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
      } as File,
    ]);
    const fileId = JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files[0]
      .id;
    const release = vault.beginFileRestore(folderId, fileId);
    vault.lock();
    expect(() => vault.deleteFile(folderId, fileId)).toThrow("locked");
    release();
    mockCrypto.unlock.mockResolvedValue(fileKey);
    expect(await vault.verifyPassword("correct")).toBe(true);
    expect(
      JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files,
    ).toHaveLength(1);
  });

  it("does not delete the destination while two encrypted imports are active", async () => {
    const vault = await unlockedVault();
    const id = vault.createFolder("Family");
    let finishFirst!: (bytes: ArrayBuffer) => void;
    let finishSecond!: (bytes: ArrayBuffer) => void;
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "encrypted" });
    const media = (name: string, save: (f: (bytes: ArrayBuffer) => void) => void) =>
      ({
        name,
        type: "image/jpeg",
        size: 3,
        arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => save(resolve)),
      }) as File;
    const one = vault.addFiles(id, [
      media("one.jpg", (f) => {
        finishFirst = f;
      }),
    ]);
    const two = vault.addFiles(id, [
      media("two.jpg", (f) => {
        finishSecond = f;
      }),
    ]);
    expect(() => vault.deleteFolder(id)).toThrow("being imported");
    finishFirst(new Uint8Array([1, 2, 3]).buffer);
    await one;
    expect(() => vault.deleteFolder(id)).toThrow("being imported");
    finishSecond(new Uint8Array([4, 5, 6]).buffer);
    await two;
    expect(
      JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files,
    ).toHaveLength(2);
    vault.deleteFolder(id);
    expect(JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders).toEqual([]);
  });
  it("does not encrypt or commit truncated source bytes and permits a later retry", async () => {
    const vault = await unlockedVault();
    const id = vault.createFolder("Private");
    const bad = {
      name: "photo.jpg",
      type: "image/jpeg",
      size: 3,
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    } as File;
    await expect(vault.addFiles(id, [bad])).rejects.toThrow("read completely");
    expect(mockCrypto.encrypt).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files).toEqual([]);
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "encrypted" });
    await vault.addFiles(id, [
      { ...bad, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } as File,
    ]);
    expect(
      JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files,
    ).toHaveLength(1);
  });
  it("allows deleting a Safe folder after a failed encrypted import", async () => {
    const vault = await unlockedVault();
    const id = vault.createFolder("Retry");
    mockCrypto.encrypt.mockRejectedValueOnce(new Error("cipher error"));
    const media = {
      name: "bad.jpg",
      type: "image/jpeg",
      size: 1,
      arrayBuffer: async () => new Uint8Array([7]).buffer,
    } as File;
    await expect(vault.addFiles(id, [media])).rejects.toThrow("cipher error");
    vault.deleteFolder(id);
    expect(JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders).toEqual([]);
  });

  it("does not expose plaintext after another view deletes its Safe file", async () => {
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
    const vault = await unlockedVault();
    const folder = vault.createFolder("Private");
    await vault.addFiles(folder, [
      {
        name: "secret.jpg",
        type: "image/jpeg",
        size: 2,
        arrayBuffer: async () => new Uint8Array([4, 5]).buffer,
      } as File,
    ]);
    const file = JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files[0];
    let release!: (bytes: Uint8Array) => void;
    mockCrypto.decrypt.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const preview = vault.decryptFile(file);
    vault.deleteFile(folder, file.id);
    release(new Uint8Array([4, 5]));
    await expect(preview).rejects.toThrow("no longer exists");
    expect(JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files).toEqual([]);
  });

  it("refuses forged and deleted Safe references without decrypting anything", async () => {
    mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
    const vault = await unlockedVault();
    const folder = vault.createFolder("Private");
    await vault.addFiles(folder, [
      {
        name: "private.jpg",
        type: "image/jpeg",
        size: 2,
        arrayBuffer: async () => new Uint8Array([4, 5]).buffer,
      } as File,
    ]);
    const file = JSON.parse(localStorage.getItem("vault.store.v3") || "{}").folders[0].files[0];
    await expect(vault.decryptFile({ ...file, iv: "forged" })).rejects.toThrow("no longer exists");
    vault.deleteFile(folder, file.id);
    await expect(vault.decryptFile(file)).rejects.toThrow("no longer exists");
    expect(mockCrypto.decrypt).not.toHaveBeenCalled();
  });
});

it("refuses a forged size or a decrypted payload inconsistent with the indexed length", async () => {
  const vault = await unlockedVault();
  const folder = vault.createFolder("Private");
  mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
  await vault.addFiles(folder, [
    {
      name: "private.jpg",
      size: 3,
      type: "image/jpeg",
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as File,
  ]);
  const entry = JSON.parse(localStorage.getItem("vault.store.v3")!).folders[0].files[0];
  await expect(vault.decryptFile({ ...entry, size: 2 })).rejects.toThrow("no longer exists");
  expect(mockCrypto.decrypt).not.toHaveBeenCalled();
  mockCrypto.decrypt.mockResolvedValueOnce(new Uint8Array([1, 2]).buffer);
  await expect(vault.decryptFile(entry)).rejects.toThrow("length does not match");
  expect(JSON.parse(localStorage.getItem("vault.store.v3")!).folders[0].files).toHaveLength(1);
});

it("refuses to initialize a new encryption key over an empty stored Safe index", async () => {
  localStorage.setItem("vault.store.v3", "");
  const { vault } = await import("./vault-store");
  await expect(vault.setInitialPassword("1234")).rejects.toThrow("Safe metadata could not be read");
  expect(mockCrypto.init).not.toHaveBeenCalled();
  expect(vault.isUnlocked()).toBe(false);
  expect(() => vault.setTheme("light")).toThrow("Safe metadata could not be read");
  expect(localStorage.getItem("vault.store.v3")).toBe("");
});

it("clears the import plaintext buffer on success and encryption failure without changing original metadata", async () => {
  const vault = await unlockedVault();
  const folder = vault.createFolder("Private");
  const bytes = new Uint8Array([1, 2, 3]);
  const source = {
    name: "photo.jpg",
    type: "image/jpeg",
    size: 3,
    arrayBuffer: async () => bytes.buffer,
  } as File;
  mockCrypto.encrypt.mockImplementationOnce(async (buf: ArrayBuffer) => {
    expect([...new Uint8Array(buf)]).toEqual([1, 2, 3]);
    return { iv: "iv", cipher: "ciphertext" };
  });
  await vault.addFiles(folder, [source]);
  expect([...bytes]).toEqual([0, 0, 0]);
  const before = localStorage.getItem("vault.store.v3");
  bytes.set([4, 5, 6]);
  mockCrypto.encrypt.mockRejectedValueOnce(new Error("encryption failed"));
  await expect(vault.addFiles(folder, [source])).rejects.toThrow("encryption failed");
  expect([...bytes]).toEqual([0, 0, 0]);
  expect(localStorage.getItem("vault.store.v3")).toBe(before);
});

it("returns an intact preview Blob while clearing the separate decrypted buffer", async () => {
  const vault = await unlockedVault();
  const folder = vault.createFolder("Private");
  mockCrypto.encrypt.mockResolvedValue({ iv: "iv", cipher: "ciphertext" });
  await vault.addFiles(folder, [
    {
      name: "photo.jpg",
      size: 3,
      type: "image/jpeg",
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as File,
  ]);
  const entry = JSON.parse(localStorage.getItem("vault.store.v3")!).folders[0].files[0];
  const plain = new Uint8Array([7, 8, 9]);
  mockCrypto.decrypt.mockResolvedValueOnce(plain.buffer);
  const blob = await vault.decryptFile(entry);
  const { readFileBytes } = await import("./file-bytes");
  expect([...new Uint8Array(await readFileBytes(blob))]).toEqual([7, 8, 9]);
  expect([...plain]).toEqual([0, 0, 0]);
  const wrong = new Uint8Array([4, 5]);
  mockCrypto.decrypt.mockResolvedValueOnce(wrong.buffer);
  await expect(vault.decryptFile(entry)).rejects.toThrow("length does not match");
  expect([...wrong]).toEqual([0, 0]);
});

it("recovers an existing Safe after an initial storage read failure without replacing its key", async () => {
  const saved = JSON.stringify({
    folders: [{ id: "saved", name: "Private", createdAt: 1, files: [] }],
    crypto: secrets,
  });
  localStorage.setItem("vault.store.v3", saved);
  const original = Storage.prototype.getItem;
  let blocked = true;
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key: string,
  ) {
    if (blocked && key === "vault.store.v3") throw new Error("storage unavailable");
    return original.call(this, key);
  });
  try {
    const { vault } = await import("./vault-store");
    await expect(vault.verifyPassword("correct")).rejects.toThrow(
      "Safe metadata could not be read",
    );
    blocked = false;
    await expect(vault.setInitialPassword("new")).rejects.toThrow("Password already set");
    mockCrypto.unlock.mockResolvedValueOnce(fileKey);
    expect(await vault.verifyPassword("correct")).toBe(true);
    expect(vault.isUnlocked()).toBe(true);
    expect(mockCrypto.init).not.toHaveBeenCalled();
    expect(localStorage.getItem("vault.store.v3")).toBe(saved);
  } finally {
    read.mockRestore();
  }
});

it("does not authorize a new Safe from a missing index after a failed initial read", async () => {
  const original = Storage.prototype.getItem;
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
    throw new Error("storage unavailable");
  });
  try {
    const { vault } = await import("./vault-store");
    await expect(vault.setInitialPassword("1234")).rejects.toThrow(
      "Safe metadata could not be read",
    );
    await expect(vault.setInitialPassword("1234")).rejects.toThrow(
      "Safe metadata could not be read",
    );
    expect(mockCrypto.init).not.toHaveBeenCalled();
    expect(original.call(localStorage, "vault.store.v3")).toBeNull();
  } finally {
    read.mockRestore();
  }
});
