"use strict";
// Test fixture only. Create the second selection only after the pane round-trip.
const path = require("node:path");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

function createProbe(root, run = randomUUID()) {
  assert.match(run, /^[a-zA-Z0-9-]+$/);
  const marker = stage => path.join(root, ".potr-native-python-" + run + "-" + stage + ".json");
  const script = stage => {
    assert.ok(stage === "before" || stage === "after");
    const file = marker(stage);
    const lines = [
      "import json, os, sys, uuid",
      "from pathlib import Path",
      // Fail closed on python3 file.py, a terminal command or a plain IPython shell.
      "assert getattr(get_ipython(), 'kernel', None) is not None, 'Expected an interactive IPython kernel'",
      ...(stage === "before" ? [
        "_potr_gui_state = {'run': " + JSON.stringify(run) + ", 'token': uuid.uuid4().hex, 'values': [2 + 3]}"
      ] : [
        "assert _potr_gui_state['run'] == " + JSON.stringify(run) + ", 'Unexpected probe state'",
        "assert _potr_gui_state['values'] == [5], 'Missing or already-used state'",
        "_potr_gui_state['values'].append(_potr_gui_state['values'][0] + 1)"
      ]),
      "_potr_gui_receipt = dict(_potr_gui_state, stage=" + JSON.stringify(stage) + ", pid=os.getpid(), object_id=str(id(_potr_gui_state)), python=sys.version.split()[0])",
      "_potr_gui_marker = Path(" + JSON.stringify(file) + ")",
      "_potr_gui_temp = _potr_gui_marker.with_suffix('.partial')",
      "_potr_gui_temp.write_text(json.dumps(_potr_gui_receipt), encoding='utf-8')",
      "_potr_gui_temp.replace(_potr_gui_marker)"
    ];
    return lines.join("\n") + "\n";
  };
  return {run, marker, script};
}

function validateReceipt(receipt, run, stage, before) {
  assert.equal(receipt.run, run, "Stale/wrong probe");
  assert.equal(receipt.stage, stage);
  assert.match(receipt.token, /^[0-9a-f]{32}$/);
  assert.ok(Number.isInteger(receipt.pid) && receipt.pid > 0);
  assert.match(receipt.object_id, /^[0-9]+$/);
  assert.match(receipt.python, /^[0-9]+\.[0-9]+\./);
  assert.deepEqual(receipt.values, stage === "before" ? [5] : [5, 6]);
  if (stage === "after") {
    assert.ok(before, "No pre-swap receipt");
    validateReceipt(before, run, "before");
    for (const key of ["pid", "object_id", "token", "python"]) assert.equal(receipt[key], before[key], "Session changed: " + key);
  }
  return receipt;
}
module.exports = {createProbe, validateReceipt};
