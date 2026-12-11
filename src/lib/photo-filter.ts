/** Omit mathematically neutral filters: even brightness(1) contrast(1)
 * creates a filtered image/compositing path in older Chromium. Preserve
 * every non-neutral filter in the original order for preview and export. */
export type FilterPreset = "none" | "vintage" | "bw" | "compress";

const PRESET_CSS: Record<FilterPreset, string> = {
  none: "",
  vintage: "sepia(0.55) saturate(1.25) contrast(1.06)",
  bw: "grayscale(1)",
  compress: "",
};

export function photoFilter(preset: FilterPreset, brightness: number, contrast: number): string {
  const filters = [PRESET_CSS[preset]];
  if (brightness !== 100) filters.push(`brightness(${brightness / 100})`);
  if (contrast !== 100) filters.push(`contrast(${contrast / 100})`);
  return filters.filter(Boolean).join(" ");
}
