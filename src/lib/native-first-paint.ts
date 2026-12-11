/**
 * Give the lightweight offline startup surface its original two frame
 * opportunities, without requiring a separate React state commit to start
 * the next stage. The timer is armed before touching the frame API, so an
 * unavailable or suspended compositor cannot prevent the deadline.
 * This releases local module loading only, not gallery readiness.
 */
export function afterNativeFirstPaint(callback: () => void): () => void {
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
  const deadline = setTimeout(finish, 450);
  if (typeof requestAnimationFrame === "function") {
    try {
      firstFrame = requestAnimationFrame(() => {
        if (done) return;
        try {
          secondFrame = requestAnimationFrame(() => {
            if (!done) frameTimer = setTimeout(finish, 0);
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
