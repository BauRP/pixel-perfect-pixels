export type StartupSnapshot = {
  isPrivacy: boolean;
  isErrorRecovery: boolean;
  hasGalleryContent: boolean;
  hasShell: boolean;
  hasBottomTabs: boolean;
  layoutPhase: string;
};

/**
 * Pure readiness policy. A route being mounted is NOT enough:
 * tests observed visible-route logs alongside completely black Android
 * screens. Gallery readiness requires the measured 3-tab native geometry,
 * whose own validation separately checks real Android WindowInsets.
 */
export function nativeStartupState(snapshot: StartupSnapshot):
  "ready" | "error-recovery" | "waiting-for-route" | "waiting-for-shell" | "waiting-for-layout" {
  if (snapshot.isErrorRecovery) return "error-recovery";
  if (snapshot.isPrivacy) return "ready";
  if (!snapshot.hasGalleryContent) return "waiting-for-route";
  if (!snapshot.hasShell || !snapshot.hasBottomTabs) return "waiting-for-shell";
  if (snapshot.layoutPhase !== "gallery-layout-ready") return "waiting-for-layout";
  return "ready";
}

/** A route can have DOM nodes but still fail native Android geometry. After
 * the startup timeout offer a NONBLOCKING retry, not a fullscreen overlay. */
export function shouldOfferLayoutRetry(
  state: ReturnType<typeof nativeStartupState>,
): boolean {
  return state === "waiting-for-layout";
}

/** Do not obscure a live gallery merely because the OS has not yet
 * delivered its first insets snapshot. Native watchdog tests geometry
 * independently; the full-screen recovery is reserved for a missing route. */
export function shouldShowBlockingBootOverlay(
  state: ReturnType<typeof nativeStartupState>,
): boolean {
  return state === "waiting-for-route" || state === "waiting-for-shell";
}

/** Claim React's mount without dismissing an already visible parser Retry.
 * A root claim alone does not prove that the React watchdog can take over. */
export function claimNativeStartupRoot(mount: HTMLElement): void {
  mount.dataset.novaReactOwned = "1";
}

/** Remove only the known parser sibling once a replacement recovery owner
 * actually exists. Never mutate children managed by React. */
export function retireNativeParserRecovery(mount: HTMLElement): void {
  const sibling = mount.nextElementSibling;
  if (sibling?.getAttribute("data-nova-parser-recovery") === "1") sibling.remove();
}

/** The parser watchdog may retire only once the React monitor is armed.
 * Remove a late parser-owned sibling without modifying React children.
 * This is recovery ownership, not gallery readiness. */
export function markNativeStartupMonitorArmed(mount: HTMLElement): void {
  mount.dataset.novaMonitorArmed = "1";
  retireNativeParserRecovery(mount);
}

/** A recovery page is not gallery readiness, but must remain accessible. */
export function hasNativeRecoverySurface(root: ParentNode): boolean {
  return !!root.querySelector("[data-nova-react-recovery], [data-nova-error], [data-nova-route-recovery]");
}

/** Early diagnostic callbacks can finish after the real native layout.
 * Preserve the authoritative marker, not a late bootstrap milestone. */
export function recordNativeBootPhase(root: HTMLElement, phase: string): void {
  if (root.dataset.novaBootPhase === "gallery-layout-ready" &&
      (phase === "react-root-committed" || phase === "router-created" ||
       phase === "react-initial-flush-finished" || phase === "react-render-scheduled")) return;
  root.dataset.novaBootPhase = phase;
}

/** Readiness belongs to one actual persistent gallery frame. */
export function clearGalleryLayoutReadiness(root: HTMLElement): boolean {
  if (root.dataset.novaBootPhase !== "gallery-layout-ready") return false;
  delete root.dataset.novaBootPhase;
  return true;
}

/** Reconcile a measured frame with its actual native acknowledgement.
 * Return true only for a new ready transition; unrelated diagnostics survive
 * a negative result. Never leave earlier readiness on changed geometry. */
export function reconcileGalleryLayoutReadiness(root: HTMLElement, ready: boolean): boolean {
  if (!ready) {
    clearGalleryLayoutReadiness(root);
    return false;
  }
  const first = root.dataset.novaBootPhase !== "gallery-layout-ready";
  root.dataset.novaBootPhase = "gallery-layout-ready";
  return first;
}

export type BootOverlay = "quiet" | "loading" | "recovery" | "layout-recovery" | "ready";

/** Keep recovery reachable when a slow route changes state after its deadline. */
export function nextBootOverlay(state: ReturnType<typeof nativeStartupState>, previous: BootOverlay, deadlineReached: boolean, loadingDeadlineReached = false): BootOverlay {
  if (state === "ready" || state === "error-recovery") return "ready";
  if (state === "waiting-for-layout") return deadlineReached ? "layout-recovery" : "quiet";
  if (deadlineReached) return "recovery";
  return loadingDeadlineReached || previous === "loading" ? "loading" : "quiet";
}

/** Route mount/unmount evidence, not ordinary gallery thumbnail mutations. */
function containsMarker(nodes: NodeList, selector: string): boolean {
  return Array.from(nodes).some(node => {
    if (node.nodeType !== 1) return false;
    const element = node as Element;
    return element.matches(selector) || !!element.querySelector(selector);
  });
}
export function hasRemovedRouteMarker(records: ReadonlyArray<Pick<MutationRecord, "removedNodes">>): boolean {
  return records.some(record => containsMarker(record.removedNodes, "[data-nova-route-content]"));
}
export function hasRouteMarkerMutation(records: ReadonlyArray<Pick<MutationRecord, "addedNodes" | "removedNodes">>): boolean {
  return records.some(record => containsMarker(record.addedNodes, "[data-nova-route-content]") || containsMarker(record.removedNodes, "[data-nova-route-content]"));
}

/** Only changes that can affect nativeStartupState should wake its monitor. */
export function hasStartupMarkerMutation(records: ReadonlyArray<Pick<MutationRecord, "addedNodes" | "removedNodes">>): boolean {
  const selector = "[data-nova-route-content], [data-app-shell], [data-bottom-nav], [data-nova-privacy-screen], [data-nova-react-recovery], [data-nova-error], [data-nova-route-recovery]";
  return records.some(record => containsMarker(record.addedNodes, selector) || containsMarker(record.removedNodes, selector));
}

/** Publish actual overlay transitions only. Repeated quiet measurements
 * must not enqueue React updates during its initial synchronous commit.
 * The native layout acknowledgement remains independently authoritative. */
export function createBootOverlayPublisher(publish: (status: BootOverlay) => void) {
  let current: BootOverlay = "quiet";
  return {
    update(state: ReturnType<typeof nativeStartupState>, deadlineReached: boolean, loadingDeadlineReached = false) {
      const next = nextBootOverlay(state, current, deadlineReached, loadingDeadlineReached);
      if (next === current) return false;
      current = next;
      publish(next);
      return true;
    },
  };
}
