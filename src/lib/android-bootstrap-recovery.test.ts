import { describe, expect, it, vi } from "vitest";
import html from "../../android-index.html?raw";

function bootstrap(marker = "") {
  const doc = document.implementation.createHTMLDocument("test");
  doc.body.innerHTML = '<div id="root">' + marker + '</div>';
  const callbacks: Record<string,(event?:unknown)=>void> = {};
  const host = {addEventListener: (name:string, fn:(event?:unknown)=>void) => {callbacks[name]=fn;}};
  const timers: Array<()=>void> = [];
  const source = html.match(/<script data-nova-boot-error="1">([\s\S]*?)<\/script>/)?.[1];
  if (!source) throw new Error("Missing Android inline bootstrap");
  // Execute the exact packaged parser-time script with an isolated DOM.
  new Function("window","document","setTimeout",source)(host,doc,(fn:()=>void)=>timers.push(fn));
  return {doc,callbacks,timers};
}
describe("Android parser-time recovery",()=>{
  it.each(["data-nova-route-recovery","data-nova-react-recovery","data-nova-privacy-screen","data-nova-route-content"])(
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
