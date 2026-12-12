import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeLint } from "./check_substantive_lint.mjs";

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
