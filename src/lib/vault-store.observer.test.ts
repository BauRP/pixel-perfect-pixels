import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  subscribers: [] as Array<() => void>,
  writeFile: vi.fn(), deleteFile: vi.fn(), mkdir: vi.fn(),
  encrypt: vi.fn(), init: vi.fn(),
}));
vi.mock("./store-selector", () => ({
  useStableStoreSelector: (subscribe: (cb: () => void) => unknown, get: () => unknown, _server: unknown, select: (s: unknown) => unknown) => {
    const observer = mocks.subscribers.shift();
    if (observer) subscribe(observer);
    return select(get());
  },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Data: "DATA" }, Encoding: { UTF8: "utf8" },
  Filesystem: { writeFile: mocks.writeFile, deleteFile: mocks.deleteFile, mkdir: mocks.mkdir },
}));
vi.mock("./native-vault", () => ({
  isNative: () => true, ensurePrivateVaultDir: async () => {},
  getNativeStorageFreeBytes: async () => null,
}));
vi.mock("./crypto", () => ({
  initVaultSecrets: mocks.init, encryptBytes: mocks.encrypt,
  unlockVault: vi.fn(), rewrapWithNewPassword: vi.fn(), decryptBytes: vi.fn(),
}));
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks(); localStorage.clear();
  mocks.subscribers.length = 0;
  mocks.init.mockResolvedValue({fileKey: {}, secrets: {
    salt: "salt", iterations: 210000, wrappedKey: "key", wrapIv: "iv",
    verifier: "verifier", verifierIv: "iv",
  }});
  mocks.encrypt.mockResolvedValue({iv: "iv", cipher: "encrypted"});
  mocks.writeFile.mockResolvedValue({uri: "file:///private"});
});
describe("Safe storage commit independent of UI observers", () => {
  it("retains committed native ciphertext when an observer throws and notifies the next observer", async () => {
    const { vault, useVault } = await import("./vault-store");
    await vault.setInitialPassword("correct");
    const folder = vault.createFolder("Private");
    const bad = vi.fn(() => { throw new Error("view failed"); });
    const good = vi.fn();
    mocks.subscribers.push(bad, good);
    useVault(s => s.unlocked);
    useVault(s => s.folders);
    const file = {name: "photo.jpg", size: 3, type: "image/jpeg",
      arrayBuffer: async () => new Uint8Array([1,2,3]).buffer} as File;
    await expect(vault.addFiles(folder, [file])).resolves.toBeUndefined();
    const saved = JSON.parse(localStorage.getItem("vault.store.v3")!);
    const path = saved.folders[0].files[0].blobPath;
    expect(mocks.writeFile).toHaveBeenCalledWith(expect.objectContaining({path, data: "encrypted"}));
    expect(mocks.deleteFile).not.toHaveBeenCalled();
    expect(good).toHaveBeenCalledTimes(1);
    expect(() => vault.lock()).not.toThrow();
    expect(vault.isUnlocked()).toBe(false);
    expect(good).toHaveBeenCalledTimes(2);
  });
});
