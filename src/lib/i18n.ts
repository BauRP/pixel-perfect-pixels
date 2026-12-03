// Application-wide internationalization.
//
//  - 17 fully translated locales, each in its own file under ./locales.
//  - First launch: the device / browser locale is detected, mapped to an ISO
//    language code and matched against the supported list. Anything unknown
//    (or undetectable) falls back to English.
//  - The resolved language is persisted to localStorage immediately, so every
//    later launch uses the stored preference and auto-detection never runs
//    again (a manual choice in Settings is never overridden).
//  - Switching language re-renders every subscriber instantly via
//    useSyncExternalStore — no reload, no flicker.
//  - Arabic text flows RTL while document layout stays LTR.

import { useCallback, useSyncExternalStore } from "react";
import { notifyStoreListeners } from "./store-notify";

import { en, type Translation, type TranslationKey } from "./locales/en";
import { ru } from "./locales/ru";
import { kk } from "./locales/kk";
import { pt } from "./locales/pt";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { ar } from "./locales/ar";
import { zh } from "./locales/zh";
import { ko } from "./locales/ko";
import { ja } from "./locales/ja";
import { de } from "./locales/de";
import { it } from "./locales/it";
import { tr } from "./locales/tr";
import { pl } from "./locales/pl";
import { hi } from "./locales/hi";
import { vi } from "./locales/vi";
import { id } from "./locales/id";

export type { TranslationKey };

export type Lang =
  | "en" | "ru" | "kk" | "pt" | "es" | "fr" | "ar" | "zh" | "ko"
  | "ja" | "de" | "it" | "tr" | "pl" | "hi" | "vi" | "id";

export const DEFAULT_LANG: Lang = "en";

/** Native display names (autonyms) shown in the Settings dropdown. */
export const LANGS: { code: Lang; label: string; native: string }[] = [
  { code: "en", label: "English", native: "English" },
  { code: "ru", label: "Russian", native: "Русский" },
  { code: "kk", label: "Kazakh", native: "Қазақ тілі" },
  { code: "pt", label: "Portuguese", native: "Português" },
  { code: "es", label: "Spanish", native: "Español" },
  { code: "fr", label: "French", native: "Français" },
  { code: "ar", label: "Arabic", native: "العربية" },
  { code: "zh", label: "Chinese", native: "中文" },
  { code: "ko", label: "Korean", native: "한국어" },
  { code: "ja", label: "Japanese", native: "日本語" },
  { code: "de", label: "German", native: "Deutsch" },
  { code: "it", label: "Italian", native: "Italiano" },
  { code: "tr", label: "Turkish", native: "Türkçe" },
  { code: "pl", label: "Polish", native: "Polski" },
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "vi", label: "Vietnamese", native: "Tiếng Việt" },
  { code: "id", label: "Indonesian", native: "Bahasa Indonesia" },
];

const DICTS: Record<Lang, Translation> = {
  en, ru, kk, pt, es, fr, ar, zh, ko, ja, de, it, tr, pl, hi, vi, id,
};

/** Locales written right-to-left. */
export const RTL_LANGS: Lang[] = ["ar"];
export const isRtl = (l: Lang) => RTL_LANGS.includes(l);

const SUPPORTED = new Set<string>(LANGS.map((l) => l.code));
const KEY = "vault.lang";

let listeners: (() => void)[] = [];
const emit = () => notifyStoreListeners(listeners);
// In-app language selection must remain usable even if a WebView temporarily
// rejects localStorage writes. No sensitive data is kept in this cache.
let sessionLang: Lang | null = null;
// Keep a stable provisional language during a failed storage read. A later
// focus can recover the actual preference without overwriting it.
let provisionalLang: Lang | null = null;
let languageReadPending = false;
let languageWritePending: Lang | null = null;

function isLang(v: unknown): v is Lang {
  return typeof v === "string" && SUPPORTED.has(v);
}

/**
 * Normalize any BCP-47 / POSIX locale tag to a bare ISO language code:
 * "ru-RU" → "ru", "kk_KZ.UTF-8" → "kk", "zh-Hans-CN" → "zh",
 * "pt-BR" → "pt", "in" (legacy Indonesian) → "id".
 */
export function normalizeLocale(tag: string | null | undefined): Lang | null {
  if (!tag) return null;
  const base = tag.trim().toLowerCase().replace(/_/g, "-").split(".")[0]?.split("-")[0];
  if (!base) return null;
  const legacy: Record<string, Lang> = { in: "id", iw: "en", ji: "en", zh: "zh" };
  const code = legacy[base] ?? base;
  return isLang(code) ? code : null;
}

/** All locale tags the device reports, most-preferred first. */
function deviceLocales(): string[] {
  if (typeof navigator === "undefined") return [];
  const nav = navigator as Navigator & { userLanguage?: string };
  const out: string[] = [];
  if (Array.isArray(nav.languages)) out.push(...nav.languages);
  if (nav.language) out.push(nav.language);
  if (nav.userLanguage) out.push(nav.userLanguage);
  return out.filter(Boolean);
}

/** Detected device language, or English when unknown / undetectable. */
export function detectDeviceLang(): Lang {
  for (const tag of deviceLocales()) {
    const match = normalizeLocale(tag);
    if (match) return match;
  }
  return DEFAULT_LANG;
}

export function hasLang(): boolean {
  if (sessionLang !== null) return true;
  if (typeof window === "undefined") return false;
  try { return isLang(localStorage.getItem(KEY)); } catch { return false; }
}

export function getLang(): Lang {
  if (sessionLang !== null) return sessionLang;
  if (provisionalLang !== null) return provisionalLang;
  if (typeof window === "undefined") return DEFAULT_LANG;
  try {
    const stored = localStorage.getItem(KEY);
    return isLang(stored) ? stored : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

export function setLang(l: Lang) {
  const next: Lang = isLang(l) ? l : DEFAULT_LANG;
  sessionLang = next;
  provisionalLang = null;
  languageReadPending = false;
  languageWritePending = next;
  persistPendingLanguage();
  applyDocumentDirection(next);
  emit();
}

// A transient write failure must not make the explicit choice disappear
// on the next app launch. Retry only on a real lifecycle event.
function persistPendingLanguage() {
  if (languageWritePending === null || languageReadPending) return;
  try {
    localStorage.setItem(KEY, languageWritePending);
    languageWritePending = null;
  } catch { /* still unavailable; retain the session choice */ }
}

/** Mark the active language for text formatting without mirroring the app layout. */
export function applyDocumentDirection(l: Lang = getLang()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("lang", l);
  root.setAttribute("dir", "ltr");
}

/**
 * First-launch resolution. Runs once per install: detect → map → persist.
 * A stored preference always wins, so a manual pick is never overridden.
 */
export function ensureLangResolved(): Lang {
  if (typeof window === "undefined") return DEFAULT_LANG;
  if (sessionLang !== null) {
    applyDocumentDirection(sessionLang);
    return sessionLang;
  }
  let stored: string | null;
  try { stored = localStorage.getItem(KEY); }
  catch {
    // A temporarily unreadable preference is not first launch. Do not
    // overwrite a previously selected language with automatic detection.
    const detected = detectDeviceLang();
    provisionalLang = detected;
    languageReadPending = true;
    applyDocumentDirection(detected);
    return detected;
  }
  if (isLang(stored)) {
    const previous = provisionalLang;
    sessionLang = stored;
    provisionalLang = null;
    languageReadPending = false;
    applyDocumentDirection(stored);
    if (previous !== null && previous !== stored) emit();
    return stored;
  }
  const detected = provisionalLang ?? detectDeviceLang();
  setLang(detected);
  return detected;
}

function onLangStorage(event?: StorageEvent) {
  if (event && event.key !== null && event.key !== KEY) return;
  // A newer external storage change supersedes our failed older write.
  if (event) languageWritePending = null;
  const previous = sessionLang ?? provisionalLang ?? DEFAULT_LANG;
  // A true cross-tab storage event invalidates the session cache. This
  // avoids an old language selection fighting a newer choice in another tab.
  let stored: string | null;
  try { stored = localStorage.getItem(KEY); }
  catch { languageReadPending = true; return; }
  languageReadPending = false;
  provisionalLang = null;
  sessionLang = isLang(stored) ? stored : null;
  const next = sessionLang ?? DEFAULT_LANG;
  applyDocumentDirection(next);
  if (next !== previous) emit();
}

function recoverLanguageRead() {
  if (!languageReadPending) {
    persistPendingLanguage();
    return;
  }
  // A failed initial read is not the same as an external storage change.
  // Once storage becomes readable, finish first-launch resolution: a
  // genuinely empty preference keeps the detected language, not English.
  if (provisionalLang !== null && sessionLang === null) ensureLangResolved();
  else onLangStorage();
}

function recoverLanguageOnVisible() {
  if (document.visibilityState === "visible") recoverLanguageRead();
}

function subscribe(cb: () => void) {
  const first = listeners.length === 0;
  listeners.push(cb);
  if (first && typeof window !== "undefined") {
    window.addEventListener("storage", onLangStorage);
    window.addEventListener("focus", recoverLanguageRead);
    window.addEventListener("pageshow", recoverLanguageRead);
    document.addEventListener("visibilitychange", recoverLanguageOnVisible);
    recoverLanguageRead();
  }
  return () => {
    listeners = listeners.filter((x) => x !== cb);
    if (listeners.length === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onLangStorage);
      window.removeEventListener("focus", recoverLanguageRead);
      window.removeEventListener("pageshow", recoverLanguageRead);
      document.removeEventListener("visibilitychange", recoverLanguageOnVisible);
    }
  };
}

export function useLang(): [Lang, (l: Lang) => void] {
  const l = useSyncExternalStore(subscribe, getLang, () => DEFAULT_LANG);
  return [l, setLang];
}

export function useIsRtl(): boolean {
  const [l] = useLang();
  return isRtl(l);
}

/** Fill `{name}` placeholders. */
function interpolate(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_m, k: string) =>
    k in vars ? String(vars[k]) : `{${k}}`,
  );
}

export function translate(
  lang: Lang, key: TranslationKey, vars?: Record<string, string | number>,
): string {
  const dict = DICTS[lang] ?? en;
  return interpolate(dict[key] ?? en[key], vars);
}

export type TFunction = (
  key: TranslationKey, vars?: Record<string, string | number>,
) => string;

export function useT(): TFunction {
  const [lang] = useLang();
  return useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translate(lang, key, vars),
    [lang],
  );
}
