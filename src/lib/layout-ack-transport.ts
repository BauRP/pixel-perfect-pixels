/** One alternate, read-only acknowledgement per document. Android's
 * normal Capacitor Promise remains the primary path. A correlated native
 * WebMessage may settle the same measurement if its normal reply stalls.
 * No extra plugin call, replay, or timer is allowed to assert readiness. */
const PREFIX = "nova-layout-accepted:";
const LOCAL_ORIGIN = "https://localhost";

export function createLayoutAckTransport(
  host: Pick<Window, "addEventListener" | "removeEventListener">,
  nonce: () => string,
  onAlternative: () => void,
  deadlineMs = 5000,
) {
  let offered = false;
  return (eligible: boolean, request: (token?: string) => Promise<void>): Promise<void> => {
    if (!eligible || offered) return request();
    let token: string;
    try { token = nonce(); } catch { return request(); }
    if (!/^[0-9a-f]{32}$/.test(token)) return request();
    offered = true;
    return new Promise<void>((resolve, reject) => {
      let listening = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const retire = () => {
        if (!listening) return;
        listening = false;
        host.removeEventListener("message", receive);
        if (timer !== undefined) clearTimeout(timer);
      };
      function receive(raw: Event) {
        const event = raw as MessageEvent;
        // Native postWebMessage has no web frame source. Also bind to the
        // per-request nonce and the local origin (empty for native senders).
        if (!listening || event.source !== null ||
            (event.origin !== "" && event.origin !== LOCAL_ORIGIN) ||
            event.data !== PREFIX + token) return;
        retire();
        onAlternative();
        resolve();
      }
      host.addEventListener("message", receive);
      // Only retire the optional listener. If the native Promise is lost,
      // its physical slot remains occupied in the layout publisher.
      timer = setTimeout(retire, deadlineMs);
      try {
        void Promise.resolve(request(token)).then(
          () => { retire(); resolve(); },
          error => { retire(); reject(error); },
        );
      } catch (error) { retire(); reject(error); }
    });
  };
}

export function layoutAckNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => ("0" + value.toString(16)).slice(-2)).join("");
}
