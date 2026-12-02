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

it("retains originals with conflicting path or ID records while allowing an unambiguous secured row",()=>{
  const a={id:"a",nativeUri:"content://media/external/file/1"};
  const b={id:"b",nativeUri:"content://media/external/file/2"};
  const conflict={...a,id:"other"};
  expect(currentSecuredNativePaths([a,b],[a,b,conflict],()=>false)).toEqual([b.nativeUri]);
  expect(currentSecuredNativePaths([a,b],[a,b,{...a,nativeUri:"content://media/external/file/3"}],()=>false)).toEqual([b.nativeUri]);
  expect(currentSecuredNativePaths([a,conflict,b],[a,b],()=>false)).toEqual([b.nativeUri]);
  expect(currentSecuredNativePaths([a,a,b],[a,a,b],()=>false)).toEqual([a.nativeUri,b.nativeUri]);
});

it("rejects typed and untyped aliases of the same Safe source without conflating volumes",()=>{
  const a={id:"a",nativeUri:"content://media/external_primary/file/7"};
  const alias={id:"alias",nativeUri:"content://media/external_primary/images/media/7"};
  const card={id:"card",nativeUri:"content://media/external_ABCD-1234/images/media/7"};
  expect(currentSecuredNativePaths([a,card],[a,alias,card],()=>false)).toEqual([card.nativeUri]);
  expect(currentSecuredNativePaths([a,alias,card],[a,alias,card],()=>false)).toEqual([card.nativeUri]);
  expect(currentSecuredNativePaths([a,card],[a,card],()=>false)).toEqual([a.nativeUri,card.nativeUri]);
});
