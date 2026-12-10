import type { GalleryLayoutEvidence } from "./gallery-geometry";

export type NativeLayoutSignal = GalleryLayoutEvidence & { layoutIssue: string };

/**
 * Coalesce layout evidence and acknowledge only a real native reply.
 * This particular command reports measurements; it never changes media,
 * permissions or user data. A lost reply can retire one logical flight,
 * but at most two physical messages may remain unanswered per frame.
 * The existing layout watchdog supplies fresh measurements, not a replay
 * of the old payload. No timer can declare a layout ready.
 */
export function createLayoutSignalPublisher(
  publish: (signal: NativeLayoutSignal) => void | Promise<void>,
  repeatAfterMs = 10_000,
  clock: () => number = () => Date.now(),
  onAcknowledged?: (signal: NativeLayoutSignal) => void,
  acknowledgementDeadlineMs = 5_000,
  onRetiredSlotAvailable?: () => void,
): ((signal: NativeLayoutSignal) => boolean) & {
  isAcknowledged: (signal: NativeLayoutSignal) => boolean;
  observe: (signal: NativeLayoutSignal) => void;
  invalidate: () => void;
  dispose: () => void;
} {
  let lastSignature: string | null = null;
  let acknowledgedSignature: string | null = null;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let disposed = false;
  let lastObservedValid: boolean | undefined;
  let lastObservedSignature: string | null = null;
  let outstanding = 0;
  let outstandingNegative = 0;
  let flight: { timer?: ReturnType<typeof setTimeout> } | null = null;
  const forget = () => {
    lastSignature = null;
    acknowledgedSignature = null;
    lastSentAt = Number.NEGATIVE_INFINITY;
  };
  const send = (signal: NativeLayoutSignal): boolean => {
    if (disposed || flight !== null || outstanding >= 2) return false;
    const negative = signal.layoutIssue !== "OK" || !signal.nativeInsetsReady;
    // A lost pending/error report must not consume both physical slots
    // before the first valid frame can reach Android.
    if (negative && outstandingNegative >= 1) return false;
    const signature = JSON.stringify(signal);
    const now = clock();
    if (signature === lastSignature && now - lastSentAt < repeatAfterMs) return false;
    // A synchronous throw retains the previous retry behavior. No flight
    // is acquired until the bridge actually returns a promise.
    const result = publish(signal);
    // A synchronous submission is rate-limit evidence, not a receipt.
    acknowledgedSignature = null;
    if (result !== undefined) {
      const lease: { timer?: ReturnType<typeof setTimeout> } = {};
      flight = lease;
      outstanding++;
      if (negative) outstandingNegative++;
      lease.timer = setTimeout(() => {
        if (flight !== lease) return;
        flight = null;
        forget();
        // No new command here: the existing bounded watchdog measures
        // the actual current DOM and may send it if a physical slot is free.
      }, acknowledgementDeadlineMs);
      const settle = (acknowledged: boolean) => {
        outstanding--;
        if (negative) outstandingNegative--;
        if (lease.timer !== undefined) clearTimeout(lease.timer);
        // A late reply from a retired flight must never unlock or
        // acknowledge the newer geometry, including after unmount.
        if (disposed) return;
        if (flight !== lease) {
          if (flight === null && outstanding < 2) {
            try { onRetiredSlotAvailable?.(); } catch { /* observer may be disposed */ }
          }
          return;
        }
        flight = null;
        if (!acknowledged) {
          forget();
          return;
        }
        lastSignature = signature;
        acknowledgedSignature = signature;
        lastSentAt = clock();
        try { onAcknowledged?.(signal); } catch { /* observer may be disposed */ }
      };
      void Promise.resolve(result).then(() => settle(true), () => settle(false));
    } else {
      lastSignature = signature;
      lastSentAt = now;
    }
    return true;
  };
  // A backgrounded window cannot lend its acknowledgement to the next
  // visible generation. Retire the logical flight, but keep outstanding
  // physical slots charged until their actual replies settle.
  const invalidate = () => {
    if (flight?.timer !== undefined) clearTimeout(flight.timer);
    flight = null;
    forget();
  };
  // A real loss of the gallery route or usable geometry retires the
  // earlier positive acknowledgement even if the next measurement is
  // byte-identical. Repeated invalid observations do not consume slots.
  const observe = (signal: NativeLayoutSignal) => {
    const valid = signal.layoutIssue === "OK" && signal.nativeInsetsReady;
    const signature = valid ? JSON.stringify(signal) : null;
    // A -> B -> A is not continuous evidence for A, even if every
    // intermediate measurement is individually valid. Retire its receipt.
    if ((lastObservedValid === true && (!valid || signature !== lastObservedSignature)) ||
        (lastObservedValid === false && valid)) invalidate();
    lastObservedValid = valid;
    lastObservedSignature = signature;
  };
  return Object.assign(send, {
    observe,
    invalidate,
    isAcknowledged: (signal: NativeLayoutSignal) =>
      !disposed && flight === null && acknowledgedSignature === JSON.stringify(signal),
    dispose: () => {
      disposed = true;
      invalidate();
    },
  });
}
