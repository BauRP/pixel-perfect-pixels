import { describe, expect, it } from "vitest";
import { hasAsciiControl } from "./ascii-control";

describe("ASCII path control characters", () => {
  it("matches the previous exact control and space policies for every ASCII code", () => {
    for (let code = 0; code < 128; code++) {
      const value = "a" + String.fromCharCode(code) + "b";
      expect(hasAsciiControl(value)).toBe(code <= 31 || code === 127);
      expect(hasAsciiControl(value, true)).toBe(code <= 32 || code === 127);
    }
  });
  it("preserves multilingual labels and non-ASCII characters", () => {
    expect(hasAsciiControl("Қазақша Русский العربية 日本語")).toBe(false);
    expect(hasAsciiControl("\u00a0\u0085😀", true)).toBe(false);
  });
});
