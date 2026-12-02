// Persisted per-scope view preferences: grid column count + sorting.
//
// Two independent scopes are used by the app:
//   "folders" — the album grid on the gallery home screen
//   "media"   — the media grid inside a single album
//
// Values live in localStorage so the choice survives an app restart, and
// every subscriber re-renders instantly through useSyncExternalStore.

import { useSyncExternalStore } from "react";
import { notifyStoreListeners } from "./store-notify";

export type Columns = 2 | 3 | 4;
export type SortField = "created" | "name" | "size" | "modified";
export type SortDir = "asc" | "desc";

export type ViewPrefs = {
  columns: Columns;
  field: SortField;
  dir: SortDir;
};

export type Scope = "folders" | "media";

const KEY = "vault.viewprefs.v1";

const DEFAULTS: Record<Scope, ViewPrefs> = {
  folders: { columns: 2, field: "created", dir: "desc" },
  media: { columns: 3, field: "created", dir: "desc" },
};

let listeners: (() => void)[] = [];
const emit = () => notifyStoreListeners(listeners);

// Cached snapshot — useSyncExternalStore requires a stable object identity
// between renders, otherwise React loops forever re-reading the store.
let cache: Record<Scope, ViewPrefs> = { ...DEFAULTS };
let loaded = false;

const VALID_COLUMNS: readonly Columns[] = [2, 3, 4];
const VALID_FIELDS: readonly SortField[] = ["created", "name", "size", "modified"];
const VALID_DIRS: readonly SortDir[] = ["asc", "desc"];

/**
 * localStorage is not a typed database. Corrupted/old versions can contain
 * invalid column counts and sort modes, which used to reach the live grid.
 * Keep each healthy preference and fall back only for invalid fields.
 */
export function sanitizeViewPrefs(scope: Scope, raw: unknown): ViewPrefs {
  const base = DEFAULTS[scope];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...base };
  const obj = raw as Partial<Record<keyof ViewPrefs, unknown>>;
  const columns = VALID_COLUMNS.includes(obj.columns as Columns) ? obj.columns as Columns : base.columns;
  const field = VALID_FIELDS.includes(obj.field as SortField) ? obj.field as SortField : base.field;
  const dir = VALID_DIRS.includes(obj.dir as SortDir) ? obj.dir as SortDir : base.dir;
  return { columns, field, dir };
}

function load(force = false): Record<Scope, ViewPrefs> {
  if ((!force && loaded) || typeof window === "undefined") return cache;
  let raw: string | null;
  try { raw = localStorage.getItem(KEY); }
  catch { loaded = false; return cache; }
  loaded = true;
  const previous = cache;
  try {
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        loaded = false;
        return cache;
      }
      const obj = parsed as Partial<Record<Scope, unknown>>;
      cache = {
        folders: sanitizeViewPrefs("folders", obj.folders),
        media: sanitizeViewPrefs("media", obj.media),
      };
    } else cache = { ...DEFAULTS };
  } catch {
    // A corrupt persisted document is not first launch. Keep both last
    // known scopes and block writes until a valid base becomes readable.
    loaded = false;
    return cache;
  }
  cache = {
    folders: samePrefs(previous.folders, cache.folders) ? previous.folders : cache.folders,
    media: samePrefs(previous.media, cache.media) ? previous.media : cache.media,
  };
  return cache;
}

function save(next: Record<Scope, ViewPrefs>) {
  // Do not reread here: the patch and the write must use the same base.
  const previous = cache;
  // Never overwrite unknown saved settings after a transient read failure.
  if (typeof window !== "undefined" && !loaded) return;
  // Repeatedly choosing the same layout should not write to localStorage
  // or notify every gallery tile again.
  if (samePrefs(previous.folders, next.folders) &&
      samePrefs(previous.media, next.media)) return;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // A full or inaccessible WebView storage must not pretend the change
      // has been saved. Keep the last known durable snapshot unchanged.
      return;
    }
  }
  cache = {
    folders: samePrefs(previous.folders, next.folders) ? previous.folders : next.folders,
    media: samePrefs(previous.media, next.media) ? previous.media : next.media,
  };
  emit();
}

export function getPrefs(scope: Scope): ViewPrefs {
  return load()[scope];
}

export function setPrefs(scope: Scope, patch: Partial<ViewPrefs>) {
  // A different window may have written while no listener was mounted.
  // Merge against the latest durable value; an unavailable read cannot
  // authorize replacing either scope with a cached/default value.
  const cur = refreshPrefs();
  if (typeof window !== "undefined" && !loaded) return;
  save({ ...cur, [scope]: sanitizeViewPrefs(scope, { ...cur[scope], ...patch }) });
}

// Stable subscriptions avoid reattaching React 19 external-store listeners
// on every render. Storage changes from another window restore the correct
// cached settings without forcing unrelated screens to rerender.
function samePrefs(a: ViewPrefs, b: ViewPrefs): boolean {
  return a.columns === b.columns && a.field === b.field && a.dir === b.dir;
}

function refreshPrefs(): Record<Scope, ViewPrefs> {
  const previous = cache;
  const current = load(true);
  if (previous.folders !== current.folders || previous.media !== current.media) emit();
  return current;
}
function onPrefsStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== KEY) return;
  refreshPrefs();
}
function onPrefsFocus() {
  // A suspended WebView may miss the storage event entirely, even when
  // its last cached document was valid. Compare on the next foreground.
  refreshPrefs();
}

function onPrefsVisible() {
  if (document.visibilityState === "visible") onPrefsFocus();
}

function subscribe(cb: () => void) {
  const first = listeners.length === 0;
  listeners.push(cb);
  if (first && typeof window !== "undefined") {
    window.addEventListener("storage", onPrefsStorage);
    window.addEventListener("focus", onPrefsFocus);
    window.addEventListener("pageshow", onPrefsFocus);
    document.addEventListener("visibilitychange", onPrefsVisible);
    // No listeners may have been mounted while another view saved changes.
    refreshPrefs();
  }
  return () => {
    listeners = listeners.filter((x) => x !== cb);
    if (listeners.length === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onPrefsStorage);
      window.removeEventListener("focus", onPrefsFocus);
      window.removeEventListener("pageshow", onPrefsFocus);
      document.removeEventListener("visibilitychange", onPrefsVisible);
    }
  };
}

const getFoldersSnapshot = () => load().folders;
const getMediaSnapshot = () => load().media;
const getServerFoldersSnapshot = () => DEFAULTS.folders;
const getServerMediaSnapshot = () => DEFAULTS.media;

export function useViewPrefs(scope: Scope): [ViewPrefs, (patch: Partial<ViewPrefs>) => void] {
  const prefs = useSyncExternalStore(
    subscribe,
    scope === "folders" ? getFoldersSnapshot : getMediaSnapshot,
    scope === "folders" ? getServerFoldersSnapshot : getServerMediaSnapshot,
  );
  return [prefs, (patch) => setPrefs(scope, patch)];
}

/** Shape every sortable row must expose. All fields are optional. */
export type Sortable = {
  name: string;
  createdAt?: number;
  mtime?: number;
  size?: number;
};

function finiteOrZero(...values: (number | undefined)[]): number {
  for (const value of values) if (typeof value === "number" && Number.isFinite(value)) return value;
  return 0;
}

function valueOf(row: Sortable, field: SortField): number | string {
  switch (field) {
    case "name": return row.name.toLowerCase();
    case "size": return finiteOrZero(row.size);
    case "modified": return finiteOrZero(row.mtime, row.createdAt);
    case "created":
    default: return finiteOrZero(row.createdAt, row.mtime);
  }
}

/** Real Array.prototype.sort() over a copy — never mutates the input. */
export function sortRows<T extends Sortable>(rows: T[], field: SortField, dir: SortDir): T[] {
  const mult = dir === "asc" ? 1 : -1;
  // Evaluate each sort key once rather than repeatedly allocating lower-
  // case strings or inspecting metadata in every comparison. Keep the
  // existing comparison, tie-break and input-order semantics.
  return rows.map((row,index) => ({row,index,key:valueOf(row,field)})).sort((a,b) => {
    const av = a.key, bv = b.key;
    if (typeof av === "string" || typeof bv === "string") {
      return String(av).localeCompare(String(bv)) * mult || a.index-b.index;
    }
    if (av === bv) return a.row.name.localeCompare(b.row.name) || a.index-b.index;
    return (av < bv ? -1 : 1) * mult;
  }).map(entry=>entry.row);
}