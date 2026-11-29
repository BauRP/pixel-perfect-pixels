import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({ addListener: vi.fn(), exitApp: vi.fn() }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/app", () => ({ App: bridge }));

describe("Android hardware back handler", () => {
  it("keeps open dialog priority after an underlying page rerender and retries listener failure", async () => {
    vi.resetModules();
    bridge.addListener.mockReset();
    bridge.exitApp.mockResolvedValue(undefined);
    let dispatch!: (value: { canGoBack: boolean }) => void;
    bridge.addListener.mockRejectedValueOnce(new Error("not ready"));
    bridge.addListener.mockImplementationOnce(async (_name, fn) => {
      dispatch = fn;
      return { remove: async () => {} };
    });
    const { initBackHandler, useBackHandler } = await import("./back-handler");
    initBackHandler();
    await act(async () => { await Promise.resolve(); });
    window.dispatchEvent(new Event("focus"));
    expect(bridge.addListener).toHaveBeenCalledTimes(2);
    const oldPage = vi.fn(() => true);
    const newPage = vi.fn(() => true);
    const dialog = vi.fn(() => true);
    const page = renderHook(({ fn }) => useBackHandler(true, fn), { initialProps: { fn: oldPage } });
    const overlay = renderHook(() => useBackHandler(true, dialog));
    page.rerender({ fn: newPage });
    act(() => dispatch({ canGoBack: false }));
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(newPage).not.toHaveBeenCalled();
    overlay.unmount();
    act(() => dispatch({ canGoBack: false }));
    expect(newPage).toHaveBeenCalledTimes(1);
    expect(oldPage).not.toHaveBeenCalled();
    expect(bridge.addListener).toHaveBeenCalledTimes(2);
    page.unmount();
  });
});
