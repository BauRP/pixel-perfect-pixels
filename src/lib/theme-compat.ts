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

export function subscribeSystemColorScheme(query: ColorSchemeQuery, update: () => void): () => void {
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
  return () => {};
}
