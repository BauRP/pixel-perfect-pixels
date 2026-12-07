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
  onRetiredSlotAvailable?: () => void,
): () => Promise<T> {
  let outstanding = 0;
  return () => {
    if (outstanding >= physicalLimit) return Promise.reject(new Error("native snapshot busy"));
    outstanding++;
    let operation: Promise<T>;
    // Start immediately, preserving existing bridge admission ordering.
    try { operation = Promise.resolve(read()); }
    catch (error) { outstanding--; throw error; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expired = false;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new Error("native snapshot timeout"));
      }, deadlineMs);
    });
    return Promise.race([operation.finally(() => {
      const wasFull = outstanding >= physicalLimit;
      outstanding--;
      // A late result never escapes the expired race. Wake a fresh read
      // only when capacity was exhausted, not after normal responses.
      if (expired && wasFull) {
        try { onRetiredSlotAvailable?.(); } catch { /* caller may be gone */ }
      }
    }), deadline])
      .finally(() => { if (timer !== undefined) clearTimeout(timer); });
  };
}

/** Optional platform appearance calls may resolve after the frame is hidden
 * or its theme has changed. Recheck admission between actual commands; a
 * failed unsupported legacy command does not block a still-current refresh. */
export async function runCurrentSystemBarCommands(
  current: () => boolean, commands: ReadonlyArray<() => Promise<unknown>>,
): Promise<void> {
  for (const command of commands) {
    if (!current()) return;
    try { await command(); } catch { /* unsupported optional platform operation */ }
  }
}
