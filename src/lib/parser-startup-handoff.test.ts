// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import html from "../../android-index.html?raw";
import { claimNativeStartupRoot, markNativeStartupMonitorArmed, retireNativeParserRecovery } from "./native-startup-state";

function setup() {
  const doc = document.implementation.createHTMLDocument("startup");
  doc.body.innerHTML = '<div id="root"><div id="nova-boot-status">Nova Gallery is starting…</div></div>';
  const root = doc.getElementById("root")!;
  const script = html.match(/<script data-nova-boot-error="1">([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("Missing actual parser startup script");
  let deadline: (() => void) | undefined;
  const fakeWindow = { addEventListener() {} };
  const arm = (callback: () => void) => { deadline = callback; };
  new Function("document", "window", "setTimeout", script)(doc, fakeWindow, arm);
  return {doc, root, expire: () => deadline!()};
}
describe("Android parser to React startup recovery handoff", () => {
  it("keeps real parser fallback available if the React mount was claimed but never armed", () => {
    const {doc, root, expire} = setup();
    claimNativeStartupRoot(root);
    expire();
    expect(doc.querySelector("[data-nova-parser-recovery]")).not.toBeNull();
    expect(root.querySelector("#nova-boot-status")).not.toBeNull();
  });
  it("retires only the independent parser sibling when the monitor eventually arms", () => {
    const {doc, root, expire} = setup();
    claimNativeStartupRoot(root);
    expire();
    markNativeStartupMonitorArmed(root);
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBeNull();
    expect(root.querySelector("#nova-boot-status")).not.toBeNull();
    expect(root.dataset.novaMonitorArmed).toBe("1");
    expect(doc.documentElement.dataset.novaBootPhase).toBeUndefined();
    expire();
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBeNull();
  });
  it("keeps a previously displayed Retry throughout root claim until actual handoff", () => {
    const {doc, root, expire} = setup();
    expire();
    const fallback = doc.querySelector("[data-nova-parser-recovery]");
    expect(fallback).not.toBeNull();
    claimNativeStartupRoot(root);
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBe(fallback);
    markNativeStartupMonitorArmed(root);
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBeNull();
  });
  it("retires the parser sibling when the actual React boundary supplies Retry", () => {
    const {doc, root, expire} = setup();
    expire();
    claimNativeStartupRoot(root);
    root.innerHTML = '<div data-nova-react-recovery><button>Retry gallery</button></div>';
    retireNativeParserRecovery(root);
    expect(root.querySelector("button")?.textContent).toBe("Retry gallery");
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBeNull();
    expect(root.dataset.novaMonitorArmed).toBeUndefined();
    expire();
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBeNull();
  });
  it("never covers a real route even if the React monitor marker is missing", () => {
    const {doc, root, expire} = setup();
    claimNativeStartupRoot(root);
    root.innerHTML = '<main data-nova-route-content>Gallery</main>';
    expire();
    expect(doc.querySelector("[data-nova-parser-recovery]")).toBeNull();
  });
});
