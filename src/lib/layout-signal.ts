import type { GalleryLayoutEvidence } from "./gallery-geometry";

export type NativeLayoutSignal = GalleryLayoutEvidence & { layoutIssue: string };

/**
 * The native watchdog needs fresh evidence when the layout changes, but a
 * stable frame should not send identical Capacitor callbacks every time an
 * observer or watchdog checks its geometry. A slow repeat allows a transient
 * bridge error to recover without requiring a viewport change.
 */
export function createLayoutSignalPublisher(
  publish: (signal: NativeLayoutSignal) => void | Promise<void>,
  repeatAfterMs = 10_000,
  clock: () => number = () => Date.now(),
  onAcknowledged?: () => void,
): ((signal: NativeLayoutSignal) => boolean) & {
  isAcknowledged: (signal: NativeLayoutSignal) => boolean;
} {
  let lastSignature: string | null = null;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let inFlight = false;
  const send = (signal: NativeLayoutSignal): boolean => {
    if (inFlight) return false;
    const signature = JSON.stringify(signal);
    const now = clock();
    if (signature === lastSignature && now - lastSentAt < repeatAfterMs) {
      return false;
    }
    // A Capacitor Promise resolving, not merely invoking the proxy, is
    // evidence that native code received the measurement. Never flood a
    // stalled bridge; the existing bounded watchdog will try the latest
    // geometry again after this request completes or rejects.
    const result = publish(signal);
    if (result !== undefined) {
      inFlight = true;
      void Promise.resolve(result).then(() => {
        lastSignature = signature;
        lastSentAt = clock();
      }, () => {
        lastSignature = null;
        lastSentAt = Number.NEGATIVE_INFINITY;
      }).finally(() => {
        inFlight = false;
        // Re-measure the current frame promptly, not the old submitted
        // geometry. Rejection must not create an immediate retry loop.
        if (lastSignature === signature) {
          try { onAcknowledged?.(); } catch { /* observer may be disposed */ }
        }
      });
    } else {
      lastSignature = signature;
      lastSentAt = now;
    }
    return true;
  };
  return Object.assign(send, {
    isAcknowledged: (signal: NativeLayoutSignal) =>
      !inFlight && lastSignature === JSON.stringify(signal),
  });
}
