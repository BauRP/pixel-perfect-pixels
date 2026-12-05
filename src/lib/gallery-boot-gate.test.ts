import { afterEach, describe, expect, it, vi } from "vitest";
import { afterMeasuredGalleryLayout, afterAndroidMediaLayout } from "./gallery-boot-gate";

afterEach(() => {
  delete document.documentElement.dataset.novaBootPhase;
  vi.restoreAllMocks();
});

describe("Android measured-layout gate for optional native ads", () => {
  it("does not begin an ad bridge while React exists but real Android tabs are unmeasured", async () => {
    document.documentElement.dataset.novaBootPhase = "root-route-committed";
    const start = vi.fn();
    const stop = afterMeasuredGalleryLayout(start);
    await Promise.resolve();
    expect(start).not.toHaveBeenCalled();
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(start).toHaveBeenCalledTimes(1);
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(start).toHaveBeenCalledTimes(1);
    stop();
  });

  it("cancels pending startup when gallery ad slot unmounts before the first real frame", async () => {
    const start = vi.fn();
    const stop = afterMeasuredGalleryLayout(start);
    stop();
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(start).not.toHaveBeenCalled();
  });

  it("even an already measured gallery starts optional work on a later microtask", async () => {
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    const start = vi.fn();
    const stop = afterMeasuredGalleryLayout(start);
    expect(start).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(start).toHaveBeenCalledTimes(1);
    stop();
  });

  it("can abort a callback that was queued by a ready gallery", async () => {
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    const start = vi.fn();
    afterMeasuredGalleryLayout(start)();
    await Promise.resolve();
    expect(start).not.toHaveBeenCalled();
  });
});

describe("automatic media startup", () => {
  it("defers Android media work until layout acknowledgement, even before bridge injection", async () => {
    const scan = vi.fn();
    const stop = afterAndroidMediaLayout(true, scan);
    expect(scan).not.toHaveBeenCalled();
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    await vi.waitFor(()=>expect(scan).toHaveBeenCalledTimes(1));
    stop();
  });
  it("does not delay browser folder selection and cancels abandoned Android work", async () => {
    const web = vi.fn();
    const android = vi.fn();
    afterAndroidMediaLayout(false, web);
    expect(web).toHaveBeenCalledTimes(1);
    afterAndroidMediaLayout(true, android)();
    document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
    await Promise.resolve();
    expect(android).not.toHaveBeenCalled();
  });
});

it("does not start optional work using a retired frame's queued acknowledgement", async () => {
  document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
  const start = vi.fn();
  const stop = afterMeasuredGalleryLayout(start);
  delete document.documentElement.dataset.novaBootPhase;
  await Promise.resolve();
  expect(start).not.toHaveBeenCalled();
  document.documentElement.dataset.novaBootPhase = "gallery-layout-ready";
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  stop();
});
