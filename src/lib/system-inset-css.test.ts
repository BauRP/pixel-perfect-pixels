// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { applySystemInsetCss } from "./system-inset-css";

describe("native startup CSS writes", () => {
  const portrait = { top: 24, bottom: 48, left: 0, right: 0, keyboardVisible: false };
  it("does not rewrite identical inherited values or the keyboard marker", () => {
    const root = document.createElement("div");
    applySystemInsetCss(root, portrait);
    const writes = vi.spyOn(root.style, "setProperty");
    const observer = new MutationObserver(() => {});
    observer.observe(root, { attributes: true });
    applySystemInsetCss(root, { ...portrait });
    expect(writes).not.toHaveBeenCalled();
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
    writes.mockRestore();
  });
  it("updates exactly the changed insets and preserves window identity", () => {
    const root = document.createElement("div");
    applySystemInsetCss(root, portrait);
    root.dataset.novaInsetsWindow = "42";
    root.dataset.novaInsetsReady = "true";
    const writes = vi.spyOn(root.style, "setProperty");
    applySystemInsetCss(root, { ...portrait, bottom: 16, keyboardVisible: true });
    expect(writes.mock.calls).toEqual([
      ["--native-safe-bottom", "16px"],
      ["--app-modal-center-shift", "4px"],
    ]);
    expect(root.dataset.imeOpen).toBe("true");
    expect(root.dataset.novaInsetsWindow).toBe("42");
    expect(root.dataset.novaInsetsReady).toBe("true");
    expect(root.style.getPropertyValue("--native-safe-top")).toBe("24px");
    writes.mockRestore();
  });
  it("restores an individually missing CSS property without touching the others", () => {
    const root = document.createElement("div");
    applySystemInsetCss(root, portrait);
    root.style.removeProperty("--native-safe-left");
    const writes = vi.spyOn(root.style, "setProperty");
    applySystemInsetCss(root, portrait);
    expect(writes.mock.calls).toEqual([["--native-safe-left", "0px"]]);
    writes.mockRestore();
  });
});
