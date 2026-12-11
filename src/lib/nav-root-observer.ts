/** BottomNav writes this inherited output itself. Exclude just that
 * property; retain every other root inline style, including Capacitor's
 * own safe-area properties, font size, and custom values. */
function navRootInputs(root: HTMLElement): string {
  const values: Array<[string, string, string]> = [];
  const style = root.style;
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);
    if (name === "--app-measured-nav-height") continue;
    values.push([name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
  }
  return JSON.stringify([root.dataset.imeOpen, values]);
}

/** Ignore self-generated reserve mutations without deferring a real
 * inset/keyboard change or depending on requestAnimationFrame. Native
 * and browser resize/font measurements keep their existing observers. */
export function observeNavRootInputs(root: HTMLElement, measure: () => void): () => void {
  let previous = navRootInputs(root);
  let stopped = false;
  const observer = new MutationObserver(() => {
    if (stopped) return;
    const next = navRootInputs(root);
    if (next === previous) return;
    previous = next;
    measure();
  });
  observer.observe(root, { attributes: true, attributeFilter: ["style", "data-ime-open"] });
  return () => {
    stopped = true;
    observer.disconnect();
  };
}
