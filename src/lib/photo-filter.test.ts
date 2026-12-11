import { describe, expect, it } from "vitest";
import { photoFilter } from "./photo-filter";

describe("photo preview and export filter", () => {
  it("does not allocate a filter path for unedited or compression-only photos", () => {
    expect(photoFilter("none", 100, 100)).toBe("");
    expect(photoFilter("compress", 100, 100)).toBe("");
  });
  it("keeps genuine brightness and contrast changes in original order", () => {
    expect(photoFilter("none", 120, 80)).toBe("brightness(1.2) contrast(0.8)");
    expect(photoFilter("none", 100, 80)).toBe("contrast(0.8)");
    expect(photoFilter("compress", 0, 100)).toBe("brightness(0)");
  });
  it("keeps preset filters, including actual vintage contrast, and all real adjustments", () => {
    expect(photoFilter("bw", 100, 100)).toBe("grayscale(1)");
    expect(photoFilter("vintage", 100, 100)).toBe("sepia(0.55) saturate(1.25) contrast(1.06)");
    expect(photoFilter("vintage", 110, 90)).toBe("sepia(0.55) saturate(1.25) contrast(1.06) brightness(1.1) contrast(0.9)");
  });
});
