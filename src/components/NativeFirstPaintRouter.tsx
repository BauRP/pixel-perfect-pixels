import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { flushSync } from "react-dom";

type NativeRouteModule = { NativeRouterProvider: ComponentType };

/** Start the local module request explicitly after the initial React commit.
 * The light entry still excludes the router and its route tree. Importing
 * asynchronously does not require a painted frame, timer or inset reply.
 * Exactly one request belongs to this bootstrap, including repeated start().
 */
export function createNativeRouterLoad(
  load: () => Promise<NativeRouteModule> = () => import("../native-router-provider"),
) {
  let resolveModule!: (module: NativeRouteModule) => void;
  let rejectModule!: (error: unknown) => void;
  let started = false;
  const result = new Promise<NativeRouteModule>((resolve, reject) => {
    resolveModule = resolve;
    rejectModule = reject;
  });
  return {
    result,
    start() {
      if (started) return;
      started = true;
      console.info("[NovaBoot] local-router-import-start");
      try { void Promise.resolve(load()).then(resolveModule, rejectModule); }
      catch (error) { rejectModule(error); }
    },
  };
}

/** Display the existing lightweight surface until the actual local module
 * resolves. Neither the placeholder nor the import is gallery readiness.
 */
export function NativeFirstPaintRouter({ onRouterLoaded, routerLoad }: {
  onRouterLoaded: () => void; routerLoad: Promise<NativeRouteModule>;
}) {
  const [Provider, setProvider] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  const reportLoaded = useRef(onRouterLoaded);
  reportLoaded.current = onRouterLoaded;

  useLayoutEffect(() => {
    let active = true;
    void routerLoad.then(({ NativeRouterProvider }) => {
      if (!active) return;
      reportLoaded.current();
      flushSync(() => setProvider(() => NativeRouterProvider));
    }).catch(() => {
      if (active) flushSync(() => setFailed(true));
    });
    return () => { active = false; };
  }, [routerLoad]);

  if (failed) throw new Error("Android native route bundle failed to load");
  if (Provider) return <Provider />;
  return (
    <div data-nova-route-pending="true" role="status" aria-live="polite"
      style={{
        minHeight: "75vh", padding: "48px 24px",
        background: "#101116", color: "#f5f5f7",
        fontFamily: "system-ui, sans-serif", fontSize: 16,
      }}>
      Nova Gallery is starting…
    </div>
  );
}
