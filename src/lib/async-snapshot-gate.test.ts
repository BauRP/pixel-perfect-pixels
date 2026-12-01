import { describe, expect, it } from "vitest";
import { createAsyncSnapshotGate, createRevisionReadSlot } from "./async-snapshot-gate";

describe("asynchronous native state freshness", () => {
  it("does not allow a delayed allow-consent reply to overwrite a newer refusal", () => {
    const gate = createAsyncSnapshotGate();
    const oldRead = gate.capture();
    gate.advance();
    expect(gate.isCurrent(oldRead)).toBe(false);
    expect(gate.isCurrent(gate.capture())).toBe(true);
  });
  it("keeps independent network and consent revisions separate", () => {
    const consent = createAsyncSnapshotGate();
    const network = createAsyncSnapshotGate();
    const c = consent.capture(), n = network.capture();
    network.advance();
    expect(consent.isCurrent(c)).toBe(true);
    expect(network.isCurrent(n)).toBe(false);
  });
  it("rejects another pending snapshot once a fresh snapshot has been applied", () => {
    const gate = createAsyncSnapshotGate();
    const first = gate.capture(), second = gate.capture();
    expect(gate.isCurrent(second)).toBe(true);
    gate.advance();
    expect(gate.isCurrent(first)).toBe(false);
  });
});

describe("revision-scoped native read ownership", () => {
  it("allows a new authoritative revision despite a stalled previous read", () => {
    const slot = createRevisionReadSlot<number>();
    const obsolete = slot.begin(0)!;
    expect(slot.begin(0)).toBeNull();
    const current = slot.begin(1)!;
    expect(slot.isPending(0)).toBe(false);
    expect(slot.finish(obsolete)).toBe(false);
    expect(slot.isPending(1)).toBe(true);
    expect(slot.finish(current)).toBe(true);
    expect(slot.isPending(1)).toBe(false);
  });
  it("does not release another lease even when a revision is reused", () => {
    const slot = createRevisionReadSlot<string>();
    const old = slot.begin("1:2")!;
    expect(slot.finish(old)).toBe(true);
    const next = slot.begin("1:2")!;
    expect(slot.finish(old)).toBe(false);
    expect(slot.begin("1:2")).toBeNull();
    expect(slot.finish(next)).toBe(true);
  });
});
