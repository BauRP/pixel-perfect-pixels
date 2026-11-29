import { describe, expect, it } from "vitest";
import { createAsyncSnapshotGate } from "./async-snapshot-gate";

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
