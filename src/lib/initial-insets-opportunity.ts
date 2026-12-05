/**
 * The lightweight Android startup shell already started the real native
 * inset read. Let that read finish before the heavy route import if possible.
 * A timeout releases only module loading, never UI readiness or permissions.
 * This helper neither reads the bridge nor retries it.
 */
export function afterInitialInsetsOpportunity(callback: () => void, maxWaitMs = 300): () => void {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    if (timer !== undefined) clearTimeout(timer);
    document.removeEventListener("nova-native-insets", check);
  };
  const finish = () => {
    if (done) return;
    done = true;
    cleanup();
    callback();
  };
  function check() {
    if (document.documentElement.dataset.novaInsetsReady === "true") finish();
  }
  document.addEventListener("nova-native-insets", check);
  timer = setTimeout(finish, maxWaitMs);
  check();
  return () => { done = true; cleanup(); };
}
