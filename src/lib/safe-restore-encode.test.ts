import { describe, expect, it, vi } from "vitest";
import { encodeSafeRestoreBlob } from "./safe-restore-encode";

describe("Safe restore encoding", () => {
  it("preserves every byte of a binary video", async () => {
    const raw = new Uint8Array([0, 1, 42, 127, 128, 200, 255]);
    expect(await encodeSafeRestoreBlob(new Blob([raw], { type: "video/mp4" }))).toBe(
      btoa(String.fromCharCode(...raw)),
    );
  });
  it("encodes an empty file as empty base64", async () => {
    expect(await encodeSafeRestoreBlob(new Blob([], { type: "image/jpeg" }))).toBe("");
  });
});

it("rejects before starting or returning restore bytes when the Safe session is no longer current", async () => {
  await expect(
    encodeSafeRestoreBlob(new Blob(["private"]), () => {
      throw new Error("Vault locked");
    }),
  ).rejects.toThrow("Vault locked");
  let current = true;
  const task = encodeSafeRestoreBlob(new Blob(["private"]), () => {
    if (!current) throw new Error("Vault locked");
  });
  current = false;
  await expect(task).rejects.toThrow("Vault locked");
});

it("encodes large decrypted media using bounded aligned slices", async () => {
  const bytes = new Uint8Array(3 * 1024 * 1024 + 7);
  bytes[0] = 255;
  bytes[3 * 1024 * 1024 - 1] = 42;
  bytes[bytes.length - 1] = 128;
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
  try {
    const encoded = await encodeSafeRestoreBlob(new Blob([bytes], { type: "video/mp4" }));
    expect(read.mock.calls.map(([blob]) => blob.size)).toEqual([3 * 1024 * 1024, 7]);
    const decoded = atob(encoded);
    expect(decoded.length).toBe(bytes.length);
    expect(decoded.charCodeAt(0)).toBe(255);
    expect(decoded.charCodeAt(3 * 1024 * 1024 - 1)).toBe(42);
    expect(decoded.charCodeAt(decoded.length - 1)).toBe(128);
  } finally {
    read.mockRestore();
  }
});

it("never starts the next restore slice after the Safe session expires", async () => {
  const original = FileReader.prototype.readAsDataURL;
  let started = 0;
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (
    this: FileReader,
    blob: Blob,
  ) {
    started++;
    original.call(this, blob);
  });
  try {
    const blob = new Blob([new Uint8Array(3 * 1024 * 1024 + 7)]);
    let completedFirst = false;
    await expect(
      encodeSafeRestoreBlob(blob, () => {
        if (started === 1) {
          // FileReader load checks the session, then the next slice checks again.
          // Allow the active reader to finish but retire before admission.
          if (completedFirst) throw Error("Vault locked");
          completedFirst = true;
        }
      }),
    ).rejects.toThrow("Vault locked");
    expect(read).toHaveBeenCalledTimes(1);
  } finally {
    read.mockRestore();
  }
});
