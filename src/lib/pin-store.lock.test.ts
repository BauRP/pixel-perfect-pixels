import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({lock: vi.fn(), unlocked: true}));
vi.mock("./vault-store", () => ({
  useVault: vi.fn(),
  vault: {isUnlocked: () => mock.unlocked, lock: mock.lock},
}));
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks(); mock.unlocked = true;
  sessionStorage.clear(); localStorage.clear();
  mock.lock.mockImplementation(() => {mock.unlocked = false;});
});
afterEach(() => vi.restoreAllMocks());
describe("Safe lock when browser storage fails", () => {
  it("wipes live encryption authorization despite a failed session marker removal", async () => {
    const {safePin} = await import("./pin-store");
    sessionStorage.setItem("vault.safe.unlocked.session", "1");
    expect(safePin.isUnlocked()).toBe(true);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {throw new Error("storage unavailable");});
    expect(() => safePin.lock()).not.toThrow();
    expect(mock.lock).toHaveBeenCalledTimes(1);
    expect(safePin.isUnlocked()).toBe(false);
  });
  it("still locks on a failed PIN reset without claiming the reset succeeded", async () => {
    const {safePin} = await import("./pin-store");
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {throw new Error("storage unavailable");});
    expect(() => safePin.reset()).toThrow("storage unavailable");
    expect(mock.lock).toHaveBeenCalledTimes(1);
    expect(safePin.isUnlocked()).toBe(false);
  });
});
