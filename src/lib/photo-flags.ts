import { useSyncExternalStore } from "react";
import { persistentPhotoFlagKey } from "./photo-flag-key";
import { notifyStoreListeners } from "./store-notify";

// Per-item local flags: protection-from-deletion and rename overrides.
// Persisted flags have one stable snapshot for React's useSyncExternalStore:
// allocating a new object on every getSnapshot() causes an infinite re-render.
const PROT_KEY = "vault.photo.protected.v1";
const NAME_KEY = "vault.photo.names.v1";

type ProtectedSet = Record<string, true>;
type NameMap = Record<string, string>;
type PhotoFlagsSnapshot = { prot: ProtectedSet; names: NameMap };

const SERVER_SNAPSHOT: PhotoFlagsSnapshot = { prot: {}, names: {} };
let cached: PhotoFlagsSnapshot | null = null;
let protectionReadable = true;
let namesReadable = true;
const listeners = new Set<() => void>();

function readEntries<T extends true | string>(
  key: string, valid: (v: unknown) => v is T,
): Record<string, T> | null {
  if (typeof window === "undefined") return {};
  let stored: string | null;
  try { stored = localStorage.getItem(key); }
  catch { return null; }
  try {
    const raw: unknown = JSON.parse(stored ?? "{}");
    if (raw === null || typeof raw !== "object" || Array.isArray(raw))
      return null;
    // Do not trust prototype properties or malformed legacy data.
    const result: Record<string, T> = Object.create(null);
    for (const [id, value] of Object.entries(raw)) {
      if (valid(value)) result[id] = value;
      else if (key !== PROT_KEY || value !== false) {
        // A damaged entry is not a valid base for replacing the entire map.
        // Explicit legacy false remains valid absence of protection;
        // malformed names must not erase existing overrides on write.
        return null;
      }
    }
    // Old versions keyed flags by the full scanned ID (URI:size:mtime).
    // Construct stable aliases in memory without silently rewriting storage
    // or dropping any of the user's previously saved photo settings.
    for (const id of Object.keys(result)) {
      const stable = persistentPhotoFlagKey(id);
      if (stable !== id && !Object.prototype.hasOwnProperty.call(result, stable))
        result[stable] = result[id];
    }
    return result;
  } catch {
    return null;
  }
}

function readProt(): ProtectedSet | null {
  return readEntries(PROT_KEY, (v): v is true => v === true);
}

function readNames(): NameMap | null {
  return readEntries(NAME_KEY, (v): v is string => typeof v === "string");
}

export function getPhotoFlagsSnapshot(): PhotoFlagsSnapshot {
  if (cached === null) {
    const prot = readProt(), names = readNames();
    protectionReadable = prot !== null;
    namesReadable = names !== null;
    cached = { prot: prot ?? {}, names: names ?? {} };
  }
  return cached;
}

function emit() { notifyStoreListeners(listeners); }

/** A temporary storage access failure is not an instruction to remove
 * protection or overwrite existing names. Retain the last durable maps. */
function sameFlags<T extends true | string>(a: Record<string,T>, b: Record<string,T>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(b,key) && a[key] === b[key]);
}

function refreshFlags(key: string | null) {
  const previous = getPhotoFlagsSnapshot();
  let prot = previous.prot, names = previous.names;
  if (key === null || key === PROT_KEY) {
    const value = readProt();
    protectionReadable = value !== null;
    if (value !== null && !sameFlags(prot,value)) prot = value;
  }
  if (key === null || key === NAME_KEY) {
    const value = readNames();
    namesReadable = value !== null;
    if (value !== null && !sameFlags(names,value)) names = value;
  }
  if (prot !== previous.prot || names !== previous.names) {
    cached = { prot, names };
    emit();
  }
}

function updatedByAnotherTab(event: StorageEvent) {
  if (event.key !== null && event.key !== PROT_KEY && event.key !== NAME_KEY) return;
  refreshFlags(event.key);
}

function recoverFlagsOnFocus() {
  // WebView suspension or a period without subscribers may drop storage
  // events even if both cached maps were previously readable.
  refreshFlags(null);
}

function recoverFlagsOnVisible() {
  if (document.visibilityState === "visible") recoverFlagsOnFocus();
}

function subscribe(listener: () => void) {
  const first = listeners.size === 0;
  listeners.add(listener);
  if (first && typeof window !== "undefined") {
    window.addEventListener("storage", updatedByAnotherTab);
    window.addEventListener("focus", recoverFlagsOnFocus);
    window.addEventListener("pageshow", recoverFlagsOnFocus);
    document.addEventListener("visibilitychange", recoverFlagsOnVisible);
    refreshFlags(null);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", updatedByAnotherTab);
      window.removeEventListener("focus", recoverFlagsOnFocus);
      window.removeEventListener("pageshow", recoverFlagsOnFocus);
      document.removeEventListener("visibilitychange", recoverFlagsOnVisible);
    }
  };
}

/** Remove superseded legacy IDs when a flag is explicitly changed.
 * Otherwise a previous "protected" record could reappear on reload after
 * the user has removed protection for a rescanned Android photograph. */
function clearOldPhotoFlagKeys<T>(map: Record<string, T>, id: string): string {
  const stable = persistentPhotoFlagKey(id);
  for (const candidate of Object.keys(map)) {
    if (candidate !== stable && persistentPhotoFlagKey(candidate) === stable)
      delete map[candidate];
  }
  return stable;
}

function writeProt(v: ProtectedSet) {
  // Do not publish success if localStorage rejects a write.
  localStorage.setItem(PROT_KEY, JSON.stringify(v));
  cached = { ...getPhotoFlagsSnapshot(), prot: v };
  emit();
}

function writeNames(v: NameMap) {
  localStorage.setItem(NAME_KEY, JSON.stringify(v));
  cached = { ...getPhotoFlagsSnapshot(), names: v };
  emit();
}

export const photoFlags = {
  /** Re-read once at the start of a destructive operation and again before
   * each native batch. The Safe may be open without a gallery subscriber. */
  refreshProtection(): boolean {
    refreshFlags(PROT_KEY);
    return protectionReadable;
  },
  isProtected(id: string): boolean {
    const snapshot = getPhotoFlagsSnapshot();
    // A blocked read cannot authorize irreversible deletion. All destructive
    // callers already consult this method immediately before their request.
    return !protectionReadable || Object.prototype.hasOwnProperty.call(snapshot.prot,
      persistentPhotoFlagKey(id));
  },
  setProtected(id: string, v: boolean): void {
    refreshFlags(PROT_KEY);
    if (!protectionReadable) throw new Error("Photo protection storage unavailable");
    const m: ProtectedSet = Object.assign(Object.create(null), getPhotoFlagsSnapshot().prot);
    const stable = clearOldPhotoFlagKeys(m, id);
    if (v) m[stable] = true;
    else delete m[stable];
    writeProt(m);
  },
  /** Apply protection to a selected album batch in ONE durable write.
   * A 1000-photo selection must not cause 1000 synchronous localStorage
   * writes (or 1000 React rerenders) on an older Android WebView. */
  setProtectedMany(ids: readonly string[], enabled: boolean): void {
    const stableIds = new Set(ids.map(persistentPhotoFlagKey));
    if (stableIds.size === 0) return;
    refreshFlags(PROT_KEY);
    if (!protectionReadable) throw new Error("Photo protection storage unavailable");
    const next: ProtectedSet = Object.assign(Object.create(null), getPhotoFlagsSnapshot().prot);
    for (const current of Object.keys(next)) {
      if (stableIds.has(persistentPhotoFlagKey(current))) delete next[current];
    }
    if (enabled) {
      for (const id of stableIds) next[id] = true;
    }
    writeProt(next);
  },
  getName(id: string): string | null {
    const m = getPhotoFlagsSnapshot().names;
    const stable = persistentPhotoFlagKey(id);
    return Object.prototype.hasOwnProperty.call(m, stable) ? m[stable] : null;
  },
  setName(id: string, name: string): void {
    refreshFlags(NAME_KEY);
    if (!namesReadable) throw new Error("Photo name storage unavailable");
    const m: NameMap = Object.assign(Object.create(null), getPhotoFlagsSnapshot().names);
    const stable = clearOldPhotoFlagKeys(m, id);
    m[stable] = name;
    writeNames(m);
  },
};

export function usePhotoFlags() {
  return useSyncExternalStore(subscribe, getPhotoFlagsSnapshot, () => SERVER_SNAPSHOT);
}
