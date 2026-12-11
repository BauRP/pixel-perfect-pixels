import { describe, expect, it, vi } from "vitest";
import { afterInitialLayoutCommit } from "./native-first-paint";

describe("legacy initial layout task admission", () => {
  it("yields the commit and measures the latest state without a compositor frame", async () => {
    vi.useFakeTimers();
    try {
      let width = 360;
      const report = vi.fn(() => width);
      afterInitialLayoutCommit(true, report);
      expect(report).not.toHaveBeenCalled();
      width = 640;
      await vi.runAllTimersAsync();
      expect(report).toHaveBeenCalledTimes(1);
      expect(report.mock.results[0].value).toBe(640);
    } finally { vi.useRealTimers(); }
  });
  it("retires the deferred report when the frame unmounts", async () => {
    vi.useFakeTimers();
    try {
      const report = vi.fn();
      const cancel = afterInitialLayoutCommit(true, report);
      cancel();
      await vi.runAllTimersAsync();
      expect(report).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it("preserves immediate reporting on unaffected builds", () => {
    const report = vi.fn();
    const cancel = afterInitialLayoutCommit(false, report);
    expect(report).toHaveBeenCalledTimes(1);
    cancel();
  });
});
