import { describe, expect, it } from "vitest";
import { safeImportHasSpace } from "./safe-import-space";

describe("encrypted Safe disk capacity preflight", () => {
  it("allows known-good room for encrypted files and metadata", () => {
    expect(safeImportHasSpace(20 * 1024 * 1024, [8 * 1024 * 1024, 4 * 1024 * 1024])).toBe(true);
  });
  it("blocks imports when known free space cannot hold all encrypted copies", () => {
    expect(safeImportHasSpace(2 * 1024 * 1024, [2 * 1024 * 1024])).toBe(false);
    expect(safeImportHasSpace(0, [1])).toBe(false);
    expect(safeImportHasSpace(10 * 1024 * 1024, [9 * 1024 * 1024, 1000])).toBe(false);
  });
  it("keeps the existing rollback path when Android cannot report storage", () => {
    expect(safeImportHasSpace(null, [3 * 1024 * 1024])).toBe(true);
    expect(safeImportHasSpace(NaN, [123])).toBe(true);
  });
});

it("rejects invalid sizes regardless of available capacity, but allows an empty batch",()=>{
  for(const size of [NaN,-1,Infinity,0.5,Number.MAX_SAFE_INTEGER+1]){
    expect(safeImportHasSpace(null,[size])).toBe(false);
    expect(safeImportHasSpace(20*1024*1024,[size])).toBe(false);
  }
  expect(safeImportHasSpace(0,[])).toBe(true);
});

it("reserves the actual Base64 ciphertext size including the AES-GCM tag",()=>{
  const bytes=3*1024*1024;
  const needed=1024*1024+4096+4*Math.ceil((bytes+16)/3);
  expect(safeImportHasSpace(4*1024*1024,[bytes])).toBe(false);
  expect(safeImportHasSpace(needed-1,[bytes])).toBe(false);
  expect(safeImportHasSpace(needed,[bytes])).toBe(true);
  expect(safeImportHasSpace(Number.MAX_SAFE_INTEGER,[Number.MAX_SAFE_INTEGER])).toBe(false);
});
