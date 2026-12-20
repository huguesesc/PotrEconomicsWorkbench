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
// A command completion isn't evidence of execution. This helper only accepts
// a receipt produced by the selected code inside the native Python kernel.
async function nativePythonStage(root,probe,stage,before) {
  const {validateReceipt}=require("./native-python-probe");
  const relative="scripts/native-python-"+probe.run+"-"+stage+".py";
  const marker=probe.marker(stage);
  await assert.rejects(fs.access(marker),{code:"ENOENT"},"Must start without a receipt");
  await fs.writeFile(path.join(root,relative),probe.script(stage),{flag:"wx"});
  await openFile(root,relative);
  const editor=vscode.window.activeTextEditor,doc=editor.document;
  assert.equal(doc.languageId,"python");
  editor.selection=new vscode.Selection(new vscode.Position(0,0),doc.lineAt(doc.lineCount-1).range.end);
  await vscode.commands.executeCommand("potr.runSelection");
  let receipt;
  await until(async()=>{
    let content;try{content=await fs.readFile(marker,"utf8");}catch(error){if(error.code==="ENOENT")return false;throw error;}
    receipt=validateReceipt(JSON.parse(content),probe.run,stage,before);
    return true;
  },"Native Python "+stage+" kernel receipt (not task output)",75000);
  await fs.writeFile(path.join(output,"native-python-"+stage+".json"),JSON.stringify(receipt,null,2)+"\n");
  return receipt;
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

let guiSequence=0;
function gui(panel,op,selector,text){
  return new Promise((resolve,reject)=>{
    const id=++guiSequence;
    let subscription;
    const timer=setTimeout(()=>{subscription?.dispose();reject(Error("Webview DOM driver timed out: "+selector));},8000);
    subscription=panel.webview.onDidReceiveMessage(m=>{
      if(m?.type!=="potrGuiTestResult"||m.result?.id!==id)return;
      clearTimeout(timer);subscription.dispose();resolve(m.result);
    });
    Promise.resolve(panel.webview.postMessage({type:"potrGuiTest",id,op,selector,text})).catch(error=>{clearTimeout(timer);subscription.dispose();reject(error);});
  });
}
async function inspect(panel,selector,accept,label){
  let last;
  await until(async()=>{try{last=await gui(panel,"inspect",selector);return last.ok&&accept(last);}catch{return false;}},label,35000);
  return last;
}
async function click(panel,selector,text){
  const result=await gui(panel,"click",selector,text);
  assert.ok(result.ok,result.error);
}
async function focusFullWindow(){
  execFileSync("xdotool",["key","alt+F10"]);
  const commands=await vscode.commands.getCommands(true);
  for(const cmd of ["workbench.action.closePanel","workbench.action.closeAuxiliaryBar","workbench.action.closeSidebar"]){
    if(commands.includes(cmd))await vscode.commands.executeCommand(cmd);
  }
  execFileSync("xdotool",["mousemove","20","20"]);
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

    // Real R-generated saved figure for the dashboard's local raster viewer.
    execFileSync("Rscript",["-e",'d <- read.csv("data/example.csv"); png("outputs/example-fit.png",width=1000,height=620,res=120); plot(d$x,d$y,pch=19,col="#176BA0",main="Synthetic regression",xlab="x",ylab="y"); abline(lm(y~x,d),col="#D55E00",lwd=2); dev.off()'],{cwd:root,timeout:30000});
    await fs.writeFile(path.join(root,"literature","references.bib"),"@article{synthetic-example,title={Synthetic example},author={Example, Alice},year={2026}}\n");
    await fs.writeFile(path.join(root,"renv.lock"),"{}\n");
    // Run a real Python process through the new independent runner.
    const tracked=await require("../src/runner").startRun(root,{script:"scripts/analysis.py",inputs:["data/example.csv"],experiment:"notes/experiments/baseline-regression.md"});
    const finished=await tracked.done;assert.equal(finished.status,"succeeded");
    await record("tracked-python","Recorded actual Python computation, input hashes, stdout and successful exit");
    const taskCore=require("../src/tasks");
    const task=await taskCore.createTask(root,{title:"Review synthetic baseline",goal:"Check the sample and specification.",criteria:"Return a reproducible check and limitations.",assignee:"claude",references:["scripts/analysis.py"],experiment:"notes/experiments/baseline-regression.md",runId:tracked.id});
    const ready=await taskCore.changeTask(root,task.id,{kind:"transition",revision:0,to:"ready",reason:"Synthetic inputs available."});
    assert.equal(ready.revision,1);
    const dependent=await taskCore.createTask(root,{title:"Compare robustness specifications",goal:"Compare results after baseline review.",criteria:"Document changes.",assignee:"codex",dependencies:[task.id]});
    assert.equal(dependent.status,"proposed");
    const dashboard = await vscode.commands.executeCommand("potr.openDashboard");
    assert.ok(dashboard, "Dashboard panel returned");
    assert.equal(dashboard.viewType,"potr.dashboard");
    await focusFullWindow();
    dashboard.reveal(vscode.ViewColumn.One);
    await inspect(dashboard,".metric",r=>r.count===4,"Dashboard metrics rendered");
    await capture("05-research-dashboard");
    await record("dashboard-overview","Four real project metrics rendered in the actual workbench DOM");
    await click(dashboard,'#tabs [data-tab="graph"]');
    await inspect(dashboard,".knowledge-svg .node",r=>r.count>=5,"Knowledge graph nodes");
    await click(dashboard,".knowledge-svg .node");
    await inspect(dashboard,".graph-details",r=>r.text.includes("Backlinks")&&r.text.includes("Open in editor"),"Selected note and backlinks");
    await capture("06-knowledge-graph");
    await record("knowledge-graph","Actual linked Markdown nodes and selected-note backlinks rendered");
    await click(dashboard,'#tabs [data-tab="files"]');
    await inspect(dashboard,'[data-file="data/example.csv"]',r=>r.count===1,"Indexed example dataset");
    await click(dashboard,'[data-file="data/example.csv"] button',"Preview");
    await inspect(dashboard,".table-scroll table",r=>r.count===1&&r.text.includes("x")&&r.text.includes("y"),"Actual CSV preview");
    await capture("07-files-and-data");
    await record("data-preview","Actual synthetic CSV opened through the webview request and bounded reader");
    await click(dashboard,'#tabs [data-tab="figures"]');
    await inspect(dashboard,'[data-file="outputs/example-fit.png"]',r=>r.count===1,"Indexed R figure");
    await click(dashboard,'[data-file="outputs/example-fit.png"] button',"View");
    await inspect(dashboard,"img.figure",r=>r.count===1&&r.loaded,"Actual PNG loaded");
    await capture("08-figure-viewer");
    await record("figure-viewer","Actual R-generated PNG passed signature check and loaded into raster viewer");
    await click(dashboard,'#tabs [data-tab="agents"]');
    await inspect(dashboard,"main",r=>r.text.includes("R + Python smoke")&&r.text.includes("Claude Code"),"Real terminals and agent actions");
    await capture("09-terminal-and-agents");
    await record("terminal-dashboard","Terminal dashboard lists real integrated scientific shell and provider actions");
    await click(dashboard,'#tabs [data-tab="lab"]');
    await inspect(dashboard,"main",r=>r.text.includes("Research laboratory")&&r.text.includes("baseline-regression")&&r.text.includes("succeeded"),"Experiment and run ledger rendered");
    await click(dashboard,".run-row button","Inspect");
    await inspect(dashboard,".hash-row",r=>r.count===3,"Run's three selected input hashes");
    await capture("10-research-lab");
    await record("research-lab","Real experiment, tracked run and input hashes rendered in lab");
    await click(dashboard,"button","Verify declared inputs");
    await inspect(dashboard,".run-verification",r=>r.text.includes("3 unchanged")&&r.text.includes("0 changed"),"Initial input verification");
    await fs.appendFile(path.join(root,"data/example.csv"),"\n6,13\n");
    await click(dashboard,"button","Verify declared inputs");
    await inspect(dashboard,".run-verification",r=>r.text.includes("2 unchanged")&&r.text.includes("1 changed"),"Detected data drift");
    await capture("13-input-verification");
    await record("input-verification","Actual SHA-256 verification detected changed synthetic dataset via the dashboard");
    await click(dashboard,'#tabs [data-tab="tasks"]');
    await inspect(dashboard,".task-card",r=>r.count===2,"Two actual tasks rendered");
    await click(dashboard,'[data-task="'+task.id+'"] button',"Inspect");
    await inspect(dashboard,".task-history",r=>r.text.includes("Revision 1")&&r.text.includes("Synthetic inputs available."),"Actual task revision history");
    await inspect(dashboard,'[data-task="'+dependent.id+'"]',r=>r.text.includes("prerequisite"),"Dependency gate rendered");
    await capture("14-task-board");
    await record("task-board","Actual task records, prerequisite notice and immutable revision history rendered");
    await click(dashboard,'#tabs [data-tab="library"]');
    await inspect(dashboard,"main",r=>r.text.includes("Project bibliography")&&r.text.includes("Zotero desktop"),"Library workspace");
    assert.ok((await gui(dashboard,"select",'select[aria-label="Bibliography"]',"literature/references.bib")).ok,"Select original bibliography");
    await click(dashboard,"button","Read bibliography");
    await inspect(dashboard,".bibliography-list",r=>r.text.includes("Synthetic example")&&r.text.includes("synthetic-example"),"Actual BibTeX metadata rendered");
    await capture("11-library");
    await record("library-dashboard","Actual local BibTeX metadata rendered; Zotero controls visible, no real Zotero request made");
    await click(dashboard,'#tabs [data-tab="environment"]');
    await inspect(dashboard,"main",r=>r.text.includes("renv.lock")&&r.text.includes("report.qmd"),"Environment and publishing workspace");
    await capture("12-environment");
    await record("environment-dashboard","Actual dependency file and generated Quarto manuscript indexed");
    dashboard.dispose();
    // Exercise native R execution from Potr, not merely a shell command.
    const nativePath=path.join(root,"scripts","native-smoke.R");
    const marker=path.join(root,".potr-native-r-ok");
    await fs.writeFile(nativePath,'# Potr four-pane synthetic regression\npotr_native_smoke <- 2 + 3\nsample_data <- data.frame(x = 1:8, y = c(3.2, 4.8, 7.1, 8.9, 11.4, 12.8, 15.1, 16.9))\nbaseline_model <- lm(y ~ x, data = sample_data)\ncoefficients <- coef(baseline_model)\nsummary(baseline_model)\nplot(sample_data$x, sample_data$y, pch = 19, col = "steelblue", xlab = "x", ylab = "y", main = "Synthetic baseline")\nabline(baseline_model, col = "tomato", lwd = 2)\nwriteLines(as.character(potr_native_smoke), '+JSON.stringify(marker)+')\n');
    await openFile(root,"scripts/native-smoke.R");
    const editor=vscode.window.activeTextEditor,doc=editor.document;
    editor.selection=new vscode.Selection(new vscode.Position(0,0),doc.lineAt(doc.lineCount-1).range.end);
    await vscode.commands.executeCommand("potr.runSelection");
    await until(async()=>{try{return (await fs.readFile(marker,"utf8")).trim()==="5";}catch{return false;}}, "Native R result",75000);
    await record("native-r","Potr invoked the real Positron R runtime and confirmed the expected result");
    // Real docked four-pane workspace. No additional code editor or variable table is mocked.
    await fs.appendFile(path.join(root,"notes/Identification.md"),"\n[Analysis](../scripts/analysis.R) · [[data/example.csv]] · ![[outputs/example-fit.png]]\n");
    const applied=await vscode.commands.executeCommand("potr.openFourPane");
    assert.equal(applied?.mode,"four-pane","Native four-pane command applied");
    let resources;
    await until(async()=>{resources=await vscode.commands.executeCommand("potr._testResourcesView");return !!resources&&resources.visible;},"Docked resource view visible");
    await inspect(resources,"#tabs button",r=>r.count===8,"Eight compact resource tabs");
    await click(resources,'#tabs [data-tab="files"]');
    await inspect(resources,'[data-folder="scripts"]',r=>r.count===1,"Indexed script folder");
    await capture("15-four-pane-files");
    await click(resources,'[data-folder="scripts"] .file-name');
    await inspect(resources,'[data-file="scripts/analysis.R"]',r=>r.count===1,"Native script file in folder");
    await click(resources,'[data-file="scripts/analysis.R"] .file-name');
    await until(()=>vscode.window.activeTextEditor?.document.fileName.endsWith("analysis.R"),"File opened in actual native editor");
    await record("four-pane-files","Native layout applied and docked explorer opened real script without a full dashboard");
    await click(resources,'#tabs [data-tab="graph"]');
    await inspect(resources,".graph-svg .node",r=>r.count>=5,"Docked graph nodes");
    await click(resources,".graph-svg .node");
    await inspect(resources,".note-details",r=>r.text.includes("Backlinks")&&r.text.includes("Open note"),"Docked backlinks");
    await capture("16-four-pane-graph");
    await record("four-pane-graph","Compact graph and selected note connections rendered alongside native editor");
    await click(resources,'#tabs [data-tab="data"]');
    await inspect(resources,'[data-file="data/example.csv"]',r=>r.count===1,"Docked dataset");
    await click(resources,'[data-file="data/example.csv"] button',"Preview");
    await inspect(resources,".table-scroll table",r=>r.count===1&&r.text.includes("13"),"Current actual CSV preview");
    await capture("17-four-pane-data");
    await record("four-pane-data","Docked data preview read the actual changed synthetic CSV");
    await click(resources,'#tabs [data-tab="figures"]');
    await inspect(resources,'[data-file="outputs/example-fit.png"]',r=>r.count===1,"Docked saved figure");
    await click(resources,'[data-file="outputs/example-fit.png"] button',"View");
    await inspect(resources,"img.figure",r=>r.count===1&&r.loaded,"Actual docked R PNG");
    await capture("18-four-pane-saved-figure");
    await record("four-pane-figure","R-produced raster figure rendered in docked view");
    const probe=require("./native-python-probe").createProbe(root);
    const pyBefore=await nativePythonStage(root,probe,"before");
    await record("native-python-before","Python "+pyBefore.python+" interactive kernel receipt; not shell, tracked runner, or task output");
    const plotted=await vscode.commands.executeCommand("potr.showNativePlots");
    assert.equal(plotted?.mode,"plots");
    await capture("19-four-pane-live-plots");
    await record("four-pane-live-plots","Native Plots view swapped into Session container");
    const back=await vscode.commands.executeCommand("potr.focusResources");
    assert.equal(back?.mode,"resources");
    await until(async()=>{resources=await vscode.commands.executeCommand("potr._testResourcesView");return !!resources&&resources.visible;},"Restored resource view");
    await inspect(resources,'#tabs [data-tab="figures"][aria-current="page"]',r=>r.count===1,"Previously active Figures tab restored");
    const pyAfter=await nativePythonStage(root,probe,"after",pyBefore);
    await record("native-python-session-continuity","Same Python PID, live object and per-run token after Plots to Resources; value list changed from [5] to [5,6]");
    assert.equal(pyAfter.pid,pyBefore.pid);
    await click(resources,'#tabs [data-tab="tools"]');
    await inspect(resources,".metrics",r=>r.text.includes("Tracked runs")&&r.text.includes("Tasks"),"Actual research tool counts");
    await capture("20-four-pane-tools");
    await record("four-pane-return","Returned to the docked Figures tab; native Python continuity separately verified by two kernel receipts");
    await vscode.commands.executeCommand("potr.openConsole");
    await click(resources,'#tabs [data-tab="graph"]');
    await capture("21-four-pane-final");
    await openFile(root,"scripts/analysis.R");
    await click(resources,'#tabs [data-tab="links"]');
    await inspect(resources,".asset-header",r=>r.text.includes("analysis.R"),"Active editor asset");
    await inspect(resources,'[data-link="notes/Identification.md"]',r=>r.count===1,"Saved note links to active script");
    await capture("22-linked-research-assets");
    await record("linked-assets","Active native script connected to explicit saved Markdown reference");
    await click(resources,'#tabs [data-tab="sessions"]');
    await inspect(resources,".session-row",r=>r.count>=1,"Actual integrated terminal list");
    await click(resources,".session-row button","Focus");
    await capture("23-execution-sessions");
    await record("execution-sessions","Actual terminal list rendered and focused through session registry");
    // Inspect actual local dataset with DuckDB inside the docked pane.
    await click(resources,'#tabs [data-tab="data"]');
    await click(resources,'[data-file="data/example.csv"] button',"Profile");
    await inspect(resources,".dataset-profile",r=>r.text.includes("DuckDB")&&r.text.includes("Rows read")&&r.text.includes("BIGINT"),"Real DuckDB profile");
    await capture("24-duckdb-profile");
    await record("duckdb-profile","Real local typed data profile rendered in the docked pane");
    // Produce a genuine fitted coefficient file using the new R exporter.
    const exporter=path.join(__dirname,"../src/science/potr_estimates.R");
    execFileSync("Rscript",["-e",'source('+JSON.stringify(exporter)+'); d <- read.csv("data/example.csv"); potr_export_lm(lm(y~x,d),"outputs/fit-export","synthetic OLS","synthetic rows","conditional association","y ~ x")'],{cwd:root,timeout:30000});
    await click(resources,"#refresh");
    await click(resources,'#tabs [data-tab="figures"]');
    await click(resources,"button","Compare models");
    await inspect(resources,'select[aria-label="Estimate CSV"]',r=>r.text.includes("outputs/fit-export/estimates.csv"),"R export indexed");
    assert.ok((await gui(resources,"select",'select[aria-label="Estimate CSV"]',"outputs/fit-export/estimates.csv")).ok);
    await click(resources,"button","Add file");
    await click(resources,"button","Compare");
    await inspect(resources,".coef-point",r=>r.count===1,"Real fitted coefficient plotted");
    await inspect(resources,".coefficient-results",r=>r.text.includes("synthetic OLS")&&r.text.includes("R lm: model-based t inference"),"Actual model metadata");
    await capture("25-coefficient-comparison");
    await record("coefficient-comparison","Real R fitted coefficient and supplied uncertainty rendered in native four-pane workspace");
    await click(resources,'#tabs [data-tab="tools"]');
    await click(resources,"button","Scientific toolkit");
    await inspect(resources,".skill-row",r=>r.count===9,"Nine bundled skills");
    await inspect(resources,".catalog-row",r=>r.count===24,"24 reviewed upstream references");
    await click(resources,".skill-row button","Read");
    await inspect(resources,".skill-text",r=>r.text.includes("## Procedure"),"Reviewed skill content rendered");
    await capture("26-research-toolkit");
    await record("scientific-toolkit","Original skill and GitHub source catalog rendered; no third-party skill or agent executed");
    // Real output observations and verification in the docked workspace.
    await fs.writeFile(path.join(root,"scripts","output-smoke.py"),"from pathlib import Path\nPath('outputs/verified.txt').write_text('synthetic result',encoding='utf-8')\n");
    const outputRun=await require("../src/runner").startRun(root,{script:"scripts/output-smoke.py",outputs:["outputs/verified.txt","outputs/absent.txt"]});
    const outputFinish=await outputRun.done;
    assert.equal(outputFinish.outputs[0].change,"produced");assert.equal(outputFinish.outputs[1].change,"missing");
    await click(resources,"button","Back to workspace");
    await click(resources,"button","Tracked runs");
    await inspect(resources,'[data-run="'+outputRun.id+'"]',r=>r.count===1,"Tracked output run");
    await click(resources,'[data-run="'+outputRun.id+'"] button',"Inspect");
    await inspect(resources,'[data-output="outputs/verified.txt"]',r=>r.text.includes("produced"),"Actual output capture");
    await click(resources,"button","Verify inputs & outputs");
    await inspect(resources,".dock-run-audit",r=>r.text.includes("match · outputs/verified.txt")&&r.text.includes("not-recorded · outputs/absent.txt"),"Actual output verification");
    await capture("27-output-provenance");
    await record("output-provenance","Actual produced and missing output observations and current verification displayed in docked workspace");
    // Real local ledger records from a synthetic ACP stdio subprocess; no authenticated provider.
    const acp=require("../src/acp"),agentLedger=require("../src/agent-ledger");
    // In the Electron extension host process.execPath is Electron, so use the Node executable on PATH.
    const fixture=path.join(__dirname,"fixtures","acp-peer.js");
    const agentOptions={authorized:true,transportFactory:(cwd,signal)=>acp.startTransport("node",[fixture],{cwd,signal,requestMs:5000})};
    const managed=await agentLedger.createSession(root,"opencode",agentOptions);
    const turn=await agentLedger.sendTurn(root,managed.id,{message:"Review the synthetic example."},agentOptions);
    assert.equal(turn.status,"completed");
    await click(resources,'#tabs [data-tab="sessions"]');
    await click(resources,"button","Managed sessions");
    await inspect(resources,'[data-agent="'+managed.id+'"]',r=>r.text.includes("1 turns"),"Saved managed session");
    await click(resources,'[data-agent="'+managed.id+'"] button',"Inspect");
    await inspect(resources,'[data-turn="'+turn.start.id+'"]',r=>r.text.includes("completed"),"Saved turn history");
    await click(resources,'[data-turn="'+turn.start.id+'"] button',"Read response");
    await inspect(resources,".managed-response",r=>r.text.includes("Synthetic agent review response.")&&r.text.includes("1 permission requests denied"),"Synthetic subprocess response rendered");
    await capture("28-managed-agent-session");
    await record("managed-agent-session","Actual ACP fixture subprocess record, session history and response displayed; no external provider contacted");
    const missionCore=require("../src/missions"),missionTasks=require("../src/tasks");
    const mt=await missionTasks.createTask(root,{title:"Independent synthetic review",goal:"Review synthetic results",criteria:"Record limitations",assignee:"opencode"});
    await missionTasks.changeTask(root,mt.id,{kind:"transition",revision:0,to:"ready",reason:"Synthetic inputs available"});
    const mission=await missionCore.createMission(root,{title:"Synthetic review mission",objective:"Review the synthetic model",steps:[{taskId:mt.id,sessionId:managed.id}]});
    const prepared=await missionCore.prepareStep(root,mission.id);
    await missionCore.dispatchStep(root,mission.id,{step:prepared.step,promptSha256:prepared.promptSha256},agentOptions);
    await click(resources,"button","Back to terminals");
    await click(resources,"button","Research missions");
    await inspect(resources,'[data-mission="'+mission.id+'"]',r=>r.text.includes("awaiting-review"),"Persistent mission review gate");
    await click(resources,'[data-mission="'+mission.id+'"] button',"Inspect");
    await inspect(resources,".mission-step",r=>r.text.includes("Independent synthetic review")&&r.text.includes("completed"),"Mission task and agent outcome");
    await click(resources,".mission-step button","Response");
    await inspect(resources,".mission-response",r=>r.text.includes("Synthetic agent review response."),"Actual fixture-backed mission response");
    await capture("29-research-mission");
    await record("research-mission","Actual mission and synthetic ACP response displayed with explicit review gate");
    // Real Git worktrees on a synthetic fixture; no remote or agent launch.
    const git=(cwd,...args)=>execFileSync("git",args,{cwd,encoding:"utf8",timeout:20000});
    git(root,"init");git(root,"config","user.name","Potr GUI Test");git(root,"config","user.email","potr-test@example.invalid");
    git(root,"add","--","research.json",".gitignore","scripts/analysis.R");git(root,"commit","-m","Synthetic worker base");
    const W=require("../src/workers"),worker=await W.createWorker(root,{label:"Independent model worker",taskId:mt.id},{authorized:true});
    await fs.appendFile(path.join(worker.folder,"scripts","analysis.R"),"\n# Worker-only diagnostic\n");
    assert.ok(!(await fs.readFile(path.join(root,"scripts","analysis.R"),"utf8")).includes("Worker-only diagnostic"));
    await click(resources,"button","Back to terminals");
    await click(resources,"button","Worker worktrees");
    await inspect(resources,'[data-worker="'+worker.id+'"]',r=>r.text.includes("modified"),"Real modified worker");
    await click(resources,'[data-worker="'+worker.id+'"] button',"Inspect");
    await inspect(resources,".worker-detail",r=>r.text.includes("scripts/analysis.R"),"Worker file changes");
    await click(resources,"button","Inspect tracked diff");
    await inspect(resources,".worker-patch",r=>r.text.includes("Worker-only diagnostic"),"Real worker patch");
    await capture("30-worker-worktrees");
    await record("worker-worktrees","Real independent Git checkout and worker-only patch displayed without modifying original script");
    await fs.writeFile(path.join(output,"COMPLETE.txt"),"Desktop smoke checks passed. No provider credentials or personal data used.\n");
  } catch(error) {
    try { await capture("99-failure"); } catch (_) {}
    await fs.writeFile(path.join(output,"failure.txt"),String(error.stack||error)+"\n");
    throw error;
  }
}
module.exports={run};
