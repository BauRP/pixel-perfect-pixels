import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeLint, passesQualityBudget, passesCleanFileGate } from "./check_substantive_lint.mjs";

test("separates visible formatting debt without ignoring code errors or fatal parser failures", () => {
  assert.deepEqual(summarizeLint([{messages:[
    {severity:2,ruleId:"prettier/prettier"},
    {severity:2,ruleId:"no-undef"},
    {severity:2,ruleId:null,fatal:true},
    {severity:1,ruleId:"react-refresh/only-export-components"},
  ]}]),{formatting:1,substantive:2,warnings:1});
  assert.throws(()=>summarizeLint([]));
  assert.throws(()=>summarizeLint([{messages:null}]));
  assert.throws(()=>summarizeLint([{messages:[{severity:0}]}]));
});

test("blocks new lint debt and all substantive errors", () => {
  const limits = { formatting: 100, warnings: 5 };
  assert.equal(passesQualityBudget({formatting:100,warnings:5,substantive:0},limits),true);
  assert.equal(passesQualityBudget({formatting:101,warnings:5,substantive:0},limits),false);
  assert.equal(passesQualityBudget({formatting:0,warnings:6,substantive:0},limits),false);
  assert.equal(passesQualityBudget({formatting:0,warnings:0,substantive:1},limits),false);
  assert.throws(()=>passesQualityBudget({formatting:0,warnings:0,substantive:0},{formatting:-1,warnings:5}));
});

test("clean-file policy prevents regressions masked by unrelated debt reductions", () => {
  const root = "/project";
  const paths = ["src/lib/native-vault.ts", "src/lib/safe-restore-stream.ts"];
  const clean = paths.map(filePath => ({ filePath: root + "/" + filePath, messages: [] }));
  assert.equal(passesCleanFileGate(clean, paths, root), true);
  assert.equal(passesCleanFileGate(clean.slice(0, 1), paths, root), false);
  assert.equal(passesCleanFileGate([...clean, clean[0]], paths, root), false);
  assert.equal(passesCleanFileGate([
    clean[0], { ...clean[1], messages: [{ severity: 1, ruleId: "example" }] },
  ], paths, root), false);
  assert.equal(passesCleanFileGate([
    clean[0], { ...clean[1], messages: [{ severity: 2, ruleId: "prettier/prettier" }] },
  ], paths, root), false);
  assert.throws(() => passesCleanFileGate(clean, [], root));
  assert.throws(() => passesCleanFileGate(clean, ["../outside.ts"], root));
});
