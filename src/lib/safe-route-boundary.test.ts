import { describe, expect, it } from "vitest";
import { shouldLockSafeOnNavigation } from "./safe-route-boundary";

describe("Safe navigation boundary", () => {
  it("locks on exit to settings, gallery, privacy and unrelated paths", () => {
    for (const route of ["/", "/settings", "/privacy", "/gallery/DCIM", "/safety"]) {
      expect(shouldLockSafeOnNavigation("/safe", route)).toBe(true);
      expect(shouldLockSafeOnNavigation("/safe/folder", route)).toBe(true);
    }
  });
  it("does not lock on entry or navigation inside the Safe", () => {
    expect(shouldLockSafeOnNavigation("/settings", "/safe")).toBe(false);
    expect(shouldLockSafeOnNavigation("/safe", "/safe/folder")).toBe(false);
    expect(shouldLockSafeOnNavigation("/safe/a", "/safe/b")).toBe(false);
    expect(shouldLockSafeOnNavigation("/safe/folder", "/safe/")).toBe(false);
    expect(shouldLockSafeOnNavigation("/", "/settings")).toBe(false);
  });
});
