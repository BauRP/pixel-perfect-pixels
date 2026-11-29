import { describe, expect, it } from "vitest";
import { isCompleteMediaForSafeMove } from "./safe-move-integrity";

describe("Safe move source integrity", () => {
  it("accepts complete nonempty reads and unknown MediaStore lengths", () => {
    expect(isCompleteMediaForSafeMove(4, 4)).toBe(true);
    expect(isCompleteMediaForSafeMove(0, 4)).toBe(true);
  });
  it("rejects truncated, changed and empty source files before deletion", () => {
    expect(isCompleteMediaForSafeMove(4, 3)).toBe(false);
    expect(isCompleteMediaForSafeMove(4, 5)).toBe(false);
    expect(isCompleteMediaForSafeMove(4, 0)).toBe(false);
    expect(isCompleteMediaForSafeMove(0, 0)).toBe(false);
    expect(isCompleteMediaForSafeMove(4, NaN)).toBe(false);
    expect(isCompleteMediaForSafeMove(-1, 4)).toBe(false);
  });
});
