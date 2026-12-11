// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { observeNavRootInputs } from "./nav-root-observer";

describe("bottom navigation root input observer", () => {
  it("does not measure again when only its own reserve changes", async () => {
    const root = document.createElement("div");
    const measure = vi.fn();
    const stop = observeNavRootInputs(root, measure);
    root.style.setProperty("--app-measured-nav-height", "72px");
    await Promise.resolve();
    root.style.setProperty("--app-measured-nav-height", "80px");
    await Promise.resolve();
    expect(measure).not.toHaveBeenCalled();
    stop();
  });
  it("measures genuine native inset, keyboard and external style changes without a self-write loop", async () => {
    const root = document.createElement("div");
    const measure = vi.fn(() => root.style.setProperty("--app-measured-nav-height", "80px"));
    const stop = observeNavRootInputs(root, measure);
    root.style.setProperty("--native-safe-bottom", "24px");
    root.style.setProperty("--safe-area-inset-bottom", "24px");
    await vi.waitFor(() => expect(measure).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(measure).toHaveBeenCalledTimes(1);
    root.dataset.imeOpen = "true";
    await vi.waitFor(() => expect(measure).toHaveBeenCalledTimes(2));
    root.style.setProperty("font-size", "18px");
    await vi.waitFor(() => expect(measure).toHaveBeenCalledTimes(3));
    stop();
  });
  it("does not discard an actual inset change in the same batch as its own output", async () => {
    const root = document.createElement("div");
    const measure = vi.fn();
    const stop = observeNavRootInputs(root, measure);
    root.style.setProperty("--app-measured-nav-height", "72px");
    root.style.setProperty("--native-safe-left", "8px");
    await vi.waitFor(() => expect(measure).toHaveBeenCalledTimes(1));
    stop();
    root.style.setProperty("--native-safe-left", "12px");
    await Promise.resolve();
    expect(measure).toHaveBeenCalledTimes(1);
  });
});
