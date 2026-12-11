import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { afterNativeFirstPaint } from "../lib/native-first-paint";
import { afterInitialInsetsOpportunity } from "../lib/initial-insets-opportunity";

/**
 * On older WebViews, a synchronous import of the generated route tree
 * evaluates every page, vault/ad module and UI component before any React
 * startup pixels can be committed. Load the full router as a separate,
 * local-only APK chunk after the first lightweight frame or the bounded
 * 450ms compositor fallback. Give the already-started native inset read
 * at most another 300ms before importing routes. This is an ordering
 * experiment, never a replacement for actual geometry or paint evidence.
 */
export function NativeFirstPaintRouter({ onRouterLoaded }: { onRouterLoaded: () => void }) {
  const [Provider, setProvider] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  // Parent boot-monitor renders change the callback identity. It must not
  // restart lazy route imports and replay router-created during startup.
  const reportLoaded = useRef(onRouterLoaded);
  reportLoaded.current = onRouterLoaded;

  // Arm the complete startup chain in the initial DOM commit, not in
  // two passive effects separated by an intermediate ready-state render.
  // The renderer may paint the placeholder and then stall scheduling effects.
  useLayoutEffect(() => {
    let active = true;
    let cancelInsets: (() => void) | undefined;
    const cancelPaint = afterNativeFirstPaint(() => {
      if (!active) return;
      console.info("[NovaBoot] first-paint-stage-released");
      cancelInsets = afterInitialInsetsOpportunity(() => {
        if (!active) return;
        console.info("[NovaBoot] local-router-import-start");
        void import("../native-router-provider").then(({ NativeRouterProvider }) => {
          if (!active) return;
          reportLoaded.current();
          // First router mount must not depend on a deferred React scheduler
          // turn after the offline startup surface had its paint opportunity.
          flushSync(() => setProvider(() => NativeRouterProvider));
        }).catch(() => {
          if (active) flushSync(() => setFailed(true));
        });
      });
    });
    return () => { active = false; cancelPaint(); cancelInsets?.(); };
  }, []);

  // The outer error boundary renders an accessible Retry action. Never
  // silently swallow a failed local module/chunk load into a black screen.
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
