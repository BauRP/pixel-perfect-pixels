import { describe, expect, it } from "vitest";
import { isCompleteMediaForSafeMove, currentSecuredNativePaths } from "./safe-move-integrity";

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

describe("Safe move original revalidation", () => {
  const a={id:"one",nativeUri:"content://media/external/file/1"};
  const b={id:"two",nativeUri:"content://media/external/file/2"};
  it("only deletes the same authorized secured row, in selection order", () => {
    expect(currentSecuredNativePaths([b,a,b],[a,b],()=>false)).toEqual([b.nativeUri,a.nativeUri]);
    expect(currentSecuredNativePaths([a,b],[{...a},b],()=>false)).toEqual([b.nativeUri]);
  });
  it("keeps originals when permission or protection changes during encryption", () => {
    expect(currentSecuredNativePaths([a,b],[],()=>false)).toEqual([]);
    expect(currentSecuredNativePaths([a,b],[a,b],id=>id==="one")).toEqual([b.nativeUri]);
    expect(currentSecuredNativePaths([{id:"browser"}],[{id:"browser"}],()=>false)).toEqual([]);
  });
});
