/** Subscriber code is outside the storage transaction. An observer failure
 * must not turn a committed write into a failed import or skip other views. */
export function notifyStoreListeners(listeners: Iterable<() => void>): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      // Never log exception details: a subscriber may handle private media.
      console.warn("[store] subscriber notification failed");
    }
  }
}
