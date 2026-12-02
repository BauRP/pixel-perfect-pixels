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
    try {
      query.addEventListener("change", update);
      return () => { try { query.removeEventListener?.("change", update); } catch { /* old bridge detached */ } };
    } catch {
      // Some embedded WebViews expose the modern API but reject it.
      // Remove any partially installed callback before trying the legacy API.
      try { query.removeEventListener?.("change", update); } catch { /* unavailable */ }
    }
  }
  if (typeof query.addListener === "function" && typeof query.removeListener === "function") {
    try {
      query.addListener(update);
      return () => { try { query.removeListener?.(update); } catch { /* old bridge detached */ } };
    } catch {
      try { query.removeListener?.(update); } catch { /* unavailable */ }
    }
  }
  return () => {};
}
