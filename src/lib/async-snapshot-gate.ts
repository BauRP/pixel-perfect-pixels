/** An asynchronous read must not overwrite a newer event or read result. */
export function createAsyncSnapshotGate() {
  let revision = 0;
  return {
    capture: () => revision,
    advance: () => { revision += 1; },
    isCurrent: (token: number) => token === revision,
  };
}
