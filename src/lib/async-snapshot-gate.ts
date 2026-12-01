/** An asynchronous read must not overwrite a newer event or read result. */
export function createAsyncSnapshotGate() {
  let revision = 0;
  return {
    capture: () => revision,
    advance: () => { revision += 1; },
    isCurrent: (token: number) => token === revision,
  };
}

/** At most one native read per authoritative revision. A superseded call
 * may remain unresolved in Capacitor, but cannot block or release a newer read. */
export function createRevisionReadSlot<K>() {
  let pending: { revision: K } | null = null;
  return {
    isPending: (revision: K) => pending !== null && pending.revision === revision,
    begin(revision: K) {
      if (pending !== null && pending.revision === revision) return null;
      const lease = { revision };
      pending = lease;
      return lease;
    },
    finish(lease: { revision: K }) {
      if (pending !== lease) return false;
      pending = null;
      return true;
    },
  };
}
