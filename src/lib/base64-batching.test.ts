import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeBase64BlobInBatches, decodeBase64InBatches, encodeBase64InBatches, matchesCanonicalBase64 } from "./base64-batching";

afterEach(() => vi.useRealTimers());

describe("responsive native file base64 decoding", () => {
  it("preserves exact binary content across padded and unpadded chunk boundaries", async () => {
    const raw = new Uint8Array([0, 1, 2, 3, 4, 127, 128, 254, 255, 0, 9, 10, 123]);
    const encoded = btoa(String.fromCharCode(...raw));
    expect(Array.from(await decodeBase64InBatches(encoded, 8))).toEqual(Array.from(raw));
    expect(Array.from(await decodeBase64InBatches("AQIDBA", 4))).toEqual([1, 2, 3, 4]);
    expect(Array.from(await decodeBase64InBatches("AQ ID\nBA==", 4))).toEqual([1, 2, 3, 4]);
    expect(Array.from(await decodeBase64InBatches("", 4))).toEqual([]);
  });

  it("yields between decoding segments so the renderer can handle input", async () => {
    vi.useFakeTimers();
    const encoded = btoa(String.fromCharCode(...Array.from({ length: 192 }, (_, i) => i)));
    const ongoing = decodeBase64InBatches(encoded, 32);
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    const decoded = await ongoing;
    expect(decoded).toHaveLength(192);
    expect(decoded[191]).toBe(191);
  });

  it("propagates corrupt native data instead of creating a wrong media file", async () => {
    await expect(decodeBase64InBatches("AQID$")).rejects.toThrow();
  });

  it("accepts the same complete encoded bytes regardless of chunk size", async () => {
    const raw = new Uint8Array(1024);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 73) & 255;
    const encoded = btoa(String.fromCharCode(...raw));
    expect(await decodeBase64InBatches(encoded, 64)).toEqual(
      await decodeBase64InBatches(encoded, 512),
    );
  });
});

describe("responsive encrypted Safe base64 encoding", () => {
  it("matches the existing binary format for boundary lengths and zero bytes", async () => {
    for (const size of [0, 1, 2, 3, 4, 17, 255, 1025]) {
      const raw = Uint8Array.from({ length: size }, (_, i) => (i * 73) % 256);
      const oldBinary = Array.from(raw, v => String.fromCharCode(v)).join("");
      const encoded = await encodeBase64InBatches(raw, 11);
      expect(encoded).toBe(btoa(oldBinary));
    }
  });

  it("round-trips a large encrypted payload with the original byte order", async () => {
    const raw = Uint8Array.from({ length: 207_011 }, (_, i) => (i * 41 + 7) % 256);
    const encoded = await encodeBase64InBatches(raw, 12_287);
    expect(await decodeBase64InBatches(encoded, 16384)).toEqual(raw);
    expect(await encodeBase64InBatches(raw.buffer, 192 * 1024)).toBe(encoded);
  });

  it("yields between chunks instead of blocking old WebView touch events", async () => {
    vi.useFakeTimers();
    const task = encodeBase64InBatches(new Uint8Array(72), 12);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await vi.runAllTimersAsync();
    expect(await task).toBe(btoa(String.fromCharCode(...new Uint8Array(72))));
  });
});

it("rejects padding between otherwise valid decoding chunks", async () => {
  for (const value of ["AQ==Ag==","AQI=AwQ=","AQID====","AQIDB","AQ==AQID"])
    await expect(decodeBase64InBatches(value,4)).rejects.toThrow();
});
it("stops decoding on permission invalidation at the next yield", async () => {
  vi.useFakeTimers();
  let valid=true;
  const guard=vi.fn(()=>{if(!valid) throw new Error("Media no longer available");});
  const work=decodeBase64InBatches("AQIDBAUGBwgJ",4,guard);
  const failure=expect(work).rejects.toThrow("Media no longer available");
  valid=false;
  await vi.runAllTimersAsync();
  await failure;
  expect(guard).toHaveBeenCalledTimes(3);
});

it("stops encoding at the next chunk after the Safe session is locked",async()=>{
  vi.useFakeTimers();
  let valid=true;
  const guard=vi.fn(()=>{if(!valid)throw new Error("Vault locked");});
  const task=encodeBase64InBatches(new Uint8Array(72),12,guard);
  const failure=expect(task).rejects.toThrow("Vault locked");
  valid=false;
  await vi.runAllTimersAsync();
  await failure;
  expect(guard).toHaveBeenCalledTimes(3);
});

it("clears the partially decoded owned buffer when a later chunk is corrupt",async()=>{
  const fill=vi.spyOn(Uint8Array.prototype,"fill");
  try{
    await expect(decodeBase64InBatches("AQIDBA!G",4)).rejects.toThrow();
    expect(fill).toHaveBeenCalledWith(0,0,3);
  }finally{fill.mockRestore();}
});


it("preflights a known expected size before decoding and preserves valid padded/unpadded input",async()=>{
  const decode=vi.spyOn(globalThis,"atob");
  try{
    await expect(decodeBase64InBatches("AQIDBA==",4,()=>{},3)).rejects.toThrow("Media changed or incomplete read");
    expect(decode).not.toHaveBeenCalled();
    expect(Array.from(await decodeBase64InBatches("AQ ID\nBA",4,()=>{},4))).toEqual([1,2,3,4]);
  }finally{decode.mockRestore();}
});


it("preserves exact Blob bytes across chunks, whitespace and padding without a whole decoded byte array",async()=>{
  const data=Uint8Array.from({length:1025},(_,i)=>(i*71)&255);
  const encoded=btoa(String.fromCharCode(...data));
  const fill=vi.spyOn(Uint8Array.prototype,"fill");
  try{
    const blob=await decodeBase64BlobInBatches(encoded,128,()=>{},data.length);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(data);
    expect(fill.mock.contexts.filter(x=>x instanceof Uint8Array && x.length===96).length).toBeGreaterThan(1);
    expect(new Uint8Array(await (await decodeBase64BlobInBatches("AQ ID\nBA",4)).arrayBuffer())).toEqual(new Uint8Array([1,2,3,4]));
    await expect(decodeBase64BlobInBatches("AQ==Ag==",4)).rejects.toThrow();
    await expect(decodeBase64BlobInBatches("AQIDBA==",4,()=>{},3)).rejects.toThrow("incomplete read");
  }finally{fill.mockRestore();}
});
it("does not publish a partially decoded Blob after authorization changes",async()=>{
  vi.useFakeTimers();
  let current=true;
  const result=decodeBase64BlobInBatches("AQIDBAUGBwgJ",4,()=>{if(!current)throw Error("Vault locked");});
  const rejected=expect(result).rejects.toThrow("Vault locked");
  current=false;
  await vi.runAllTimersAsync();
  await rejected;
});

describe("bounded exact Safe ciphertext readback", () => {
  it("accepts only the same canonical payload with optional ASCII whitespace", async () => {
    for (const value of ["AQIDBA==", " AQ\tID\nBA=\r=\f "])
      expect(await matchesCanonicalBase64(value, "AQIDBA==")).toBe(true);
    for (const value of ["AQIDBA=", "AQIDBA==A", "AQIEBA==", "AQID\vBA==", "AQID\u00a0BA=="])
      expect(await matchesCanonicalBase64(value, "AQIDBA==")).toBe(false);
  });
  it("compares a large wrapped payload without full normalization and cancels after lock", async () => {
    vi.useFakeTimers();
    const expected = "AQID".repeat(100_000);
    const wrapped = expected.slice(0, 260_000) + "\r\n" + expected.slice(260_000);
    const good = matchesCanonicalBase64(wrapped, expected);
    await vi.runAllTimersAsync();
    expect(await good).toBe(true);
    let active = true;
    const pending = matchesCanonicalBase64(wrapped, expected, () => {
      if (!active) throw Error("Vault locked");
    });
    const rejected = expect(pending).rejects.toThrow("Vault locked");
    active = false;
    await vi.runAllTimersAsync();
    await rejected;
  });
});
