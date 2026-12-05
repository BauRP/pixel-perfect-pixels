import { afterEach, expect, it, vi } from "vitest";
import { afterInitialInsetsOpportunity } from "./initial-insets-opportunity";
afterEach(() => {
  delete document.documentElement.dataset.novaInsetsReady;
  vi.useRealTimers();
});
it("starts route import once measured OS geometry arrives, without waiting for the deadline", () => {
  vi.useFakeTimers();
  const start = vi.fn();
  const stop = afterInitialInsetsOpportunity(start);
  document.documentElement.dataset.novaInsetsReady = "pending";
  document.dispatchEvent(new Event("nova-native-insets"));
  expect(start).not.toHaveBeenCalled();
  document.documentElement.dataset.novaInsetsReady = "true";
  document.dispatchEvent(new Event("nova-native-insets"));
  expect(start).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(400);
  expect(start).toHaveBeenCalledTimes(1);
  stop();
});
it("releases route loading at its deadline without claiming system insets are ready", () => {
  vi.useFakeTimers();
  const start = vi.fn();
  const stop = afterInitialInsetsOpportunity(start);
  vi.advanceTimersByTime(299);
  expect(start).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(start).toHaveBeenCalledTimes(1);
  expect(document.documentElement.dataset.novaInsetsReady).toBeUndefined();
  stop();
});
it("handles an already measured window and cancels an abandoned startup", () => {
  vi.useFakeTimers();
  document.documentElement.dataset.novaInsetsReady = "true";
  const immediate = vi.fn();
  afterInitialInsetsOpportunity(immediate)();
  expect(immediate).toHaveBeenCalledTimes(1);
  delete document.documentElement.dataset.novaInsetsReady;
  const cancelled = vi.fn();
  afterInitialInsetsOpportunity(cancelled)();
  document.documentElement.dataset.novaInsetsReady = "true";
  document.dispatchEvent(new Event("nova-native-insets"));
  vi.advanceTimersByTime(400);
  expect(cancelled).not.toHaveBeenCalled();
});
