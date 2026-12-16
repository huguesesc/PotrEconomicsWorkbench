"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const {initializeProject}=require("../src/project"),{startRun,getRun,verifyRunOutputs,inspectLock,hashInput}=require("../src/runner"),{validateOutputs,expandOutputs,captureOutputs,compareCaptured,MAX_BYTES}=require("../src/outputs");
const exec=promisify(execFile),cli=path.join(__dirname,"../src/cli.js");
async function project(t){const p=await fs.mkdtemp(path.join(os.tmpdir(),"potr-outputs-"));t.after(()=>fs.rm(p,{recursive:true,force:true}));return initializeProject(p,"demo");}
async function script(root,body){await fs.writeFile(path.join(root,"scripts","outputs.py"),body);}
const decl=["outputs/new.txt","outputs/changed.txt","outputs/same.txt","outputs/removed.txt","outputs/missing.txt"];
test("output declaration restricts paths, overlap, duplicates and nested conflicts",()=>{
  assert.deepEqual(validateOutputs(["outputs/sub/result.csv"]),["outputs/sub/result.csv"]);
  for(const id of ["../outside","outputs/../secret","data/raw.csv","outputs",".potr/a","outputs/.hidden","outputs/a\\b","outputs/CON.txt","outputs/a."])assert.throws(()=>validateOutputs([id]),undefined,id);
  assert.throws(()=>validateOutputs(["outputs/A.csv","outputs/a.csv"]));
  assert.throws(()=>validateOutputs(["outputs/a","outputs/a/b"]));
  assert.throws(()=>validateOutputs(["outputs/a"],["outputs/A"]));
  assert.throws(()=>validateOutputs(Array.from({length:21},(_,i)=>"outputs/"+i)));
});
test("run-specific output template expands only a complete path component",()=>{
  const id="run-20261216T140000000Z-abcdef123456";
  assert.deepEqual(expandOutputs(["outputs/{run_id}/baseline.csv"],id),["outputs/"+id+"/baseline.csv"]);
  assert.throws(()=>expandOutputs(["outputs/{run_id}/baseline.csv"],id,["outputs/"+id+"/baseline.csv"]));
  assert.throws(()=>expandOutputs(["outputs/{run_id}/baseline.csv","outputs/"+id+"/baseline.csv"],id));
  assert.throws(()=>expandOutputs(["outputs/prefix-{run_id}.csv"],id));
});
test("real tracked run distinguishes produced, changed, unchanged, removed and missing outputs",async t=>{
  const root=await project(t);
  for(const name of ["changed","same","removed"])await fs.writeFile(path.join(root,"outputs",name+".txt"),"old");
  await script(root,"from pathlib import Path\np=Path('outputs')\n(p/'new.txt').write_text('new',encoding='utf-8')\n(p/'changed.txt').write_text('changed',encoding='utf-8')\n(p/'removed.txt').unlink()\n");
  const run=await startRun(root,{script:"scripts/outputs.py",outputs:decl}),finish=await run.done;
  assert.equal(finish.status,"succeeded");assert.equal(finish.persisted,true);assert.equal(finish.lockReleased,true);
  assert.deepEqual(finish.outputs.map(x=>x.change),["produced","changed","unchanged","removed","missing"]);
  assert.deepEqual(run.start.outputBefore.map(x=>x.status),["missing","present","present","present","missing"]);
  const report=await verifyRunOutputs(root,run.id);
  assert.equal(report.available,true);assert.equal(report.allMatch,false);
  assert.deepEqual(report.items.map(x=>x.status),["match","match","match","not-recorded","not-recorded"]);
  const file=path.join(root,".potr","runs",run.id,"finish.json"),prior=await fs.readFile(file);
  await fs.writeFile(path.join(root,"outputs","new.txt"),"later");
  await fs.unlink(path.join(root,"outputs","changed.txt"));
  const after=await verifyRunOutputs(root,run.id);
  assert.deepEqual(after.items.map(x=>x.status),["changed","missing","match","not-recorded","not-recorded"]);
  assert.deepEqual(await fs.readFile(file),prior);
});
test("actual run-specific output directory and successful verification",async t=>{
  const root=await project(t);
  await script(root,"from pathlib import Path\nimport os\np=Path('outputs')/os.environ['POTR_RUN_ID']\np.mkdir()\n(p/'result.txt').write_text('result',encoding='utf-8')\n");
  const run=await startRun(root,{script:"scripts/outputs.py",outputs:["outputs/{run_id}/result.txt"]}),finish=await run.done;
  assert.equal(finish.outputs[0].id,"outputs/"+run.id+"/result.txt");assert.equal(finish.outputs[0].change,"produced");
  assert.equal((await verifyRunOutputs(root,run.id)).allMatch,true);
});
test("process failure retains observed outputs without claiming scientific success",async t=>{
  const root=await project(t);
  await script(root,"from pathlib import Path\nPath('outputs/partial.txt').write_text('partial',encoding='utf-8')\nraise SystemExit(4)\n");
  const run=await startRun(root,{script:"scripts/outputs.py",outputs:["outputs/partial.txt"]}),finish=await run.done;
  assert.equal(finish.status,"failed");assert.equal(finish.exitCode,4);assert.equal(finish.outputs[0].change,"produced");
  assert.equal((await getRun(root,run.id)).status,"failed");
});
test("legacy run without declared outputs is unavailable, not a successful output audit",async t=>{
  const root=await project(t),run=await startRun(root,{script:"scripts/analysis.py"});
  await run.done;
  const report=await verifyRunOutputs(root,run.id);
  assert.equal(report.available,false);assert.equal(report.allMatch,false);assert.match(report.reason,/No outputs/);
});
test("unreadable paths and linked parents prevent execution and release lock",async t=>{
  const root=await project(t);
  await fs.mkdir(path.join(root,"outputs","directory"));
  await assert.rejects(startRun(root,{script:"scripts/analysis.py",outputs:["outputs/directory"]}),/Cannot safely observe/);
  assert.equal(await inspectLock(root),null);
  const external=await fs.mkdtemp(path.join(os.tmpdir(),"potr-external-"));t.after(()=>fs.rm(external,{recursive:true,force:true}));
  await fs.symlink(external,path.join(root,"outputs","linked"),"junction");
  await assert.rejects(startRun(root,{script:"scripts/analysis.py",outputs:["outputs/linked/new.txt"]}),/Cannot safely observe/);
  assert.equal(await inspectLock(root),null);assert.deepEqual(await fs.readdir(external),[]);
});
test("hash size bound refuses sparse oversized outputs without reading full contents",async t=>{
  const root=await project(t),file=path.join(root,"outputs","huge.bin");
  await fs.writeFile(file,"");await fs.truncate(file,MAX_BYTES+1);
  const result=await captureOutputs(root,["outputs/huge.bin"],hashInput);
  assert.equal(result[0].status,"unreadable");assert.match(result[0].reason,/limit/);
  await assert.rejects(hashInput(root,"outputs/huge.bin",MAX_BYTES),/limit/);
});
test("inconsistent historical output ledger is rejected",async t=>{
  const root=await project(t);await script(root,"from pathlib import Path\nPath('outputs/test.txt').write_text('x')\n");
  const run=await startRun(root,{script:"scripts/outputs.py",outputs:["outputs/test.txt"]});await run.done;
  const file=path.join(root,".potr","runs",run.id,"finish.json"),record=JSON.parse(await fs.readFile(file,"utf8"));
  record.outputs[0].change="unchanged";await fs.writeFile(file,JSON.stringify(record));
  await assert.rejects(verifyRunOutputs(root,run.id),/Inconsistent output ledger/);
});
test("CLI declares and verifies actual output bytes with distinct mismatch exit",async t=>{
  const root=await project(t);await script(root,"from pathlib import Path\nPath('outputs/test.txt').write_text('x')\n");
  const call=(cmd,...args)=>exec(process.execPath,[cli,cmd,"--root",root,...args],{timeout:30000,maxBuffer:1024*1024});
  const run=JSON.parse((await call("run","--script","scripts/outputs.py","--output","outputs/test.txt","--yes")).stdout);
  assert.equal(run.finish.outputs[0].change,"produced");
  assert.equal(JSON.parse((await call("verify-outputs","--id",run.id)).stdout).allMatch,true);
  await fs.writeFile(path.join(root,"outputs","test.txt"),"y");
  await assert.rejects(call("verify-outputs","--id",run.id),e=>e.code===2&&JSON.parse(e.stdout).items[0].status==="changed");
});
