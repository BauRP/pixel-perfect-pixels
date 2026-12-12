import type { VaultCryptoSecrets } from "./crypto";

/** The Android envelope contains the PIN verifier and wrapped file key,
 * encrypted again under a non-exportable application Android Keystore key. */
export type DeviceBoundVaultRecord = {
  format: "android-keystore-v1";
  iv: string;
  ciphertext: string;
};

export type VaultKeyRecord = VaultCryptoSecrets | DeviceBoundVaultRecord;

export function isDeviceBoundVaultRecord(value: unknown): value is DeviceBoundVaultRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 3 &&
    record.format === "android-keystore-v1" &&
    typeof record.iv === "string" && /^[A-Za-z0-9+/]{16}$/.test(record.iv) &&
    typeof record.ciphertext === "string" && record.ciphertext.length >= 24 &&
    record.ciphertext.length <= 8192 &&
    /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(record.ciphertext);
}

/** Preserve the existing legacy admission contract, but reject mixed,
 * unknown or malformed versioned records rather than downgrading them. */
export function isLegacyVaultSecrets(value: unknown): value is VaultCryptoSecrets {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return !("format" in record) && !("ciphertext" in record) &&
    ["salt", "wrappedKey", "wrapIv", "verifier", "verifierIv"].every(
      key => typeof record[key] === "string" && record[key].length > 0,
    ) && typeof record.iterations === "number" && Number.isFinite(record.iterations) &&
    record.iterations > 0;
}
