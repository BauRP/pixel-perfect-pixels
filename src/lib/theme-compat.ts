/**
 * Android 7–9 WebViews can expose MediaQueryList.addListener but not
 * addEventListener. One compatibility wrapper keeps system-theme changes
 * live without crashing the Settings route or changing manual themes.
 */
export interface ColorSchemeQuery {
  matches: boolean;
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
}

function trySubscribeSystemColorScheme(query: ColorSchemeQuery, update: () => void): (() => void) | null {
  if (typeof query.addEventListener === "function" && typeof query.removeEventListener === "function") {
    let active = true;
    const listener = () => { if (active) update(); };
    try {
      query.addEventListener("change", listener);
      return () => {
        active = false;
        try { query.removeEventListener?.("change", listener); } catch { /* old bridge detached */ }
      };
    } catch {
      active = false;
      // Some embedded WebViews expose the modern API but reject it.
      // Remove any partially installed callback before trying the legacy API.
      try { query.removeEventListener?.("change", listener); } catch { /* unavailable */ }
    }
  }
  if (typeof query.addListener === "function" && typeof query.removeListener === "function") {
    let active = true;
    const listener = () => { if (active) update(); };
    try {
      query.addListener(listener);
      return () => {
        active = false;
        try { query.removeListener?.(listener); } catch { /* old bridge detached */ }
      };
    } catch {
      active = false;
      try { query.removeListener?.(listener); } catch { /* unavailable */ }
    }
  }
  return null;
}

export function subscribeSystemColorScheme(query: ColorSchemeQuery, update: () => void): () => void {
  return trySubscribeSystemColorScheme(query, update) ?? (() => {});
}

// Retry only on an actual lifecycle refresh, not on an infinite timer.
// A missing/throwing matchMedia at boot must not permanently force dark.
export function createSystemThemeReader(
  read: () => ColorSchemeQuery | null,
  apply: (light: boolean) => void,
) {
  let query: ColorSchemeQuery | null = null;
  let unsubscribe: (() => void) | undefined;
  let stopped = false;
  let registering = false;
  const refresh = () => {
    if (stopped) return;
    if (!query) {
      try { query = read(); } catch { /* retry on next lifecycle */ }
    }
    // A WebView can expose matchMedia before either listener API works.
    // Recover on lifecycle refresh without duplicating successful listeners.
    if (query && !unsubscribe && !registering) {
      registering = true;
      try { unsubscribe = trySubscribeSystemColorScheme(query, refresh) ?? undefined; }
      finally { registering = false; }
    }
    apply(query?.matches === true);
  };
  return {
    refresh,
    stop: () => { stopped = true; unsubscribe?.(); query = null; },
  };
}
