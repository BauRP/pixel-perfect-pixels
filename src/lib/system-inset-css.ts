import type { SafeSystemInsets } from "./insets-math";

/** Keep actual native padding while avoiding redundant inherited-style
 * mutations during window generation and viewport changes. Readiness and
 * window identity remain the responsibility of the measured-insets caller. */
export function applySystemInsetCss(root: Pick<HTMLElement, "style" | "dataset">, safe: SafeSystemInsets): void {
  const set = (name: string, value: string) => {
    if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
  };
  for (const side of ["top", "bottom", "left", "right"] as const) {
    set(`--native-safe-${side}`, `${safe[side]}px`);
  }
  // Chrome 69 cannot divide custom-property lengths inside calc().
  set("--app-modal-center-shift", `${(safe.top - safe.bottom) / 2}px`);
  const keyboard = String(safe.keyboardVisible);
  if (root.dataset.imeOpen !== keyboard) root.dataset.imeOpen = keyboard;
}
