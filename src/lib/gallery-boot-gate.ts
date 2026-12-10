/**
 * Run optional startup work only after Android has reported a real measured
 * gallery layout. The callback is asynchronous even if layout is already
 * ready, so the caller can always assign/cancel the returned subscription.
 * A cancelled or unmounted slot must never start an old native operation.
 */
export function afterMeasuredGalleryLayout(callback: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const root = document.documentElement;
  let finished = false;
  let cancelled = false;
  let queued = false;
  let observer: MutationObserver | null = null;
  const ready = () => document.visibilityState !== "hidden" &&
    root.dataset.novaBootPhase === "gallery-layout-ready";
  const stopObserving = () => {
    observer?.disconnect();
    document.removeEventListener("visibilitychange", check);
  };
  const check = () => {
    if (finished || cancelled || queued || !ready()) return;
    const windowStamp = root.dataset.novaInsetsWindow;
    queued = true;
    // Don't launch optional Capacitor bridge calls during the layout effect.
    // A frame retired before this microtask must not start native work.
    // Keep observing until a still-current ready frame actually admits it.
    void Promise.resolve().then(() => {
      queued = false;
      if (cancelled || finished || !ready()) return;
      if (root.dataset.novaInsetsWindow !== windowStamp) {
        // The previous native window retired before this task started.
        // Requeue only against the newly acknowledged visible window.
        check();
        return;
      }
      finished = true;
      stopObserving();
      callback();
    });
  };
  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver(check);
    observer.observe(root, { attributes: true, attributeFilter: ["data-nova-boot-phase", "data-nova-insets-window"] });
  }
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    cancelled = true;
    stopObserving();
  };
}

/** Automatic Android media reads wait for the same native layout handshake
 * as optional ad work. This avoids opening a permission dialog while the
 * startup UI is still unacknowledged. Browser and explicit user actions
 * are not gated by this helper. */
export function afterAndroidMediaLayout(
  androidBuild: boolean, callback: () => void,
): () => void {
  if (androidBuild) return afterMeasuredGalleryLayout(callback);
  callback();
  return () => {};
}
