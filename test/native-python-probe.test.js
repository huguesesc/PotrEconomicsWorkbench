"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { createProbe, validateReceipt } = require("./native-python-probe");

const receipt = {
  run: "fixed-case", stage: "before", pid: 123, object_id: "345", python: "3.12.0",
  token: "1".repeat(32), values: [5]
};
test("receipt contract rejects task output, stale receipts and restarted/replayed sessions", () => {
  const after = {...receipt, stage:"after", values:[5,6]};
  assert.doesNotThrow(() => validateReceipt(after, receipt.run, "after", receipt));
  for (const changes of [{pid:456},{object_id:"346"},{token:"2".repeat(32)},{run:"stale"},{stage:"before"},{values:[5]},{values:[5,6,6]}]) {
    assert.throws(() => validateReceipt({...after,...changes}, receipt.run,"after",receipt));
  }
  assert.throws(() => validateReceipt({status:"succeeded",stdout:"5"},receipt.run,"before"));
});

const python = process.platform === "win32" ? "python" : "python3";
const available = spawnSync(python, ["--version"]).status === 0;
test("probe snippets: plain interpreter and fresh namespace fail; simulated persistent kernel passes", {skip:!available}, t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"potr-probe-"));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const probe=createProbe(root);
  const run = text => spawnSync(python,["-c",text],{encoding:"utf8"});
  const seed = probe.script("before"), verify = probe.script("after");
  assert.notEqual(run(seed).status,0);
  assert.equal(fs.existsSync(probe.marker("before")),false);
  // Only test the protocol here. This stand-in is NOT Positron or a real GUI.
  const simulated = "get_ipython = lambda: type('SimulatedShell', (), {'kernel': object()})()\n";
  assert.notEqual(run(simulated + verify).status,0);
  assert.equal(fs.existsSync(probe.marker("after")),false);
  const success=run(simulated + seed + verify);
  assert.equal(success.status,0,success.stderr);
  const read = stage => JSON.parse(fs.readFileSync(probe.marker(stage),"utf8"));
  validateReceipt(read("after"),probe.run,"after",read("before"));
});
