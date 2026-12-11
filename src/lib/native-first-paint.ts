/**
 * Give the lightweight offline startup surface its original two frame
 * opportunities, without requiring a separate React state commit to start
 * the next stage. The timer is armed before touching the frame API, so an
 * unavailable or suspended compositor cannot prevent the deadline.
 * This releases local module loading only, not gallery readiness.
 */
export function afterNativeFirstPaint(callback: () => void, deadlineMs = 450,
  afterFrameTask = true): () => void {
  let done = false;
  let firstFrame: number | undefined;
  let secondFrame: number | undefined;
  let frameTimer: ReturnType<typeof setTimeout> | undefined;
  const cancelFrames = () => {
    if (typeof cancelAnimationFrame === "function") {
      // A broken frame API must not prevent the actual local module import
      // when the independent startup deadline fires.
      try { if (firstFrame !== undefined) cancelAnimationFrame(firstFrame); }
      catch { /* late callback is guarded by done */ }
      try { if (secondFrame !== undefined) cancelAnimationFrame(secondFrame); }
      catch { /* late callback is guarded by done */ }
    }
    if (frameTimer !== undefined) clearTimeout(frameTimer);
  };
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(deadline);
    cancelFrames();
    callback();
  };
  const deadline = setTimeout(finish, deadlineMs);
  if (typeof requestAnimationFrame === "function") {
    try {
      firstFrame = requestAnimationFrame(() => {
        if (done) return;
        try {
          secondFrame = requestAnimationFrame(() => {
            if (done) return;
            if (afterFrameTask) frameTimer = setTimeout(finish, 0);
            else finish();
          });
        } catch { /* the already armed deadline remains authoritative */ }
      });
    } catch { /* old/broken compositor: keep the independent deadline */ }
  }
  return () => {
    done = true;
    clearTimeout(deadline);
    cancelFrames();
  };
}

/** Yield the synchronous initial React commit without waiting for a frame
 * or pretending that the gallery was painted. Only the legacy caller opts
 * in. The callback must measure the current window when it runs. */
export function afterInitialLayoutCommit(defer: boolean, callback: () => void): () => void {
  if (!defer) {
    callback();
    return () => {};
  }
  let cancelled = false;
  const task = setTimeout(() => {
    if (!cancelled) callback();
  }, 0);
  return () => {
    cancelled = true;
    clearTimeout(task);
  };
}
