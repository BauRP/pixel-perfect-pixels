import { safePin } from "./pin-store";
import { vault } from "./vault-store";

type UiPin = Pick<
  typeof safePin,
  "hasPin" | "verify" | "setPin" | "lock" | "captureAuthGeneration" | "isAuthGenerationCurrent"
>;
type EncryptedSafe = Pick<
  typeof vault,
  "hasPassword" | "verifyPassword" | "setInitialPassword" | "isUnlocked" | "lock"
>;

/**
 * A lost UI PIN record must never make an already encrypted Safe inaccessible
 * forever. Repair only after PBKDF2/AES successfully verifies the same PIN.
 * Never regenerate the wrapped file key over existing encrypted media.
 */
export async function establishSafePin(
  pin: string,
  ui: UiPin = safePin,
  secured: EncryptedSafe = vault,
): Promise<boolean> {
  if (!/^\d{4}$/.test(pin)) return false;
  const generation = ui.captureAuthGeneration();
  if (secured.hasPassword()) {
    const accepted = await secured.verifyPassword(pin);
    if (!ui.isAuthGenerationCurrent(generation)) return false;
    if (!accepted) {
      ui.lock();
      return false;
    }
  } else {
    // A legacy PIN-only record (or an unreadable PIN record) is not a blank
    // installation. Never overwrite it through the first-time setup route.
    if (ui.hasPin()) {
      const accepted = await ui.verify(pin);
      if (!ui.isAuthGenerationCurrent(generation)) return false;
      if (!accepted) {
        ui.lock();
        return false;
      }
    }
    await secured.setInitialPassword(pin);
  }
  if (!ui.isAuthGenerationCurrent(generation) || !secured.isUnlocked()) return false;
  try {
    await ui.setPin(pin);
    return secured.isUnlocked();
  } catch (error) {
    // Crypto metadata may already have been saved. On the next visit the
    // setup gate will safely re-verify the existing key and retry UI storage.
    if (ui.isAuthGenerationCurrent(generation)) {
      secured.lock();
      ui.lock();
    }
    throw error;
  }
}

/**
 * The UI hash is only a convenience gate. A successful UI-PIN comparison
 * alone cannot unlock encrypted data. If hashes diverge after a partial
 * password update, only the real AES password can authorize repairing it.
 */
export async function unlockSafeWithPin(
  pin: string,
  ui: UiPin = safePin,
  secured: EncryptedSafe = vault,
): Promise<boolean> {
  if (!/^\d{4}$/.test(pin)) return false;
  const generation = ui.captureAuthGeneration();
  // The legacy fast verifier is needed ONLY for recovery of a PIN-only
  // installation. Existing encrypted records authenticate with AES alone.
  if (!secured.hasPassword()) {
    const uiAccepted = await ui.verify(pin);
    if (!ui.isAuthGenerationCurrent(generation)) return false;
    // Another setup may have completed during the asynchronous hash.
    // Never attempt to replace its existing encryption key.
    if (secured.hasPassword()) return false;
    if (!uiAccepted) {
      ui.lock();
      return false;
    }
    // Recovery after the PIN hash persisted but initial crypto setup failed.
    // Reuse the already-verified UI PIN; never allow an arbitrary replacement.
    try {
      await secured.setInitialPassword(pin);
      if (!ui.isAuthGenerationCurrent(generation) || !secured.isUnlocked()) return false;
      await ui.setPin(pin);
      return secured.isUnlocked();
    } catch (error) {
      if (ui.isAuthGenerationCurrent(generation)) ui.lock();
      throw error;
    }
  }
  // A RAM-unlocked file key does not authorize an OLD UI PIN after a
  // password change. Verify the entered PIN against the CURRENT wrapped
  // AES key every time, even when a different session already unlocked it.
  if (!ui.isAuthGenerationCurrent(generation)) return false;
  const keyAccepted = await secured.verifyPassword(pin);
  if (!ui.isAuthGenerationCurrent(generation)) return false;
  if (!keyAccepted || !secured.isUnlocked()) {
    ui.lock();
    return false;
  }
  // A successful real AES verification authorizes migration of any
  // legacy fast verifier, even when the old UI comparison also matched.
  try {
    await ui.setPin(pin);
  } catch (error) {
    if (ui.isAuthGenerationCurrent(generation)) {
      secured.lock();
      ui.lock();
    }
    throw error;
  }
  return secured.isUnlocked();
}

/** Settings password changes use the wrapped AES key as the authority.
 * A stale or absent UI hash cannot veto the real password, and a partial
 * write must leave both layers locked rather than a misleading open session. */
export async function changeSafePin(
  current: string,
  next: string,
  ui: UiPin & Pick<typeof safePin, "hasPin"> = safePin,
  secured: EncryptedSafe & Pick<typeof vault, "changePassword"> = vault,
): Promise<boolean> {
  if (!/^\d{4}$/.test(next)) return false;
  const generation = ui.captureAuthGeneration();
  try {
    if (secured.hasPassword()) {
      if (!/^\d{4}$/.test(current) || !(await secured.changePassword(current, next))) return false;
    } else {
      if (ui.hasPin() && (!/^\d{4}$/.test(current) || !(await ui.verify(current)))) return false;
      if (!ui.isAuthGenerationCurrent(generation)) return false;
      await secured.setInitialPassword(next);
    }
    if (!ui.isAuthGenerationCurrent(generation)) return false;
    await ui.setPin(next);
    return true;
  } catch (error) {
    if (ui.isAuthGenerationCurrent(generation)) {
      secured.lock();
      ui.lock();
    }
    throw error;
  }
}
