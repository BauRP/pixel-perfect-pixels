import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNativeRouterLoad, NativeFirstPaintRouter, usesDirectNativeRouterMount } from "./NativeFirstPaintRouter";

const routeModule = {
  NativeRouterProvider: () => <div data-testid="real-routes">Gallery routes loaded</div>,
};
afterEach(() => vi.unstubAllGlobals());

describe("Android local route bootstrap", () => {
  it("selects a direct first React tree only on the affected OS and old WebView generation", () => {
    const ua = (os: string, chrome: number) =>
      `Mozilla/5.0 (Linux; Android ${os}; Pixel; wv) AppleWebKit/537.36 Chrome/${chrome}.0.0.0 Mobile Safari/537.36`;
    for (const [os, chrome] of [["10", 74], ["11", 83], ["12", 96], ["13", 109]] as const)
      expect(usesDirectNativeRouterMount(ua(os, chrome))).toBe(true);
    for (const [os, chrome] of [["7.0", 69], ["8", 74], ["9", 74], ["14", 109], ["10", 111], ["13", 144], ["10", 68]] as const)
      expect(usesDirectNativeRouterMount(ua(os, chrome))).toBe(false);
    expect(usesDirectNativeRouterMount("unknown")).toBe(false);
  });
  it("opens the real routes without a compositor frame, timer or inset reply", async () => {
    const frame = vi.fn(() => { throw Error("frame unavailable"); });
    vi.stubGlobal("requestAnimationFrame", frame);
    const load = vi.fn(async () => routeModule);
    const router = createNativeRouterLoad(load);
    const reported = vi.fn();
    render(<NativeFirstPaintRouter routerLoad={router.result} onRouterLoaded={reported} />);
    expect(screen.getByRole("status").textContent).toContain("Nova Gallery");
    expect(load).not.toHaveBeenCalled();
    await act(async () => { router.start(); router.start(); await router.result; });
    expect(screen.getByTestId("real-routes")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    expect(frame).not.toHaveBeenCalled();
    expect(reported).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the same import and latest callback across parent updates", async () => {
    let resolveModule!: (value: typeof routeModule) => void;
    const load = vi.fn(() => new Promise<typeof routeModule>(resolve => { resolveModule = resolve; }));
    const router = createNativeRouterLoad(load);
    const initial = vi.fn(), updated = vi.fn();
    const { rerender } = render(<NativeFirstPaintRouter routerLoad={router.result} onRouterLoaded={initial} />);
    router.start();
    rerender(<NativeFirstPaintRouter routerLoad={router.result} onRouterLoaded={updated} />);
    await act(async () => { resolveModule(routeModule); await router.result; });
    await waitFor(() => expect(screen.getByTestId("real-routes")).toBeInTheDocument());
    expect(load).toHaveBeenCalledTimes(1);
    expect(initial).not.toHaveBeenCalled();
    expect(updated).toHaveBeenCalledTimes(1);
  });

  it("never mounts a late module after its startup owner is unmounted", async () => {
    let resolveModule!: (value: typeof routeModule) => void;
    const router = createNativeRouterLoad(() => new Promise(resolve => { resolveModule = resolve; }));
    const reported = vi.fn();
    const { unmount } = render(<NativeFirstPaintRouter routerLoad={router.result} onRouterLoaded={reported} />);
    router.start();
    unmount();
    await act(async () => { resolveModule(routeModule); await router.result; });
    expect(reported).not.toHaveBeenCalled();
    expect(screen.queryByTestId("real-routes")).toBeNull();
  });

  it("settles failed requests without silently retrying the module", async () => {
    const load = vi.fn(() => { throw Error("local module unavailable"); });
    const router = createNativeRouterLoad(load);
    const rejected = expect(router.result).rejects.toThrow("local module unavailable");
    router.start();
    router.start();
    await rejected;
    expect(load).toHaveBeenCalledTimes(1);
  });
});
