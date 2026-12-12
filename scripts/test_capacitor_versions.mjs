import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { verifyInstalledCapacitorVersions } from "./redact_capacitor_bridge.mjs";

test("accepts only the reviewed installed Capacitor package versions and identities", async () => {
  const root = await mkdtemp(join(tmpdir(), "nova-capacitor-"));
  try {
    for (const name of ["android", "core", "cli"]) {
      await mkdir(join(root, name));
      await writeFile(join(root, name, "package.json"),
        JSON.stringify({ name: "@capacitor/" + name, version: "8.4.3" }));
    }
    await verifyInstalledCapacitorVersions(root);
    for (const name of ["android", "core", "cli"]) {
      const path = join(root, name, "package.json");
      await writeFile(path, JSON.stringify({ name: "@capacitor/" + name, version: "8.4.2" }));
      await assert.rejects(verifyInstalledCapacitorVersions(root), new RegExp("@capacitor/" + name));
      await writeFile(path, JSON.stringify({ name: "@capacitor/" + name, version: "8.4.3" }));
    }
    await writeFile(join(root, "core", "package.json"), JSON.stringify({ name: "wrong-package", version: "8.4.3" }));
    await assert.rejects(verifyInstalledCapacitorVersions(root), /@capacitor\/core/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
