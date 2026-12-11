import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeCanvasJpegBase64, encodeOwnedCanvasJpegBase64, resizeCanvasBackingStore, releaseCanvasBackingStore } from "./canvas-encode";

afterEach(() => vi.restoreAllMocks());

describe("asynchronous JPEG export on Android WebView", () => {
  it("uses background canvas encoding and preserves the exact base64 JPEG bytes", async () => {
    const canvas = document.createElement("canvas");
    const blob = new Blob(["JPEG"], { type: "image/jpeg" });
    const toBlob = vi.fn((cb: BlobCallback, mime: string, quality: number) => {
      expect(mime).toBe("image/jpeg");
      expect(quality).toBe(0.92);
      cb(blob);
    });
    Object.defineProperty(canvas, "toBlob", { configurable: true, value: toBlob });
    const synchronous = vi.spyOn(canvas, "toDataURL").mockImplementation(() => {
      throw new Error("synchronous encoder must not run");
    });
    await expect(encodeCanvasJpegBase64(canvas, 0.92)).resolves.toBe(btoa("JPEG"));
    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(synchronous).not.toHaveBeenCalled();
  });

  it("rejects failed asynchronous JPEG encoding instead of exporting an empty file", async () => {
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "toBlob", {
      configurable: true, value: (cb: BlobCallback) => cb(null),
    });
    await expect(encodeCanvasJpegBase64(canvas, 0.45)).rejects.toThrow("JPEG encoder failed");
  });

  it("preserves older WebViews without canvas.toBlob, including the requested quality", async () => {
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "toBlob", { configurable: true, value: undefined });
    const legacy = vi.spyOn(canvas, "toDataURL")
      .mockReturnValue("data:image/jpeg;base64," + btoa("fallback"));
    await expect(encodeCanvasJpegBase64(canvas, 0.45)).resolves.toBe(btoa("fallback"));
    expect(legacy).toHaveBeenCalledWith("image/jpeg", 0.45);
  });

  it("rejects corrupt encoding results instead of passing invalid bytes to Android storage", async () => {
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "toBlob", { configurable: true, value: undefined });
    vi.spyOn(canvas, "toDataURL").mockReturnValue("data:image/png;base64,AAAA");
    await expect(encodeCanvasJpegBase64(canvas, 0.92)).rejects.toThrow("invalid image");
  });
});


describe("owned canvas backing storage", () => {
  it("does not reset either dimension when the actual size is unchanged", () => {
    let w = 320, h = 240;
    const setWidth = vi.fn((value: number) => { w = value; });
    const setHeight = vi.fn((value: number) => { h = value; });
    const canvas = {
      get width() { return w; }, set width(value) { setWidth(value); },
      get height() { return h; }, set height(value) { setHeight(value); },
    };
    resizeCanvasBackingStore(canvas, 320, 240);
    expect(setWidth).not.toHaveBeenCalled();
    expect(setHeight).not.toHaveBeenCalled();
    resizeCanvasBackingStore(canvas, 640, 240);
    expect(setWidth).toHaveBeenCalledOnce();
    expect(setHeight).not.toHaveBeenCalled();
    releaseCanvasBackingStore(canvas);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it("retains the original dimensions until asynchronous encoding completes", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 112;
    let finish!: BlobCallback;
    Object.defineProperty(canvas, "toBlob", {
      configurable: true, value: (cb: BlobCallback) => { finish = cb; },
    });
    const pending = encodeOwnedCanvasJpegBase64(canvas, 0.92);
    expect([canvas.width, canvas.height]).toEqual([160, 112]);
    finish(new Blob(["JPEG"], { type: "image/jpeg" }));
    await expect(pending).resolves.toBe(btoa("JPEG"));
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it("releases the temporary export surface on encoder failure", async () => {
    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "toBlob", {
      configurable: true, value: (cb: BlobCallback) => cb(null),
    });
    await expect(encodeOwnedCanvasJpegBase64(canvas, 0.45)).rejects.toThrow("JPEG encoder failed");
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });
});
