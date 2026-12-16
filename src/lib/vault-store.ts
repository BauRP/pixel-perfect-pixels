import { useStableStoreSelector } from "./store-selector";
import { notifyStoreListeners } from "./store-notify";
import {
  commitStateAfterPersistence,
  parseVaultMetadata,
  isSafeVaultId,
  isSafeVaultBlobPath,
} from "./vault-transaction";
import { createSecureId } from "./secure-id";
import { isSafeOperationCurrent } from "./vault-lifecycle";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { readFileBytes } from "./file-bytes";
import { matchesCanonicalBase64 } from "./base64-batching";
import {
  VAULT_STREAM_MIN_BYTES,
  VAULT_CHUNK_BYTES,
  writeVaultCipherChunks,
  writeVaultCipherBytes,
} from "./vault-cipher-stream";
import { createSafeCipherPullReader } from "./vault-cipher-pull";
import {
  isNative,
  ensurePrivateVaultDir,
  getNativeStorageFreeBytes,
  SecureVault,
} from "./native-vault";

import { safeImportHasSpace } from "./safe-import-space";
import {
  initVaultSecrets,
  unlockVault,
  rewrapWithNewPassword,
  encryptBytes,
  encryptCipherBytes,
  decryptBytes,
  decryptCipherBytes,
} from "./crypto";
import { isDeviceBoundVaultRecord, type VaultKeyRecord } from "./vault-key-record";
import {
  requiresDeviceBoundVault,
  sealVaultSecrets,
  unsealVaultSecrets,
} from "./device-bound-vault";

const pullPrivateCipher = createSafeCipherPullReader((request) =>
  SecureVault.readPrivateCipherChunk(request),
);

// Nova Gallery — encrypted vault store.
//
// Zero plain-text guarantee:
//  * Password bytes are NEVER persisted. Only the PBKDF2 salt and a
//    random-nonce AES-GCM verifier ciphertext live on disk.
//  * File bytes are ALWAYS encrypted with AES-256-GCM under a random
//    per-vault file key. That file key is itself wrapped under the
//    password-derived KEK. The unwrapped key exists only in RAM while
//    the vault is unlocked and is dropped on lock().
//  * Android additionally protects the PIN verifier and wrapped file key
//    with an application Android Keystore envelope. Legacy records migrate
//    only after authenticating the existing PIN and verifying the envelope.
//    The web build keeps the original PIN-derived wrapping.

export type EncryptedFile = {
  id: string;
  name: string;
  size: number; // original plaintext byte length
  type: string;
  addedAt: number;
  iv: string; // b64
  /** b64 AES-256-GCM ciphertext — used on web where there is no private FS. */
  cipher?: string;
  /**
   * Path (relative to the app's PRIVATE internal data directory) of the
   * encrypted blob on native builds. The directory carries a .nomedia
   * marker and lives inside app-scoped storage, so no system indexer or
   * file manager can reach it.
   */
  blobPath?: string;
  /**
   * Absolute public-storage path the file was imported from. Kept so the
   * Safe can restore the media back to its exact original folder.
   */
  origPath?: string;
};
export type VaultFolder = {
  id: string;
  name: string;
  createdAt: number;
  files: EncryptedFile[];
};

type State = {
  folders: VaultFolder[];
  crypto: VaultKeyRecord | null;
  biometricsEnabled: boolean;
  theme: "system" | "light" | "dark";
  unlocked: boolean;
};

const KEY = "vault.store.v3";
const DEFAULT: State = {
  folders: [],
  crypto: null,
  biometricsEnabled: false,
  theme: "dark",
  unlocked: false,
};

let state: State = DEFAULT;
let hydrated = false;
// Preserve any unreadable encrypted Safe index instead of overwriting it.
let hydrationError: Error | null = null;
// Only an initial storage access exception may be retried in-session.
// A malformed durable index is never treated as a transient first launch.
let hydrationReadFailed = false;
let listeners: (() => void)[] = [];

// Unwrapped AES-GCM file key — RAM only, never persisted, wiped on lock().
let liveFileKey: CryptoKey | null = null;
// Any lock, unlock or password update invalidates pending async operations.
// Never allow a completed PBKDF2/decrypt request to reopen a locked Safe.
let keyEpoch = 0;

// While Android publishes a restored photo/video, the encrypted original is
// the only verified copy. Prevent any other screen from deleting its folder
// or file until the native write has succeeded or failed.
const pendingRestores = new Set<string>();
const pendingImports = new Map<string, number>();
const folderHasPendingImport = (id: string) => (pendingImports.get(id) ?? 0) > 0;
const restoreId = (folderId: string, fileId: string) => folderId + "/" + fileId;
const folderHasPendingRestore = (folderId: string) =>
  [...pendingRestores].some((id) => id.startsWith(folderId + "/"));

function persist(next: State) {
  if (typeof window === "undefined") return;
  const { unlocked: _u, ...rest } = next;
  void _u;
  localStorage.setItem(KEY, JSON.stringify(rest));
}
function hydrate(retryReadFailure = false) {
  if (typeof window === "undefined" || (hydrated && !(retryReadFailure && hydrationReadFailed)))
    return;
  const recovering = hydrated && hydrationReadFailed;
  hydrated = true;
  const unreadable = () =>
    new Error("Safe metadata could not be read; changes are blocked to protect your files");
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    hydrationReadFailed = true;
    hydrationError = unreadable();
    return;
  }
  // Once an initial read failed, absence alone cannot establish that
  // existing ciphertext has no index. Keep setup blocked for this session.
  if (recovering && raw === null) return;
  hydrationReadFailed = false;
  try {
    if (raw !== null) state = parseVaultMetadata(raw, DEFAULT);
    hydrationError = null;
  } catch {
    // No raw metadata or private filenames in the diagnostic message.
    hydrationError = unreadable();
  }
  if (recovering && !hydrationError) emit();
}
function emit() {
  notifyStoreListeners(listeners);
}
/** The PIN screen is not the security boundary: operations against encrypted
 * disk data must independently enforce the in-memory file key. */
function requireUnlockedSafe(): void {
  hydrate();
  if (hydrationError) throw hydrationError;
  if (!state.unlocked || !liveFileKey) throw new Error("Vault is locked");
}
function set(mut: (s: State) => State) {
  // Always load existing metadata even when the first action happens
  // before any React component subscribes to the store.
  hydrate();
  if (hydrationError) throw hydrationError;
  // An Android WebView can reject localStorage writes (quota, I/O, browser
  // profile trouble). Never publish a mutation unless its metadata was
  // durably persisted. Otherwise deletion can erase ciphertext while the
  // old index still references it after a restart.
  state = commitStateAfterPersistence(state, mut, persist);
  emit();
}
function setTransient(mut: (s: State) => State) {
  // Only the unlocked flag is changed. It is deliberately NEVER saved
  // to disk; locking must work even when localStorage is unavailable.
  hydrate();
  state = mut(state);
  emit();
}

function subscribeVault(cb: () => void) {
  listeners.push(cb);
  return () => {
    listeners = listeners.filter((x) => x !== cb);
  };
}

export function useVault<T>(sel: (s: State) => T): T {
  return useStableStoreSelector(
    subscribeVault,
    () => {
      hydrate();
      return state;
    },
    () => DEFAULT,
    sel,
  );
}

// Private, non-indexable vault root inside the app's internal storage.
export const VAULT_DIR = "nova_vault";

async function ensureNativeVaultDir(folderId: string): Promise<void> {
  await ensurePrivateVaultDir();
  const dir = `${VAULT_DIR}/${folderId}`;
  try {
    await Filesystem.mkdir({ path: dir, directory: Directory.Data, recursive: true });
  } catch {
    /* already exists */
  }
  // Belt-and-braces: a .nomedia marker at the vault root.
  try {
    await Filesystem.writeFile({
      path: `${VAULT_DIR}/.nomedia`,
      data: "",
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  } catch {
    /* ignore */
  }
}

async function writeBlob(
  folderId: string,
  id: string,
  cipherB64: string,
  assertCurrent: () => void,
): Promise<string> {
  const path = `${VAULT_DIR}/${folderId}/${id}.enc`;
  if (cipherB64.length >= (VAULT_STREAM_MIN_BYTES / 3) * 4) {
    // Do not queue another write until the actual previous write resolved.
    // A failed or retired partial blob remains unindexed and is rolled back.
    await writeVaultCipherChunks(
      cipherB64,
      (data, append) =>
        append
          ? Filesystem.appendFile({ path, data, directory: Directory.Data })
          : Filesystem.writeFile({ path, data, directory: Directory.Data, recursive: true }),
      assertCurrent,
    );
  } else {
    await Filesystem.writeFile({
      path,
      data: cipherB64,
      directory: Directory.Data,
      recursive: true,
    });
    assertCurrent();
  }
  return path;
}

async function readBlob(path: string): Promise<string> {
  if (!isSafeVaultBlobPath(path)) throw new Error("Unsafe Safe encrypted file path");
  const res = await Filesystem.readFile({ path, directory: Directory.Data });
  if (typeof res?.data === "string") return res.data;
  if (res?.data instanceof Blob) {
    // Blob.text() is absent on some supported Android WebViews.
    const reader = new FileReader();
    return new Promise<string>((resolve, reject) => {
      reader.onload = () =>
        typeof reader.result === "string"
          ? resolve(reader.result)
          : reject(new Error("Encrypted data missing"));
      reader.onerror = reader.onabort = () => reject(new Error("Encrypted data missing"));
      try {
        reader.readAsText(res.data as Blob);
      } catch (error) {
        reject(error);
      }
    });
  }
  throw new Error("Encrypted data missing");
}

async function removeBlob(path?: string): Promise<void> {
  if (!isSafeVaultBlobPath(path) || !isNative()) return;
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch {
    /* best-effort cleanup of unindexed ciphertext */
  }
}

async function removeFolderBlobs(folder: VaultFolder): Promise<void> {
  if (!isNative() || !isSafeVaultId(folder.id)) return;
  try {
    await Filesystem.rmdir({
      path: `${VAULT_DIR}/${folder.id}`,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    for (const f of folder.files) await removeBlob(f.blobPath);
  }
}

export const vault = {
  // ── folders ────────────────────────────────────────────────
  createFolder: (name: string): string => {
    requireUnlockedSafe();
    const id = createSecureId();
    set((s) => ({ ...s, folders: [...s.folders, { id, name, createdAt: Date.now(), files: [] }] }));
    // Provision the private, .nomedia-guarded directory for this folder
    // right away so ANY user-created folder is vault-backed, not just a
    // hardcoded one.
    if (isNative())
      void ensureNativeVaultDir(id).catch(() => {
        // Empty folder metadata is durable; a subsequent import retries the
        // directory creation and verifies its encrypted write.
        console.warn("[Vault] private folder provisioning unavailable");
      });
    return id;
  },
  deleteFolder: (id: string) => {
    requireUnlockedSafe();
    if (folderHasPendingRestore(id)) throw new Error("Safe folder is being restored");
    if (folderHasPendingImport(id)) throw new Error("Safe folder is being imported");
    const folder = state.folders.find((f) => f.id === id);
    if (!folder) return;
    // Commit the index first. On a storage failure the ciphertext remains
    // untouched and accessible, rather than permanently lost.
    set((s) => ({ ...s, folders: s.folders.filter((f) => f.id !== id) }));
    void removeFolderBlobs(folder);
  },
  renameFolder: (id: string, name: string) => {
    requireUnlockedSafe();
    set((s) => ({
      ...s,
      folders: s.folders.map((f) => (f.id === id ? { ...f, name } : f)),
    }));
  },

  // ── files (always encrypted at rest) ────────────────────────
  addFiles: async (
    folderId: string,
    files: File[],
    meta?: { origPath?: string }[],
  ): Promise<void> => {
    hydrate();
    const importKey = liveFileKey;
    const importEpoch = keyEpoch;
    if (hydrationError) throw hydrationError;
    if (!importKey || !state.unlocked) throw new Error("Vault is locked");
    if (!state.folders.some((f) => f.id === folderId))
      throw new Error("Vault folder no longer exists");
    if (files.length === 0) return;
    // Validate the entire input before allocating even the first plaintext.
    if (files.some((f) => !Number.isSafeInteger(f.size) || f.size < 0))
      throw new Error("Selected file could not be read completely");
    pendingImports.set(folderId, (pendingImports.get(folderId) ?? 0) + 1);
    const encrypted: EncryptedFile[] = [];
    const writtenBlobs: string[] = [];
    // Cancel at every awaited boundary. Previously a lock during a large
    // batch still read and encrypted the remaining files before rollback:
    // that kept gigabytes of private media in memory for no useful purpose.
    const assertCurrent = () => {
      if (
        !isSafeOperationCurrent(importEpoch, keyEpoch) ||
        liveFileKey !== importKey ||
        !state.unlocked
      )
        throw new Error("Vault was locked during import");
      if (!state.folders.some((f) => f.id === folderId))
        throw new Error("Vault folder was removed during import");
    };
    try {
      if (isNative()) {
        // An import is not allowed to consume the last device bytes and
        // leave a half-written encrypted copy. Unknown capacity retains the
        // existing robust write/rollback path, never deletes originals.
        const free = await getNativeStorageFreeBytes();
        assertCurrent();
        if (
          !safeImportHasSpace(
            free,
            files.map((f) => f.size),
          )
        )
          throw new Error("Not enough device storage to safely import into Safe");
        await ensureNativeVaultDir(folderId);
        assertCurrent();
      }
      for (let i = 0; i < files.length; i++) {
        assertCurrent();
        const f = files[i];
        if (i > 0 && isNative()) {
          // Free space can change during a long import. Check the next file
          // before allocating plaintext, not after another large encryption.
          const free = await getNativeStorageFreeBytes();
          assertCurrent();
          if (!safeImportHasSpace(free, [f.size]))
            throw new Error("Not enough device storage to safely import into Safe");
        }
        const native = isNative();
        const largeNative = native && f.size >= VAULT_STREAM_MIN_BYTES;
        const buf = await readFileBytes(f);
        // Keep the complete WebCrypto buffers only as long as required.
        // Large Android imports never encode a complete ciphertext string.
        const result = await (async () => {
          try {
            assertCurrent();
            if (!Number.isSafeInteger(f.size) || f.size < 0 || buf.byteLength !== f.size)
              throw new Error("Selected file could not be read completely");
            return largeNative
              ? await encryptCipherBytes(buf, importKey, assertCurrent)
              : await encryptBytes(buf, importKey, assertCurrent);
          } finally {
            new Uint8Array(buf).fill(0);
          }
        })();
        const iv = result.iv;
        assertCurrent();
        const id = createSecureId();
        let blobPath: string | undefined;
        let inlineCipher = "cipher" in result ? result.cipher : undefined;
        if (native) {
          blobPath = `${VAULT_DIR}/${folderId}/${id}.enc`;
          writtenBlobs.push(blobPath);
          const path = blobPath;
          if ("bytes" in result) {
            try {
              await writeVaultCipherBytes(
                result.bytes,
                (data, append) =>
                  append
                    ? Filesystem.appendFile({ path, data, directory: Directory.Data })
                    : Filesystem.writeFile({
                        path,
                        data,
                        directory: Directory.Data,
                        recursive: true,
                      }),
                assertCurrent,
              );
              const expected = new Uint8Array(result.bytes);
              await pullPrivateCipher(
                path,
                expected.length,
                (bytes, offset) => {
                  for (let index = 0; index < bytes.length; index++) {
                    if (bytes.charCodeAt(index) !== expected[offset + index])
                      throw Error("Encrypted Safe copy could not be verified");
                  }
                },
                assertCurrent,
              );
            } finally {
              new Uint8Array(result.bytes).fill(0);
            }
          } else {
            const cipher = result.cipher;
            await writeBlob(folderId, id, cipher, assertCurrent);
            assertCurrent();
            if (cipher.length >= (VAULT_STREAM_MIN_BYTES / 3) * 4) {
              const size =
                (cipher.length / 4) * 3 -
                (cipher.endsWith("==") ? 2 : cipher.endsWith("=") ? 1 : 0);
              await pullPrivateCipher(
                path,
                size,
                (bytes, offset) => {
                  const reference = atob(
                    cipher.slice(
                      Math.floor(offset / 3) * 4,
                      Math.ceil((offset + bytes.length) / 3) * 4,
                    ),
                  );
                  for (let index = 0; index < bytes.length; index++) {
                    if (bytes.charCodeAt(index) !== reference.charCodeAt(index + (offset % 3)))
                      throw Error("Encrypted Safe copy could not be verified");
                  }
                },
                assertCurrent,
              );
            } else {
              const storedCipher = await readBlob(path);
              assertCurrent();
              if (!(await matchesCanonicalBase64(storedCipher, cipher, assertCurrent)))
                throw new Error("Encrypted Safe copy could not be verified");
            }
          }
          assertCurrent();
          inlineCipher = undefined;
        }
        encrypted.push({
          id,
          name: f.name,
          size: f.size,
          type: f.type || "application/octet-stream",
          addedAt: Date.now(),
          iv,
          ...(inlineCipher ? { cipher: inlineCipher } : {}),
          ...(blobPath ? { blobPath } : {}),
          ...(meta?.[i]?.origPath ? { origPath: meta[i]!.origPath } : {}),
        });
      }
      // Both the encryption key and folder must still belong to this import.
      assertCurrent();
      set((s) => ({
        ...s,
        folders: s.folders.map((f) =>
          f.id === folderId ? { ...f, files: [...encrypted, ...f.files] } : f,
        ),
      }));
    } catch (error) {
      // No metadata commit happened: safe to remove only this attempted
      // import's newly written ciphertext. Existing Safe files untouched.
      for (const blobPath of writtenBlobs) await removeBlob(blobPath);
      throw error;
    } finally {
      const count = (pendingImports.get(folderId) ?? 1) - 1;
      if (count > 0) pendingImports.set(folderId, count);
      else pendingImports.delete(folderId);
    }
  },
  deleteFile: (folderId: string, fileId: string) => {
    requireUnlockedSafe();
    if (pendingRestores.has(restoreId(folderId, fileId)))
      throw new Error("Safe file is being restored");
    const target = state.folders.find((f) => f.id === folderId)?.files.find((x) => x.id === fileId);
    if (!target) return;
    set((s) => ({
      ...s,
      folders: s.folders.map((f) =>
        f.id === folderId ? { ...f, files: f.files.filter((x) => x.id !== fileId) } : f,
      ),
    }));
    if (target.blobPath) void removeBlob(target.blobPath);
  },
  /** Hold an encrypted original against concurrent deletion during an
   * asynchronous restore. The caller MUST release it in finally, including
   * on lock, navigation or a failed native restore. Never persisted. */
  beginFileRestore: (folderId: string, fileId: string): (() => void) => {
    requireUnlockedSafe();
    if (
      !state.folders.some(
        (folder) => folder.id === folderId && folder.files.some((file) => file.id === fileId),
      )
    )
      throw new Error("Safe file no longer exists");
    const id = restoreId(folderId, fileId);
    if (pendingRestores.has(id)) throw new Error("Safe file is already being restored");
    pendingRestores.add(id);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      pendingRestores.delete(id);
    };
  },
  /** Decrypt an encrypted file into a Blob for viewing. Requires unlock. */
  decryptFile: async (
    file: EncryptedFile,
    assertAuthorized: () => void = () => {},
  ): Promise<Blob> => {
    requireUnlockedSafe();
    const key = liveFileKey;
    const epoch = keyEpoch;
    if (!key || !state.unlocked) throw new Error("Vault is locked");
    // Reject stale viewers and fake descriptors before touching ciphertext.
    // Folder/file index updates are immutable. Avoid traversing every Safe
    // entry for each 256 KiB decode chunk of a large video, but revalidate
    // immediately whenever the index array is replaced.
    let checkedFolders: typeof state.folders | undefined;
    let indexed = false;
    const stillIndexed = () => {
      if (checkedFolders !== state.folders) {
        checkedFolders = state.folders;
        indexed = checkedFolders.some((folder) =>
          folder.files.some(
            (entry) =>
              entry.id === file.id &&
              entry.iv === file.iv &&
              entry.cipher === file.cipher &&
              entry.blobPath === file.blobPath &&
              entry.type === file.type &&
              entry.size === file.size,
          ),
        );
      }
      return indexed;
    };
    const assertCurrent = () => {
      assertAuthorized();
      if (!isSafeOperationCurrent(epoch, keyEpoch) || liveFileKey !== key || !state.unlocked)
        throw new Error("Vault was locked during preview");
      if (!stillIndexed()) throw new Error("Safe file no longer exists");
    };
    assertCurrent();
    let plain: ArrayBuffer;
    if (
      file.blobPath &&
      isNative() &&
      Number.isSafeInteger(file.size) &&
      file.size >= VAULT_STREAM_MIN_BYTES
    ) {
      const path = file.blobPath;
      if (!isSafeVaultBlobPath(path)) throw new Error("Unsafe Safe encrypted file path");
      // Do not allocate based solely on an untrusted/corrupt index size.
      const expectedBytes = file.size + 16;
      const stat = await Filesystem.stat({ path, directory: Directory.Data });
      assertCurrent();
      if (!Number.isSafeInteger(expectedBytes) || stat.size !== expectedBytes)
        throw Error("Encrypted Safe file length does not match its index");
      let ciphertext: Uint8Array<ArrayBuffer> | undefined;
      try {
        await pullPrivateCipher(
          path,
          expectedBytes,
          (bytes, offset) => {
            ciphertext ??= new Uint8Array(expectedBytes);
            for (let index = 0; index < bytes.length; index++)
              ciphertext[offset + index] = bytes.charCodeAt(index);
          },
          assertCurrent,
        );
        if (!ciphertext) throw Error("Encrypted data missing");
        assertCurrent();
        plain = await decryptCipherBytes(file.iv, ciphertext.buffer, key, assertCurrent);
      } finally {
        ciphertext?.fill(0);
      }
    } else {
      const cipher = file.blobPath ? await readBlob(file.blobPath) : file.cipher;
      assertCurrent();
      if (!cipher) throw new Error("Encrypted data missing");
      plain = await decryptBytes(file.iv, cipher, key, assertCurrent);
    }
    try {
      assertCurrent();
      if (!Number.isSafeInteger(file.size) || file.size < 0 || plain.byteLength !== file.size)
        throw new Error("Decrypted Safe file length does not match its index");
      // Blob snapshots its input. Retire the extra plaintext buffer once the
      // authorized viewer owns its Blob, or immediately if admission failed.
      return new Blob([plain], { type: file.type });
    } finally {
      new Uint8Array(plain).fill(0);
    }
  },

  // ── password / lock ────────────────────────────────────────
  hasPassword: (): boolean => {
    // Explicit authentication must resolve a recoverable initial storage
    // failure BEFORE choosing the setup versus existing-key path.
    hydrate(true);
    if (hydrationError) throw hydrationError;
    return state.crypto !== null;
  },
  /** Initial password setup — creates the vault crypto material. */
  setInitialPassword: async (password: string): Promise<void> => {
    hydrate(true);
    if (hydrationError) throw hydrationError;
    if (state.crypto) throw new Error("Password already set — use changePassword");
    const startingEpoch = keyEpoch;
    const { secrets, fileKey } = await initVaultSecrets(password);
    if (!isSafeOperationCurrent(startingEpoch, keyEpoch) || state.crypto)
      throw new Error("Safe changed while setting the password");
    const record = requiresDeviceBoundVault() ? await sealVaultSecrets(secrets) : secrets;
    if (!isSafeOperationCurrent(startingEpoch, keyEpoch) || state.crypto)
      throw new Error("Safe changed while setting the password");
    // If the new verifier/wrapped key cannot be persisted, do not leave
    // the Safe "unlocked" with an unpersisted password setup.
    const previousKey = liveFileKey;
    liveFileKey = fileKey;
    try {
      set((s) => ({ ...s, crypto: record, unlocked: true }));
      keyEpoch++;
    } catch (error) {
      liveFileKey = previousKey;
      throw error;
    }
  },
  /** Change password — re-wraps the file key without re-encrypting files. */
  changePassword: async (oldPassword: string, newPassword: string): Promise<boolean> => {
    hydrate(true);
    if (hydrationError) throw hydrationError;
    const originalCrypto = state.crypto;
    const epoch = keyEpoch;
    if (!originalCrypto) return false;
    const secrets = isDeviceBoundVaultRecord(originalCrypto)
      ? await unsealVaultSecrets(originalCrypto)
      : originalCrypto;
    if (!isSafeOperationCurrent(epoch, keyEpoch, originalCrypto, state.crypto)) return false;
    const next = await rewrapWithNewPassword(oldPassword, newPassword, secrets);
    if (!next || !isSafeOperationCurrent(epoch, keyEpoch, originalCrypto, state.crypto))
      return false;
    const record =
      requiresDeviceBoundVault() || isDeviceBoundVaultRecord(originalCrypto)
        ? await sealVaultSecrets(next)
        : next;
    if (!isSafeOperationCurrent(epoch, keyEpoch, originalCrypto, state.crypto)) return false;
    set((s) => ({ ...s, crypto: record }));
    keyEpoch++;
    return true;
  },
  /** Verify password + unlock the vault. Returns true on success. */
  verifyPassword: async (password: string): Promise<boolean> => {
    hydrate(true);
    if (hydrationError) throw hydrationError;
    const originalCrypto = state.crypto;
    const epoch = keyEpoch;
    if (!originalCrypto) return false;
    const secrets = isDeviceBoundVaultRecord(originalCrypto)
      ? await unsealVaultSecrets(originalCrypto)
      : originalCrypto;
    if (!isSafeOperationCurrent(epoch, keyEpoch, originalCrypto, state.crypto)) return false;
    const key = await unlockVault(password, secrets);
    if (!key || !isSafeOperationCurrent(epoch, keyEpoch, originalCrypto, state.crypto))
      return false;
    if (requiresDeviceBoundVault() && !isDeviceBoundVaultRecord(originalCrypto)) {
      // A correct legacy PIN authenticates the original file key. Only a
      // verified native envelope may replace its persistent metadata. No
      // encrypted media are rewritten; a failed save leaves the old record.
      const protectedRecord = await sealVaultSecrets(secrets);
      if (!isSafeOperationCurrent(epoch, keyEpoch, originalCrypto, state.crypto)) return false;
      set((s) => ({ ...s, crypto: protectedRecord }));
      if (!isSafeOperationCurrent(epoch, keyEpoch, protectedRecord, state.crypto)) return false;
    }
    liveFileKey = key;
    keyEpoch++;
    setTransient((s) => ({ ...s, unlocked: true }));
    return true;
  },
  /** Sync check — true when the in-memory file key is available. */
  isUnlocked: (): boolean => liveFileKey !== null && state.unlocked,
  /** Capture the current authorization generation before any asynchronous
   * decrypt/restore operation. A lock or password change makes it stale.
   * Tokens are not keys and must never substitute for checking the PIN UI. */
  captureAccessToken: (): number | null =>
    liveFileKey !== null && state.unlocked ? keyEpoch : null,
  isAccessTokenCurrent: (token: number | null): boolean =>
    token !== null &&
    liveFileKey !== null &&
    state.unlocked &&
    isSafeOperationCurrent(token, keyEpoch),
  unlock: () => {
    // Never resurrect unlock state when the encryption key is absent.
    if (liveFileKey) setTransient((s) => ({ ...s, unlocked: true }));
  },
  lock: () => {
    // Locking invalidates *all* pending crypto operations, including unlock.
    keyEpoch++;
    liveFileKey = null;
    setTransient((s) => ({ ...s, unlocked: false }));
  },

  // ── preferences ────────────────────────────────────────────
  setBiometrics: (b: boolean) => set((s) => ({ ...s, biometricsEnabled: b })),
  setTheme: (t: State["theme"]) => set((s) => ({ ...s, theme: t })),
};

export function totalBytes(folders: VaultFolder[]) {
  return folders.reduce((a, f) => a + f.files.reduce((b, x) => b + x.size, 0), 0);
}
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
