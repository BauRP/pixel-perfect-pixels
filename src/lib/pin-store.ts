import { useSyncExternalStore } from "react";
import { useVault, vault } from "./vault-store";
import { notifyStoreListeners } from "./store-notify";

// Existing legacy PIN-only records are read for recovery. Once the real
// encrypted vault has authenticated, persist only a setup marker. A second
// fast PIN verifier would undermine the PBKDF2-protected encryption key.

const KEY = "vault.safe.pin.v1";
const SESSION_KEY = "vault.safe.unlocked.session";

type LegacyStored = { salt: string; hash: string };
type Stored = LegacyStored | { format: "encrypted-key-v2" };
let listeners: (() => void)[] = [];
// Invalidates slow PIN hashes when the Safe locks or its PIN changes.
let pinGeneration = 0;
const emit = () => notifyStoreListeners(listeners);

// Missing, unreadable and damaged records have different security meaning.
// Only a genuinely absent record may represent first-time PIN setup.
const UNAVAILABLE = Symbol("PIN record unavailable");
function read(): Stored | null | typeof UNAVAILABLE {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return UNAVAILABLE;
    const value = parsed as Partial<LegacyStored> & { format?: unknown };
    if (value.format === "encrypted-key-v2" && Object.keys(value).length === 1)
      return { format: "encrypted-key-v2" };
    if (typeof value.salt !== "string" || !/^[a-f0-9]{32}$/.test(value.salt) ||
        typeof value.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash)) return UNAVAILABLE;
    return {salt:value.salt,hash:value.hash};
  } catch { return UNAVAILABLE; }
}

async function hash(pin: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(salt + ":" + pin);
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const safePin = {
  hasPin(): boolean { return read() !== null; },
  // Capture before the FIRST await, not after a slow UI hash finishes.
  captureAuthGeneration(): number { return pinGeneration; },
  isAuthGenerationCurrent(token: number): boolean { return token === pinGeneration; },
  async setPin(pin: string): Promise<void> {
    if (!/^\d{4}$/.test(pin)) throw new Error("Invalid PIN");
    // All callers must first authenticate or initialize the AES vault.
    // This marker is not a credential and cannot authorize key creation.
    if (!vault.hasPassword()) throw new Error("Encrypted Safe is not initialized");
    localStorage.setItem(KEY, JSON.stringify({ format: "encrypted-key-v2" }));
    sessionStorage.setItem(SESSION_KEY, "1");
    pinGeneration++;
    emit();
  },
  async verify(pin: string): Promise<boolean> {
    const generation = pinGeneration;
    const s = read();
    if (!s || s === UNAVAILABLE || "format" in s || !/^\d{4}$/.test(pin)) return false;
    const h = await hash(pin, s.salt);
    // A slow hash must never re-enable a session after lock/reset, or
    // after the PIN changes in another window.
    const current = read();
    const ok = generation === pinGeneration && current !== null &&
      current !== UNAVAILABLE && !("format" in current) && current.salt === s.salt &&
      current.hash === s.hash && h === s.hash;
    // Legacy comparison is not authorization to view encrypted data.
    return ok;
  },
  isUnlocked(): boolean {
    if (typeof window === "undefined") return false;
    // Android may restore sessionStorage after WebView/process recreation.
    // Its marker is NOT an encryption key. Never bypass the PIN gate unless
    // the encrypted Safe has a live in-memory AES key as well.
    try {
      return sessionStorage.getItem(SESSION_KEY) === "1" && vault.isUnlocked();
    } catch {
      return false;
    }
  },
  lock(): void {
    pinGeneration++;
    if (typeof window === "undefined") return;
    // Even if the WebView denies sessionStorage access, wipe the live key.
    // A stale marker never constitutes authorization (isUnlocked checks AES).
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* key still locks */ }
    vault.lock();
    emit();
  },
  reset(): void {
    pinGeneration++;
    try { localStorage.removeItem(KEY); }
    finally {
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* key still locks */ }
      vault.lock();
      emit();
    }
  },
};

const SERVER_SNAP = { hasPin: false, unlocked: false };
let cached: { hasPin: boolean; unlocked: boolean } = SERVER_SNAP;

function getSnap() {
  const next = { hasPin: safePin.hasPin(), unlocked: safePin.isUnlocked() };
  if (cached.hasPin === next.hasPin && cached.unlocked === next.unlocked) return cached;
  cached = next;
  return cached;
}

function subscribe(cb: () => void) {
  listeners.push(cb);
  return () => { listeners = listeners.filter((x) => x !== cb); };
}

export function useSafePin() {
  // A real AES unlock/lock changes vault state independently of the PIN
  // session marker, so subscribe to BOTH sources. The stable PIN snapshot
  // prevents repeated React renders when neither source changes.
  useVault((s) => s.unlocked);
  return useSyncExternalStore(subscribe, getSnap, () => SERVER_SNAP);
}
