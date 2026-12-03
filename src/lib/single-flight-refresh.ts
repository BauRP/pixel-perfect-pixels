/**
 * A bounded single-flight scheduler for events that request the same native
 * snapshot. Multiple simultaneous resize/focus/inset events must not create
 * dozens of Capacitor callbacks before Chromium's first paint.
 *
 * At most one request is active and one newer request is queued. Exceptions
 * are delivered to the caller's task and do not poison subsequent refreshes.
 */
export function createSingleFlightRefresh(task: () => Promise<void>): () => void {
  let active = false;
  let queued = false;

  const refresh = () => {
    if (active) {
      queued = true;
      return;
    }
    active = true;
    void Promise.resolve()
      .then(task)
      .catch(() => {
        // The native snapshot task logs its own safe, non-personal error.
        // Always unlock even if a callback rejects unexpectedly.
      })
      .finally(() => {
        active = false;
        if (queued) {
          queued = false;
          refresh();
        }
      });
  };

  return refresh;
}


/** The platform's system-bar appearance is not optional. A stalled legacy
 * status-bar plugin must never block a navigation-icon refresh. Each side
 * has its own bounded, latest-event scheduler. */
export function createSystemBarRefresh(
  nativeAppearance: () => Promise<void>, legacyStatusBar: () => Promise<void>,
): () => void {
  const nativeRefresh = createSingleFlightRefresh(nativeAppearance);
  const legacyRefresh = createSingleFlightRefresh(legacyStatusBar);
  return () => { nativeRefresh(); legacyRefresh(); };
}


/** Read-only native calls can lose their callback after activity recreation.
 * Release the logical deadline while capping physical unanswered requests.
 * Never use this for writes or commands with side effects. */
export function createBoundedSnapshotReader<T>(
  read: () => Promise<T>, deadlineMs: number, physicalLimit = 2,
): () => Promise<T> {
  let outstanding = 0;
  return async () => {
    if (outstanding >= physicalLimit) throw new Error("native snapshot busy");
    outstanding++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const operation = Promise.resolve().then(read).finally(() => { outstanding--; });
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("native snapshot timeout")), deadlineMs);
      });
      return await Promise.race([operation, deadline]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  };
}
