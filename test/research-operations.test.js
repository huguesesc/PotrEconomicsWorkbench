"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const {initializeProject,createExperiment}=require("../src/project");
const {uniqueId}=require("../src/research");
const {startRun,getRun,cancelRun,inspectLock}=require("../src/runner");
const {acquireLock,releaseLock}=require("../src/run-lock");
const {createTask,changeTask,getTask,listTasks,taskBrief}=require("../src/tasks");
const {verifyRun}=require("../src/audit");
const exec=promisify(execFile),cliPath=path.join(__dirname,"../src/cli.js");
async function project(t){const temp=await fs.mkdtemp(path.join(os.tmpdir(),"potr-ops-"));t.after(()=>fs.rm(temp,{recursive:true,force:true}));return initializeProject(temp,"demo");}
function cli(root,command,...args){return exec(process.execPath,[cliPath,command,"--root",root,...args],{timeout:30000,maxBuffer:2*1024*1024,windowsHide:true});}
const proposal={title:"Review baseline",goal:"Check identification.",criteria:"Return evidence and limitations.",assignee:"claude"};
async function advance(root,id,to,revision,evidence=[]){return changeTask(root,id,{kind:"transition",revision,to,reason:"Recorded operator decision: "+to,evidence});}
test("task ledger records explicit decisions, assignee, evidence and links without source copies",async t=>{
  const root=await project(t),experiment=await createExperiment(root,"baseline");
  const task=await createTask(root,{...proposal,experiment:"notes/experiments/baseline.md",references:["scripts/analysis.py"]});
  const initial=await fs.readFile(path.join(root,".potr","tasks",task.id,"task.json"));
  assert.equal(task.status,"proposed");assert.equal(task.revision,0);assert.equal(task.assignee,"claude");
  await assert.rejects(advance(root,task.id,"done",0),/Illegal/);
  const ready=await advance(root,task.id,"ready",0);
  assert.equal(ready.revision,1);await assert.rejects(advance(root,task.id,"cancelled",0),/changed/);
  const reassigned=await changeTask(root,task.id,{kind:"assign",revision:1,to:"codex",reason:"Separate implementation from review"});
  assert.equal(reassigned.assignee,"codex");assert.equal(reassigned.status,"ready");
  await advance(root,task.id,"in-progress",2);
  await advance(root,task.id,"review",3,["scripts/analysis.py"]);
  const done=await advance(root,task.id,"done",4,["notes/experiments/baseline.md"]);
  assert.equal(done.revision,5);assert.equal(done.history.length,5);assert.deepEqual(done.history[3].evidence,["scripts/analysis.py"]);
  await assert.rejects(changeTask(root,task.id,{kind:"assign",revision:5,to:"human",reason:"Closed"}),/Closed/);
  assert.deepEqual(await fs.readFile(path.join(root,".potr","tasks",task.id,"task.json")),initial);
  const brief=await taskBrief(root,task.id);assert.match(brief,/Check identification/);assert.match(brief,/scripts\/analysis.py/);assert.match(brief,/No source file contents/);
  const source=await fs.readFile(path.join(root,"scripts/analysis.py"),"utf8");assert.ok(!brief.includes(source));
  assert.equal((await getTask(root,task.id)).status,"done");assert.ok(experiment);
});
test("task prerequisite is not inferred complete, and completed review unlocks dependent task",async t=>{
  const root=await project(t),a=await createTask(root,proposal),b=await createTask(root,{...proposal,title:"Robustness checks",dependencies:[a.id]});
  await assert.rejects(advance(root,b.id,"ready",0),/dependencies/);
  assert.equal((await listTasks(root)).items.find(x=>x.id===b.id).blockedBy[0].status,"proposed");
  for(const [revision,to] of ["ready","in-progress","review","done"].entries())await advance(root,a.id,to,revision);
  assert.equal((await listTasks(root)).items.find(x=>x.id===b.id).blockedBy.length,0);
  assert.equal((await advance(root,b.id,"ready",0)).status,"ready");
});
test("invalid or nonexistent task references are refused",async t=>{
  const root=await project(t);
  await assert.rejects(createTask(root,{...proposal,assignee:"arbitrary-provider"}),/assignee/);
  await assert.rejects(createTask(root,{...proposal,dependencies:[uniqueId("task")]}));
  await assert.rejects(createTask(root,{...proposal,references:["../outside.txt"]}));
  await assert.rejects(createTask(root,{...proposal,references:["data/missing.csv"]}));
  await assert.rejects(createTask(root,{...proposal,experiment:"scripts/analysis.py"}));
  await assert.rejects(createTask(root,{...proposal,runId:uniqueId("run")}));
  assert.equal((await listTasks(root)).items.length,0);
});
test("concurrent task revision writers cannot both record a decision",async t=>{
  const root=await project(t),task=await createTask(root,proposal);
  const settled=await Promise.allSettled([advance(root,task.id,"ready",0),advance(root,task.id,"cancelled",0)]);
  assert.equal(settled.filter(x=>x.status==="fulfilled").length,1);
  const final=await getTask(root,task.id);assert.equal(final.revision,1);assert.equal(final.history.length,1);assert.ok(["ready","cancelled"].includes(final.status));
});
test("missing and malformed task event history fails closed",async t=>{
  const root=await project(t),task=await createTask(root,proposal);
  await advance(root,task.id,"ready",0);await advance(root,task.id,"in-progress",1);
  await fs.unlink(path.join(root,".potr","tasks",task.id,"event-000001.json"));
  await assert.rejects(getTask(root,task.id),/Missing task history/);
  const list=await listTasks(root);assert.equal(list.items.length,0);assert.match(list.warnings[0],/Unreadable task/);
});
test("exclusive project lock refuses second owner and wrong-token release",async t=>{
  const root=await project(t),id=uniqueId("run"),owner=await acquireLock(root,id);
  try{
    const lock=await inspectLock(root);assert.equal(lock.runId,id);assert.equal(lock.pid,process.pid);assert.ok(!Object.hasOwn(lock,"token"));
    await assert.rejects(acquireLock(root,uniqueId("run")),/lock already exists/);
    await assert.rejects(releaseLock(root,{...owner,token:"0".repeat(32)}),/ownership changed/);
    assert.equal((await inspectLock(root)).runId,id);
  }finally{await releaseLock(root,owner);}
  assert.equal(await inspectLock(root),null);
});
test("malformed lock is not reclaimed automatically",async t=>{
  const root=await project(t),owner=await acquireLock(root,uniqueId("run")),file=path.join(root,".potr","run.lock");
  await fs.writeFile(file,"malformed lock");
  await assert.rejects(inspectLock(root));
  await assert.rejects(acquireLock(root,uniqueId("run")),/already exists/);
  await assert.rejects(releaseLock(root,owner));
  assert.equal(await fs.readFile(file,"utf8"),"malformed lock");
});
test("preparation failure releases its own lock",async t=>{
  const root=await project(t);
  await assert.rejects(startRun(root,{script:"scripts/analysis.py",inputs:["data/nonexistent.csv"]}));
  assert.equal(await inspectLock(root),null);
  const run=await startRun(root,{script:"scripts/analysis.py"}),finish=await run.done;
  assert.equal(finish.status,"succeeded");assert.equal(finish.lockReleased,true);
});
test("separate CLI process cannot start a second tracked run in the same project",async t=>{
  const root=await project(t);await fs.writeFile(path.join(root,"scripts","hold.py"),"import time\ntime.sleep(30)\n");
  const run=await startRun(root,{script:"scripts/hold.py"});
  try{
    const external=JSON.parse((await cli(root,"runs")).stdout);
    assert.equal(external.items.find(r=>r.id===run.id).status,"lock-held");
    await assert.rejects(cli(root,"run","--script","scripts/analysis.py","--yes"),e=>e.code===1&&/lock already exists/.test(e.stderr));
    assert.equal((await inspectLock(root)).runId,run.id);
    await cancelRun(root,run.id);const finish=await run.done;
    assert.equal(finish.status,"cancelled");assert.equal(finish.lockReleased,true);
    assert.equal(await inspectLock(root),null);
    const next=JSON.parse((await cli(root,"run","--script","scripts/analysis.py","--yes")).stdout);
    assert.equal(next.finish.status,"succeeded");assert.equal(next.finish.lockReleased,true);
  }finally{try{await cancelRun(root,run.id);}catch{}await run.done;}
});
test("verification distinguishes unchanged, changed, missing and unreadable input paths",async t=>{
  const root=await project(t);
  await fs.writeFile(path.join(root,"data","gone.csv"),"x\n1\n");await fs.writeFile(path.join(root,"data","replaced.csv"),"x\n2\n");
  const run=await startRun(root,{script:"scripts/analysis.py",inputs:["data/example.csv","data/gone.csv","data/replaced.csv"]});assert.equal((await run.done).status,"succeeded");
  const original=await fs.readFile(path.join(root,".potr","runs",run.id,"start.json"));
  const before=await verifyRun(root,run.id);assert.equal(before.allMatch,true);assert.equal(before.counts.unchanged,4);
  await fs.appendFile(path.join(root,"data/example.csv"),"\n6,13\n");
  await fs.unlink(path.join(root,"data/gone.csv"));
  await fs.unlink(path.join(root,"data/replaced.csv"));await fs.mkdir(path.join(root,"data/replaced.csv"));
  const after=await verifyRun(root,run.id);assert.equal(after.allMatch,false);assert.deepEqual(after.counts,{unchanged:1,changed:1,missing:1,unreadable:1});
  assert.equal(after.inputs.find(i=>i.id==="data/example.csv").status,"changed");
  assert.deepEqual(await fs.readFile(path.join(root,".potr","runs",run.id,"start.json")),original);
});
test("CLI exposes shared project/task records and requires explicit execution consent",async t=>{
  const root=await project(t);
  const status=JSON.parse((await cli(root,"status")).stdout);assert.equal(status.project,"demo");assert.ok(status.files>0);assert.equal(status.lock,null);
  await assert.rejects(cli(root,"run","--script","scripts/analysis.py"),e=>e.code===1&&/--yes/.test(e.stderr));
  assert.equal(await inspectLock(root),null);
  const task=JSON.parse((await cli(root,"task-create","--title","CLI review","--goal","Review data","--criteria","Return notes","--assignee","human","--reference","data/example.csv")).stdout);
  const updated=JSON.parse((await cli(root,"task-transition","--id",task.id,"--revision","0","--to","ready","--reason","Data checked")).stdout);
  assert.equal(updated.status,"ready");assert.equal((await getTask(root,task.id)).revision,1);
  assert.match((await cli(root,"task-brief","--id",task.id)).stdout,/CLI review/);
  await assert.rejects(cli(root,"task-transition","--id",task.id,"--revision","0","--to","cancelled","--reason","Old revision"),e=>e.code===1&&/changed/.test(e.stderr));
  const graph=JSON.parse((await cli(root,"graph")).stdout);assert.ok(Array.isArray(graph.graph.nodes));
});
test("CLI verification returns a distinct nonzero status for changed declared inputs",async t=>{
  const root=await project(t);
  const run=JSON.parse((await cli(root,"run","--script","scripts/analysis.py","--input","data/example.csv","--yes")).stdout);
  const before=JSON.parse((await cli(root,"verify-run","--id",run.id)).stdout);assert.equal(before.allMatch,true);
  await fs.appendFile(path.join(root,"data/example.csv"),"\n6,13\n");
  await assert.rejects(cli(root,"verify-run","--id",run.id),e=>e.code===2&&JSON.parse(e.stdout).counts.changed===1);
  assert.equal((await getRun(root,run.id)).status,"succeeded");
});
