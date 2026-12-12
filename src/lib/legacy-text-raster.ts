/** Chromium 74 Android 10 has reproduced fatal remote Skia glyph-cache
 * errors. Prefer its normal text-rendering path instead of requesting
 * optional optimizeLegibility. Do not change language, font family,
 * bidi shaping, sizes, or graphics settings. Android-only caller. */
export function usesLegacyTextRaster(userAgent: string): boolean {
  return /\bAndroid 10(?:[.;\s)]|$)/.test(userAgent)
    && /\bChrome\/74\.0\.3729\.185(?:[\s;)]|$)/.test(userAgent);
}

export function applyLegacyTextRaster(root: HTMLElement, userAgent: string): void {
  if (usesLegacyTextRaster(userAgent)) root.setAttribute("data-nova-legacy-text-raster", "1");
  else root.removeAttribute("data-nova-legacy-text-raster");
}
