import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  start: null as null | (() => void),
  schedules: 0,
  cancels: 0,
  imports: 0,
}));
vi.mock("../lib/native-first-paint", () => ({
  afterNativeFirstPaint: (callback: () => void) => {
    state.schedules++;
    state.start = callback;
    return () => { state.cancels++; state.start = null; };
  },
}));
vi.mock("../native-router-provider", () => {
  state.imports++;
  return { NativeRouterProvider: () => <div data-testid="real-routes">Gallery routes loaded</div> };
});
import { NativeFirstPaintRouter } from "./NativeFirstPaintRouter";

describe("Android first-frame route isolation", () => {
  it("renders the offline surface, then starts local import without a parent rerender", async () => {
    const reported = vi.fn();
    const {unmount} = render(<NativeFirstPaintRouter onRouterLoaded={reported} />);
    expect(screen.getByRole("status").textContent).toContain("Nova Gallery");
    expect(screen.queryByTestId("real-routes")).toBeNull();
    expect(state.imports).toBe(0);
    expect(reported).not.toHaveBeenCalled();

    act(() => { state.start?.(); });
    await waitFor(() => expect(screen.getByTestId("real-routes")).toBeInTheDocument(), {timeout: 1500});
    expect(state.imports).toBe(1);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
    unmount();
  });
  it("never restarts scheduling or import when parent updates the callback", async () => {
    const initial = vi.fn();
    const updated = vi.fn();
    const { rerender, unmount } = render(<NativeFirstPaintRouter onRouterLoaded={initial} />);
    const before = state.schedules;
    rerender(<NativeFirstPaintRouter onRouterLoaded={updated} />);
    expect(state.schedules).toBe(before);
    act(() => { state.start?.(); });
    await waitFor(() => expect(screen.getByTestId("real-routes")).toBeInTheDocument(), {timeout: 1500});
    expect(updated).toHaveBeenCalledTimes(1);
    expect(initial).not.toHaveBeenCalled();
    rerender(<NativeFirstPaintRouter onRouterLoaded={() => {}} />);
    expect(state.schedules).toBe(before);
    expect(updated).toHaveBeenCalledTimes(1);
    unmount();
  });
  it("cancels the inset wait when the startup surface is unmounted", async () => {
    vi.useFakeTimers();
    try {
      delete document.documentElement.dataset.novaInsetsReady;
      const reported = vi.fn();
      const {unmount} = render(<NativeFirstPaintRouter onRouterLoaded={reported} />);
      const before = state.cancels;
      act(() => { state.start?.(); });
      unmount();
      expect(state.cancels).toBe(before+1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(reported).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
