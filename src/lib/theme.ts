import { useEffect } from "react";
import { useVault } from "./vault-store";
import { createSystemThemeReader } from "./theme-compat";

export function useApplyTheme() {
  const theme = useVault((s) => s.theme);
  useEffect(() => {
    const root = document.documentElement;
    const apply = (light: boolean) => {
      root.classList.toggle("light", light);
      root.classList.toggle("dark", !light);
    };
    if (theme !== "system") {
      apply(theme === "light");
      return;
    }
    const system = createSystemThemeReader(
      () => typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: light)") : null,
      apply,
    );
    system.refresh();
    window.addEventListener("focus", system.refresh);
    window.addEventListener("pageshow", system.refresh);
    const onVisible = () => { if (document.visibilityState === "visible") system.refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", system.refresh);
      window.removeEventListener("pageshow", system.refresh);
      document.removeEventListener("visibilitychange", onVisible);
      system.stop();
    };
  }, [theme]);
}
