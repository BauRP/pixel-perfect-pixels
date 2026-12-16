import { Capacitor } from "@capacitor/core";
import { SecureVault } from "./native-vault";
import type { VaultCryptoSecrets } from "./crypto";
import {
  isDeviceBoundVaultRecord,
  isLegacyVaultSecrets,
  type DeviceBoundVaultRecord,
} from "./vault-key-record";

/** A missing Android bridge must not silently produce a legacy PIN-only
 * record. The ordinary web build retains its existing local crypto format. */
export function requiresDeviceBoundVault(): boolean {
  return import.meta.env.VITE_CAPACITOR_BUILD === "1" || Capacitor.isNativePlatform();
}

export async function unsealVaultSecrets(
  record: DeviceBoundVaultRecord,
): Promise<VaultCryptoSecrets> {
  if (!requiresDeviceBoundVault() || !isDeviceBoundVaultRecord(record))
    throw new Error("Device-bound Safe key unavailable");
  const result = await SecureVault.unsealVaultMetadata({
    iv: record.iv,
    ciphertext: record.ciphertext,
  });
  if (typeof result?.metadata !== "string" || result.metadata.length > 4096)
    throw new Error("Invalid protected Safe key");
  let decoded: unknown;
  try {
    decoded = JSON.parse(result.metadata);
  } catch {
    throw new Error("Invalid protected Safe key");
  }
  if (!isLegacyVaultSecrets(decoded)) throw new Error("Invalid protected Safe key");
  return decoded;
}

export async function sealVaultSecrets(
  secrets: VaultCryptoSecrets,
): Promise<DeviceBoundVaultRecord> {
  if (!requiresDeviceBoundVault() || !isLegacyVaultSecrets(secrets))
    throw new Error("Device-bound Safe key unavailable");
  const metadata = JSON.stringify(secrets);
  const result = await SecureVault.sealVaultMetadata({ metadata });
  const record: unknown = {
    format: "android-keystore-v1",
    iv: result?.iv,
    ciphertext: result?.ciphertext,
  };
  if (!isDeviceBoundVaultRecord(record)) throw new Error("Invalid protected Safe key");
  // Confirm the actual native key can reopen the new record before replacing
  // the only durable legacy record. No plaintext fallback on native Android.
  const verified = await unsealVaultSecrets(record);
  if (JSON.stringify(verified) !== metadata)
    throw new Error("Protected Safe key verification failed");
  return record;
}
