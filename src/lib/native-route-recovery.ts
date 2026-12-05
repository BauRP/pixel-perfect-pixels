/** Never restart a working route, Safe/privacy screen, recovery screen
 * or a gallery suspended in the background. */
export function shouldRetryNativeRoute(state: {
  visible: boolean;
  hasRoute: boolean;
  hasPrivacy: boolean;
  hasRecovery: boolean;
}): boolean {
  return state.visible && !state.hasRoute && !state.hasPrivacy && !state.hasRecovery;
}

/** A backgrounded first launch must not consume its single retry.
 * A real route/recovery is terminal, even when hidden; never invalidate a
 * later route because the initial timer happened to run in the background. */
export function createNativeRouteRetry(
  snapshot: () => Parameters<typeof shouldRetryNativeRoute>[0],
  retry: () => void,
) {
  let enabled = false;
  let finished = false;
  const check = () => {
    if (finished) return true;
    const state = snapshot();
    if (state.hasRoute || state.hasPrivacy || state.hasRecovery) {
      finished = true;
      return true;
    }
    if (!enabled || !shouldRetryNativeRoute(state)) return false;
    finished = true;
    retry();
    return true;
  };
  return {
    enable: () => { enabled = true; return check(); },
    check,
    stop: () => { finished = true; },
  };
}
