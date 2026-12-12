import { describe, expect, it } from "vitest";
import { applyLegacyTextRaster, usesLegacyTextRaster } from "./legacy-text-raster";

describe("legacy Android glyph raster hint", () => {
  const affected = "Mozilla/5.0 (Linux; Android 10; sdk_phone_x86_64 Build/QSR1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/74.0.3729.185 Mobile Safari/537.36";
  it("targets only the reproduced Android 10 Chromium build", () => {
    expect(usesLegacyTextRaster(affected)).toBe(true);
    for (const ua of [
      affected.replace("Android 10", "Android 11"),
      affected.replace("Android 10", "Android 13"),
      affected.replace("Android 10", "Linux"),
      affected.replace("74.0.3729.185", "74.0.3729.186"),
      affected.replace("74.0.3729.185", "83.0.4103.106"),
      affected.replace("74.0.3729.185", "109.0.5414.123"),
      affected.replace("74.0.3729.185", "74.0.3729.1850"),
      "",
    ]) expect(usesLegacyTextRaster(ua)).toBe(false);
  });
  it("sets and retires only the scoped text hint, preserving locale and direction", () => {
    const root = document.createElement("html");
    root.lang = "ar";
    root.dir = "ltr";
    applyLegacyTextRaster(root, affected);
    expect(root.getAttribute("data-nova-legacy-text-raster")).toBe("1");
    expect(root.lang).toBe("ar");
    expect(root.dir).toBe("ltr");
    applyLegacyTextRaster(root, affected.replace("Android 10", "Android 11"));
    expect(root.hasAttribute("data-nova-legacy-text-raster")).toBe(false);
  });
});
