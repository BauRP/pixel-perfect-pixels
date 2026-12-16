import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  subscribers: [] as Array<() => void>,
  writeFile: vi.fn(),
  readFile: vi.fn(),
  deleteFile: vi.fn(),
  mkdir: vi.fn(),
  encrypt: vi.fn(),
  init: vi.fn(),
  free: vi.fn(),
}));
vi.mock("./store-selector", () => ({
  useStableStoreSelector: (
    subscribe: (cb: () => void) => unknown,
    get: () => unknown,
    _server: unknown,
    select: (s: unknown) => unknown,
  ) => {
    const observer = mocks.subscribers.shift();
    if (observer) subscribe(observer);
    return select(get());
  },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Data: "DATA" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    writeFile: mocks.writeFile,
    readFile: mocks.readFile,
    deleteFile: mocks.deleteFile,
    mkdir: mocks.mkdir,
  },
}));
vi.mock("./native-vault", () => ({
  isNative: () => true,
  ensurePrivateVaultDir: async () => {},
  getNativeStorageFreeBytes: mocks.free,
}));
vi.mock("./crypto", () => ({
  initVaultSecrets: mocks.init,
  encryptBytes: mocks.encrypt,
  unlockVault: vi.fn(),
  rewrapWithNewPassword: vi.fn(),
  decryptBytes: vi.fn(),
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  localStorage.clear();
  mocks.subscribers.length = 0;
  mocks.init.mockResolvedValue({
    fileKey: {},
    secrets: {
      salt: "salt",
      iterations: 210000,
      wrappedKey: "key",
      wrapIv: "iv",
      verifier: "verifier",
      verifierIv: "iv",
    },
  });
  mocks.encrypt.mockResolvedValue({ iv: "iv", cipher: "encrypted" });
  mocks.writeFile.mockResolvedValue({ uri: "file:///private" });
  mocks.readFile.mockResolvedValue({ data: "encrypted" });
  mocks.free.mockResolvedValue(null);
});
describe("Safe storage commit independent of UI observers", () => {
  it("retains committed native ciphertext when an observer throws and notifies the next observer", async () => {
    const { vault, useVault } = await import("./vault-store");
    await vault.setInitialPassword("correct");
    const folder = vault.createFolder("Private");
    const bad = vi.fn(() => {
      throw new Error("view failed");
    });
    const good = vi.fn();
    mocks.subscribers.push(bad, good);
    useVault((s) => s.unlocked);
    useVault((s) => s.folders);
    const file = {
      name: "photo.jpg",
      size: 3,
      type: "image/jpeg",
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as File;
    await expect(vault.addFiles(folder, [file])).resolves.toBeUndefined();
    const saved = JSON.parse(localStorage.getItem("vault.store.v3")!);
    const path = saved.folders[0].files[0].blobPath;
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path, data: "encrypted" }),
    );
    expect(mocks.deleteFile).not.toHaveBeenCalled();
    expect(good).toHaveBeenCalledTimes(1);
    expect(() => vault.lock()).not.toThrow();
    expect(vault.isUnlocked()).toBe(false);
    expect(good).toHaveBeenCalledTimes(2);
  });
});

it("rolls back a silently truncated private write and retains the previous Safe index", async () => {
  const { vault } = await import("./vault-store");
  await vault.setInitialPassword("correct");
  const id = vault.createFolder("Private");
  const before = localStorage.getItem("vault.store.v3");
  const file = {
    name: "photo.jpg",
    size: 3,
    type: "image/jpeg",
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  } as File;
  mocks.readFile.mockResolvedValueOnce({ data: "partial" });
  await expect(vault.addFiles(id, [file])).rejects.toThrow("could not be verified");
  expect(localStorage.getItem("vault.store.v3")).toBe(before);
  const attempted = mocks.writeFile.mock.calls.find(([options]) =>
    options.path.endsWith(".enc"),
  )![0].path;
  expect(mocks.deleteFile).toHaveBeenCalledWith(expect.objectContaining({ path: attempted }));
  await expect(vault.addFiles(id, [file])).resolves.toBeUndefined();
  expect(JSON.parse(localStorage.getItem("vault.store.v3")!).folders[0].files).toHaveLength(1);
});

it("does not commit a native readback completed after a Safe lock", async () => {
  const { vault } = await import("./vault-store");
  await vault.setInitialPassword("correct");
  const id = vault.createFolder("Private");
  let finish!: (r: { data: string }) => void;
  mocks.readFile.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const file = {
    name: "photo.jpg",
    size: 3,
    type: "image/jpeg",
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  } as File;
  const pending = vault.addFiles(id, [file]);
  const rejected = expect(pending).rejects.toThrow("locked");
  await vi.waitFor(() => expect(mocks.readFile).toHaveBeenCalledTimes(1));
  vault.lock();
  finish({ data: "encrypted" });
  await rejected;
  expect(JSON.parse(localStorage.getItem("vault.store.v3")!).folders[0].files).toEqual([]);
  expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
});

it("stops a batch before reading more plaintext if free disk space disappears", async () => {
  const { vault } = await import("./vault-store");
  await vault.setInitialPassword("correct");
  const id = vault.createFolder("Private");
  const before = localStorage.getItem("vault.store.v3");
  const read = vi.fn(async () => new Uint8Array([1, 2, 3]).buffer);
  const second = vi.fn(async () => new Uint8Array([4, 5, 6]).buffer);
  mocks.free.mockResolvedValueOnce(10 * 1024 * 1024).mockResolvedValueOnce(0);
  await expect(
    vault.addFiles(id, [
      { name: "one.jpg", type: "image/jpeg", size: 3, arrayBuffer: read } as unknown as File,
      { name: "two.jpg", type: "image/jpeg", size: 3, arrayBuffer: second } as unknown as File,
    ]),
  ).rejects.toThrow("Not enough device storage");
  expect(read).toHaveBeenCalledTimes(1);
  expect(second).not.toHaveBeenCalled();
  expect(mocks.encrypt).toHaveBeenCalledTimes(1);
  expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("vault.store.v3")).toBe(before);
});

it("provisions an import directory once and rejects invalid batch metadata before any plaintext read", async () => {
  const { vault } = await import("./vault-store");
  await vault.setInitialPassword("correct");
  const id = vault.createFolder("Private");
  await vi.waitFor(() =>
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ path: "nova_vault/.nomedia" }),
    ),
  );
  mocks.mkdir.mockClear();
  mocks.writeFile.mockClear();
  const read = vi.fn(async () => new Uint8Array([1, 2, 3]).buffer);
  const source = {
    name: "one.jpg",
    type: "image/jpeg",
    size: 3,
    arrayBuffer: read,
  } as unknown as File;
  await expect(vault.addFiles(id, [source, { ...source, size: NaN }])).rejects.toThrow(
    "read completely",
  );
  expect(read).not.toHaveBeenCalled();
  await vault.addFiles(id, [source, source]);
  expect(mocks.mkdir).toHaveBeenCalledTimes(1);
  expect(
    mocks.writeFile.mock.calls.filter(([opts]) => opts.path === "nova_vault/.nomedia"),
  ).toHaveLength(1);
  expect(mocks.readFile).toHaveBeenCalledTimes(2);
  expect(JSON.parse(localStorage.getItem("vault.store.v3")!).folders[0].files).toHaveLength(2);
});
