type ListenerHandle = { remove: () => Promise<void> };

/** A lost registration acknowledgement must not block all future events.
 * Retire the old callback, cap unanswered registrations, and remove any
 * late handle by its own identity. Never remove a newer subscription. */
export function createRecoverableNativeListener<T>(
  register: (callback: (value: T) => void) => Promise<ListenerHandle>,
  receive: (value: T) => void,
  options: { deadlineMs?: number; onReady?: () => void; onFailure?: () => void; onRetiredSlotAvailable?: () => void } = {},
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
    const release = () => {
      const wasFull = outstanding >= 2;
      outstanding--;
      if (!active && wasFull && state === "idle") {
        try { options.onRetiredSlotAvailable?.(); } catch { /* caller may be gone */ }
      }
    };
    void Promise.resolve(operation).then(handle => {
      release();
      if (!active) {
        try { void Promise.resolve(handle.remove()).catch(() => {}); }
        catch { /* original handle already detached */ }
        return;
      }
      clearTimeout(timer);
      state = "ready";
      options.onReady?.();
    }, () => {
      release();
      fail();
    });
  };
}


/** A timed-out startup registration is retired by the caller. Remove its
 * late handle by identity, and cap outstanding acknowledgements per event. */
export function createBoundedNativeRegistration(deadlineMs = 5000) {
  const outstanding = new Map<string, number>();
  return (key: string, register: () => Promise<ListenerHandle>): Promise<ListenerHandle> => {
    const count = outstanding.get(key) ?? 0;
    if (count >= 2) return Promise.reject(new Error("native listener busy"));
    outstanding.set(key, count + 1);
    const release = () => {
      const remaining = (outstanding.get(key) ?? 1) - 1;
      if (remaining === 0) outstanding.delete(key);
      else outstanding.set(key, remaining);
    };
    return new Promise<ListenerHandle>((resolve, reject) => {
      let expired = false;
      const timer = setTimeout(() => { expired = true; reject(new Error("native listener timeout")); }, deadlineMs);
      let operation: Promise<ListenerHandle>;
      try { operation = Promise.resolve(register()); }
      catch (error) { clearTimeout(timer); release(); reject(error); return; }
      void operation.then(handle => {
        clearTimeout(timer); release();
        if (expired) {
          try { void Promise.resolve(handle.remove()).catch(() => {}); }
          catch { /* original handle already detached */ }
          return;
        }
        resolve(handle);
      }, error => { clearTimeout(timer); release(); if (!expired) reject(error); });
    });
  };
}
