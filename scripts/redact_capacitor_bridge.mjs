// Nova Gallery: redact bridge diagnostics without changing plugin arguments,
// results, dispatch, or the safe boot phase console markers required by CI.
import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

export function redactCapacitorSources(sources) {
  const patches = {
    "Bridge.java": [
      ['methodName +\n                        ", methodData: " +\n                        call.getData().toString()', 'methodName /* Nova: bridge arguments withheld */'],
      ['Logger.error("Unable to execute plugin method", ex);', 'Logger.error("Unable to execute plugin method (details withheld)");'],
      ['Logger.error("Serious error executing plugin", ex);', 'Logger.error("Serious error executing plugin (details withheld)");'],
      ['Logger.error(Logger.tags("callPluginMethod"), "error : " + ex, null);', 'Logger.error(Logger.tags("callPluginMethod"), "Plugin dispatch failed (details withheld)", null);'],
    ],
    "MessageHandler.java": [
      ['action +\n                        ", actionArgs: " +\n                        actionArgs', 'action /* Nova: bridge arguments withheld */'],
      ['Logger.error("JavaScript Error: " + jsonStr);', 'Logger.error("JavaScript Error (payload withheld)");'],
      ['Logger.debug("Sending plugin error: " + data.toString());', 'Logger.debug("Sending plugin error (payload withheld)");'],
      ['Logger.error("Post message error:", ex);', 'Logger.error("Post message error (details withheld)");'],
      ['Logger.error("sendResponseMessage: error: " + ex);', 'Logger.error("sendResponseMessage: error (details withheld)");'],
    ],
    "PluginCall.java": [
      ['Logger.error(Logger.tags("Plugin"), jsonEx.toString(), null);', 'Logger.error(Logger.tags("Plugin"), "Plugin error serialization failed", null);'],
      ['Logger.error(Logger.tags("Plugin"), msg, ex);', 'Logger.error(Logger.tags("Plugin"), "Plugin rejected call (details withheld)", null);'],
      ['Logger.error(Logger.tags("Plugin"), jsonEx.getMessage(), jsonEx);', 'Logger.error(Logger.tags("Plugin"), "Plugin error data serialization failed", null);'],
    ],
  };
  const out = {};
  for (const [name, pairs] of Object.entries(patches)) {
    let source = sources[name];
    if (typeof source !== "string") throw new Error("Missing Capacitor source: " + name);
    for (const [original, replacement] of pairs) {
      const oldCount = source.split(original).length - 1;
      const newCount = source.split(replacement).length - 1;
      if (oldCount === 1 && newCount === 0) source = source.replace(original, () => replacement);
      else if (oldCount !== 0 || newCount !== 1) throw new Error("Unexpected Capacitor log source in " + name + "; review dependency before building");
    }
    out[name] = source;
  }
  return out;
}

export async function patchInstalledCapacitor(root = resolve("node_modules/@capacitor/android")) {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  if (pkg.version !== "8.4.3") throw new Error("Expected reviewed Capacitor Android 8.4.3; review bridge redaction before updating");
  const dir = join(root, "capacitor/src/main/java/com/getcapacitor");
  const names = ["Bridge.java", "MessageHandler.java", "PluginCall.java"];
  const sources = Object.fromEntries(await Promise.all(names.map(async name => [name, await readFile(join(dir, name), "utf8")])));
  const redacted = redactCapacitorSources(sources);
  for (const name of names) if (redacted[name] !== sources[name]) await writeFile(join(dir, name), redacted[name], "utf8");
  console.info("[Nova privacy] Capacitor bridge payload logs disabled; dispatch unchanged");
}
export async function verifyInstalledCapacitorVersions(root = resolve("node_modules/@capacitor")) {
  for (const name of ["android", "core", "cli"]) {
    const pkg = JSON.parse(await readFile(join(root, name, "package.json"), "utf8"));
    if (pkg.name !== "@capacitor/" + name || pkg.version !== "8.4.3")
      throw new Error("Expected reviewed @capacitor/" + name + " 8.4.3");
  }
  console.info("[Nova security] verified installed Capacitor android/core/cli 8.4.3");
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await verifyInstalledCapacitorVersions();
  await patchInstalledCapacitor();
}
