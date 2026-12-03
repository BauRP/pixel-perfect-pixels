type ListenerHandle = { remove: () => Promise<void> };

/** A lost registration acknowledgement must not block all future events.
 * Retire the old callback, cap unanswered registrations, and remove any
 * late handle by its own identity. Never remove a newer subscription. */
export function createRecoverableNativeListener<T>(
  register: (callback: (value: T) => void) => Promise<ListenerHandle>,
  receive: (value: T) => void,
  options: { deadlineMs?: number; onReady?: () => void; onFailure?: () => void } = {},
): () => void {
  let state: "idle" | "pending" | "ready" = "idle";
  let outstanding = 0;
  return () => {
    if (state !== "idle" || outstanding >= 2) return;
    state = "pending";
    outstanding++;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = () => {
      if (!active) return;
      active = false;
      state = "idle";
      if (timer !== undefined) clearTimeout(timer);
      options.onFailure?.();
    };
    timer = setTimeout(fail, options.deadlineMs ?? 5000);
    let operation: Promise<ListenerHandle>;
    try {
      operation = register(value => { if (active) receive(value); });
    } catch {
      outstanding--;
      fail();
      return;
    }
    void Promise.resolve(operation).then(handle => {
      outstanding--;
      if (!active) {
        try { void Promise.resolve(handle.remove()).catch(() => {}); }
        catch { /* original handle already detached */ }
        return;
      }
      clearTimeout(timer);
      state = "ready";
      options.onReady?.();
    }, () => {
      outstanding--;
      fail();
    });
  };
}
