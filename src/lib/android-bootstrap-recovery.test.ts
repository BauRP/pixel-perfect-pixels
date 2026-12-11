import { describe, expect, it, vi } from "vitest";
import html from "../../android-index.html?raw";
import { claimNativeStartupRoot, markNativeStartupMonitorArmed } from "./native-startup-state";

function bootstrap(marker = "") {
  const doc = document.implementation.createHTMLDocument("test");
  doc.body.innerHTML = '<div id="root">' + marker + '</div>';
  const callbacks: Record<string,(event?:unknown)=>void> = {};
  const documentCallbacks: Record<string,(event?:unknown)=>void> = {};
  const listen = doc.addEventListener.bind(doc);
  doc.addEventListener = ((name: string, fn: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
    if (name === "DOMContentLoaded" && typeof fn === "function") documentCallbacks[name] = fn as (event?:unknown)=>void;
    else listen(name, fn, options);
  }) as typeof doc.addEventListener;
  const host = {addEventListener: (name:string, fn:(event?:unknown)=>void) => {callbacks[name]=fn;}};
  const timers: Array<()=>void> = [];
  const source = html.match(/<script data-nova-boot-error="1">([\s\S]*?)<\/script>/)?.[1];
  if (!source) throw new Error("Missing Android inline bootstrap");
  // Execute the exact packaged parser-time script with an isolated DOM.
  new Function("window","document","setTimeout",source)(host,doc,(fn:()=>void)=>timers.push(fn));
  return {doc,callbacks,timers,documentCallbacks};
}
describe("Android parser-time recovery",()=>{
  it.each(["data-nova-route-recovery","data-nova-react-recovery","data-nova-privacy-screen","data-nova-route-content","data-nova-router-boot-monitor","data-nova-layout-recovery"])(
    "never overlays an already mounted %s", marker=>{
      const {doc,callbacks,timers}=bootstrap("<div "+marker+"></div>");
      callbacks.error({message:"private-photo.jpg"});
      callbacks.unhandledrejection({reason:new Error("private-folder")});
      timers.forEach(fn=>fn());
      expect(doc.querySelector("[data-nova-error]")).toBeNull();
      expect(doc.querySelector("["+marker+"]")).not.toBeNull();
    });
  it("keeps one retry and never exposes raw exception text",()=>{
    const {doc,callbacks,timers}=bootstrap();
    callbacks.error({message:"private-photo.jpg"});
    callbacks.unhandledrejection({reason:new Error("private-folder")});
    timers.forEach(fn=>fn());
    expect(doc.querySelectorAll("[data-nova-error]")).toHaveLength(1);
    expect(doc.querySelector("[data-nova-error] button")?.textContent).toBe("Retry");
    expect(doc.body.textContent).not.toContain("private-photo.jpg");
    expect(doc.body.textContent).not.toContain("private-folder");
  });
});

it("offers immediate recovery for the failed startup module without hiding the retry below the placeholder", () => {
  const {doc, callbacks} = bootstrap('<div id="nova-boot-status">Starting</div>');
  const image = doc.createElement("img");
  callbacks.error({target:image});
  expect(doc.querySelector("[data-nova-error]")).toBeNull();
  const script = doc.createElement("script");
  script.type = "module"; script.src = "./assets/app.js";
  callbacks.error({target:script});
  expect(doc.querySelector("#nova-boot-status")).toBeNull();
  expect(doc.querySelector("[data-nova-error] button")?.textContent).toBe("Retry");
});
it("remembers a boot error before the root exists, without replacing a live route", () => {
  for (const live of [false,true]) {
    const {doc,callbacks,documentCallbacks} = bootstrap();
    doc.getElementById("root")?.remove();
    callbacks.error({message:"early failure"});
    doc.body.innerHTML = live ? '<div id="root"><div data-nova-route-content></div></div>' : '<div id="root"><div id="nova-boot-status">Starting</div></div>';
    documentCallbacks.DOMContentLoaded();
    expect(!!doc.querySelector("[data-nova-error]")).toBe(!live);
  }
});

it("recovers a missing local polyfill but ignores unrelated script resource errors", () => {
  const {doc, callbacks} = bootstrap();
  const script = doc.createElement("script");
  script.setAttribute("src", "./assets/optional.js");
  callbacks.error({target:script});
  expect(doc.querySelector("[data-nova-error]")).toBeNull();
  script.setAttribute("src", "./assets/nova-core-polyfills.js");
  callbacks.error({target:script});
  expect(doc.querySelector("[data-nova-error] button")?.textContent).toBe("Retry");
});


it("keeps parser recovery outside the React mount and removes it on late startup", () => {
  const {doc, callbacks, timers} = bootstrap('<div id="nova-boot-status">Starting</div>');
  const mount = doc.getElementById("root")!;
  callbacks.error({message:"early module error"});
  const fallback = doc.querySelector("[data-nova-parser-recovery]");
  expect(fallback).not.toBeNull();
  expect(mount.contains(fallback)).toBe(false);
  expect(mount.nextElementSibling).toBe(fallback);
  claimNativeStartupRoot(mount);
  expect(doc.querySelector("[data-nova-error]")).toBe(fallback);
  expect(mount.dataset.novaReactOwned).toBe("1");
  mount.innerHTML = '<div data-nova-route-pending>Starting</div>';
  timers.forEach(fn=>fn());
  expect(doc.querySelector("[data-nova-error]")).toBe(fallback);
  markNativeStartupMonitorArmed(mount);
  expect(doc.querySelector("[data-nova-error]")).toBeNull();
  callbacks.error({message:"optional startup error"});
  callbacks.unhandledrejection({reason:Error("optional rejection")});
  timers.forEach(fn=>fn());
  expect(doc.querySelector("[data-nova-error]")).toBeNull();
  expect(mount.querySelector("[data-nova-route-pending]")).not.toBeNull();
});

it("restores independent parser recovery if initial React bootstrap throws", () => {
  const {doc, callbacks} = bootstrap();
  const mount = doc.getElementById("root")!;
  claimNativeStartupRoot(mount);
  mount.innerHTML = '<div data-nova-route-pending>Starting</div>';
  mount.removeAttribute("data-nova-react-owned");
  callbacks.error({message:"bootstrap failed"});
  expect(doc.querySelector("[data-nova-parser-recovery] button")?.textContent).toBe("Retry");
  expect(mount.querySelector("[data-nova-route-pending]")).not.toBeNull();
  expect(mount.querySelector("[data-nova-error]")).toBeNull();
});
