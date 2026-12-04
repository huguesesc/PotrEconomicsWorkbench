"use strict";
// This runs INSIDE a real Positron Extension Development Host, not a DOM mock.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const vscode = require("vscode");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const output = process.env.POTR_SCREENSHOT_DIR;
const checks = [];
async function until(fn, label, timeout=30000) {
  const end=Date.now()+timeout;
  do { if (await fn()) return; await sleep(250); } while (Date.now()<end);
  throw new Error("Timed out: "+label);
}
async function capture(name) {
  await sleep(1300);
  execFileSync("import", ["-window","root",path.join(output,name+".png")],{timeout:15000});
  const st=await fs.stat(path.join(output,name+".png"));
  assert.ok(st.size>10000, "Screenshot should contain the real desktop");
  console.log("CAPTURE "+name+" "+st.size+" bytes");
}
async function record(name,detail) {
  checks.push({name,detail,status:"pass"});
  console.log("PASS "+name+" "+detail);
  await fs.writeFile(path.join(output,"results.json"),JSON.stringify({host:vscode.env.appName,version:vscode.version,checks},null,2)+"\n");
}
async function openFile(root,relative) {
  const uri=vscode.Uri.file(path.join(root,relative));
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  await until(()=>vscode.window.activeTextEditor?.document.uri.fsPath===uri.fsPath,relative);
}
async function focusPotr() {
  const commands=await vscode.commands.getCommands(true);
  if (commands.includes("workbench.view.extension.potr")) await vscode.commands.executeCommand("workbench.view.extension.potr");
  else await vscode.commands.executeCommand("potr.actions.focus");
}
async function typeText(text) {
  execFileSync("xdotool",["type","--clearmodifiers","--delay","45",text]);
  execFileSync("xdotool",["key","Return"]);
}
async function run() {
  assert.ok(output, "POTR_SCREENSHOT_DIR is required");
  await fs.mkdir(output,{recursive:true});
  try {
    assert.match(vscode.env.appName,/positron/i);
    assert.ok(vscode.workspace.isTrusted,"synthetic test workspace must be trusted");
    const extension=vscode.extensions.getExtension("potr-local.potr-economics-workbench");
    assert.ok(extension,"Potr extension loaded by host");
    await extension.activate();
    const root=vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(root,"fixture folder opened");
    await fs.access(path.join(root,"research.json"));
    await record("real-host-activation",vscode.env.appName+" "+vscode.version);
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    await focusPotr();
    await vscode.commands.executeCommand("potr.openHome");
    await until(()=>vscode.window.activeTextEditor?.document.fileName.endsWith("Start here.md"),"research home");
    await capture("01-research-home");
    await record("research-home","Potr Open Research Home opens the generated note");

    // Exercise the real Potr command and its text input through the desktop.
    const action=vscode.commands.executeCommand("potr.newExperiment");
    await sleep(1800);
    await typeText("baseline-regression");
    await Promise.race([action,sleep(20000).then(()=>{throw Error("Experiment input did not complete")})]);
    const note=path.join(root,"notes","experiments","baseline-regression.md");
    await until(async()=>{try{await fs.access(note);return true;}catch{return false;}}, "experiment file");
    assert.match(await fs.readFile(note,"utf8"),/Identification assumptions and threats/);
    await until(()=>vscode.window.activeTextEditor?.document.uri.fsPath===note,"experiment note active");
    await focusPotr();
    await capture("02-experiment-note");
    await record("create-experiment","Actual command, typed input, generated file and opened note");

    // Display genuine R and Python computation in an integrated terminal.
    // These are subprocesses, not native Positron runtime API integration.
    await openFile(root,"scripts/analysis.R");
    const terminal=vscode.window.createTerminal({name:"Potr · R + Python smoke",cwd:vscode.Uri.file(root)});
    terminal.show(true);
    terminal.sendText("Rscript scripts/analysis.R && python3 scripts/analysis.py && touch .potr-gui-smoke-ok",true);
    await until(async()=>{try{await fs.access(path.join(root,".potr-gui-smoke-ok"));return true;}catch{return false;}}, "R/Python terminal success",60000);
    await capture("03-r-python-execution");
    await record("scientific-terminal","Actual R and Python scripts completed; both assert slope = 2");

    // Open the real provider menu. Cancel instead of starting authenticated CLIs.
    const launch=vscode.commands.executeCommand("potr.launchAgent");
    await sleep(1800);
    await capture("04-agent-picker");
    execFileSync("xdotool",["key","Escape"]);
    await Promise.race([launch,sleep(10000).then(()=>{throw Error("Agent picker did not close")})]);
    await record("agent-picker","Provider selection opened and cancelled without launching an agent");

    const dashboard = await vscode.commands.executeCommand("potr.openDashboard");
    assert.ok(dashboard, "Dashboard panel returned");
    assert.equal(dashboard.viewType,"potr.dashboard");
    await sleep(3500);
    await capture("05-research-dashboard");
    await record("dashboard-panel","Actual Potr webview created and displayed; visual state must be checked in PNG");
    await fs.writeFile(path.join(output,"COMPLETE.txt"),"Desktop smoke checks passed. No provider credentials or personal data used.\n");
  } catch(error) {
    try { await capture("99-failure"); } catch (_) {}
    await fs.writeFile(path.join(output,"failure.txt"),String(error.stack||error)+"\n");
    throw error;
  }
}
module.exports={run};
