"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const W=require("../src/workers"),T=require("../src/tasks"),{initializeProject}=require("../src/project");
const exec=promisify(execFile),cli=path.join(__dirname,"../src/cli.js");
async function git(root,...args){return (await exec("git",args,{cwd:root,timeout:20000,maxBuffer:1024*1024,windowsHide:true})).stdout.trim();}
async function project(t){
  const p=await fs.mkdtemp(path.join(os.tmpdir(),"potr-worker-"));t.after(()=>fs.rm(p,{recursive:true,force:true}));
  const root=await initializeProject(p,"demo");
  await git(root,"init");await git(root,"config","user.name","Potr Worker Test");await git(root,"config","user.email","potr-test@example.invalid");await git(root,"config","commit.gpgsign","false");await git(root,"config","core.autocrlf","false");
  await git(root,"add","--",".gitignore","research.json","scripts/analysis.R");await git(root,"commit","-m","Synthetic initial commit");
  return root;
}
const opts={authorized:true};
test("worker creates independent branch from committed HEAD and excludes parent dirty and ignored files",async t=>{
  const root=await project(t),base=await git(root,"rev-parse","HEAD"),branch=await git(root,"branch","--show-current");
  const original=await fs.readFile(path.join(root,"scripts/analysis.R"),"utf8");
  await fs.appendFile(path.join(root,"scripts/analysis.R"),"\n# parent uncommitted edit\n");
  await fs.writeFile(path.join(root,"data","raw","private-fixture.csv"),"synthetic\n1\n");
  await fs.writeFile(path.join(root,"untracked.txt"),"untracked");
  await assert.rejects(W.createWorker(root,{label:"No consent"}),/authorization/);
  const a=await W.createWorker(root,{label:"Baseline"},opts);
  assert.equal(a.status,"ready");assert.equal(a.base,base);assert.equal(a.head,base);assert.equal(a.dirty,false);
  assert.equal(await git(a.folder,"branch","--show-current"),a.branch);
  assert.equal(await fs.readFile(path.join(a.folder,"scripts/analysis.R"),"utf8"),original);
  for(const file of ["data/raw/private-fixture.csv","untracked.txt",".potr"])await assert.rejects(fs.stat(path.join(a.folder,file)),e=>e.code==="ENOENT");
  assert.equal(await git(root,"branch","--show-current"),branch);
  assert.match(await fs.readFile(path.join(root,"scripts/analysis.R"),"utf8"),/parent uncommitted edit/);
});
test("two workers can edit same script independently; tracked patch and commit divergence are reviewable",async t=>{
  const root=await project(t),a=await W.createWorker(root,{label:"A"},opts),b=await W.createWorker(root,{label:"B"},opts);
  assert.notEqual(a.branch,b.branch);assert.notEqual(a.folder,b.folder);
  await Promise.all([fs.appendFile(path.join(a.folder,"scripts/analysis.R"),"\n# worker A result\n"),fs.appendFile(path.join(b.folder,"scripts/analysis.R"),"\n# worker B result\n")]);
  await fs.writeFile(path.join(a.folder,"untracked.txt"),"NOT IN PATCH");
  const ap=await W.diffWorker(root,a.id),bp=await W.diffWorker(root,b.id);
  assert.match(ap.patch,/worker A result/);assert.doesNotMatch(ap.patch,/worker B result|NOT IN PATCH/);assert.match(bp.patch,/worker B result/);
  assert.doesNotMatch(await fs.readFile(path.join(root,"scripts/analysis.R"),"utf8"),/worker [AB] result/);
  const state=await W.inspectWorker(root,a.id);assert.equal(state.dirty,true);assert.ok(state.changes.some(x=>x.includes("untracked.txt")));
  await git(a.folder,"add","--","scripts/analysis.R");await git(a.folder,"commit","-m","Worker review");
  const committed=await W.inspectWorker(root,a.id);assert.equal(committed.commitsAhead,1);assert.match((await W.diffWorker(root,a.id)).patch,/worker A result/);
  assert.equal((await W.listWorkers(root)).items.length,2);
});
test("worker task brief is explicit and stays in parent ledger",async t=>{
  const root=await project(t),task=await T.createTask(root,{title:"Robustness",goal:"Verify estimates",criteria:"Report limitations",assignee:"claude"});
  const w=await W.createWorker(root,{label:"Robustness worker",taskId:task.id},opts);
  const brief=await W.workerBrief(root,w.id);
  assert.equal(brief.taskId,task.id);assert.equal(brief.provider,"claude");assert.match(brief.brief,/Verify estimates/);assert.match(brief.brief,/Do not edit the parent workspace/);
  assert.equal((await T.getTask(root,task.id)).status,"proposed");
  await T.changeTask(root,task.id,{kind:"transition",revision:0,to:"cancelled",reason:"No longer needed"});
  await assert.rejects(W.workerBrief(root,w.id),/closed/);
});
test("detached or missing worktrees are not available for opening or diff",async t=>{
  const root=await project(t),a=await W.createWorker(root,{label:"Detached"},opts),b=await W.createWorker(root,{label:"Removed"},opts);
  await git(a.folder,"checkout","--detach",a.base);
  assert.equal((await W.inspectWorker(root,a.id)).status,"mismatch");
  await assert.rejects(W.diffWorker(root,a.id),/not verified/);
  await git(root,"worktree","remove",b.folder);
  assert.equal((await W.inspectWorker(root,b.id)).status,"missing");
  await assert.rejects(W.diffWorker(root,b.id),/not verified/);
});
test("worker records cannot redirect to arbitrary directories or be used from subfolders",async t=>{
  const root=await project(t),w=await W.createWorker(root,{label:"Path check"},opts);
  await assert.rejects(W.inspectWorker(root,"../outside"),/Invalid worker ID/);
  await assert.rejects(W.createWorker(path.join(root,"scripts"),{label:"Subfolder"},opts),/repository root/);
  const f=path.join(root,".potr","workers",w.id,"worker.json"),record=JSON.parse(await fs.readFile(f,"utf8"));
  record.branch="main";await fs.writeFile(f,JSON.stringify(record));
  await assert.rejects(W.inspectWorker(root,w.id),/Invalid worker record/);
});
test("interrupted completion markers stay visible, leave checkout and records alone, and block actions",async t=>{
  const root=await project(t),w=await W.createWorker(root,{label:"Interruptible"},opts);
  const dir=path.join(root,".potr","workers",w.id),marker=path.join(dir,"created.json"),intent=path.join(dir,"worker.json");
  const original=await fs.readFile(marker),intentBytes=await fs.readFile(intent);
  const result=path.join(w.folder,"scripts/analysis.R");await fs.appendFile(result,"\n# pending worker edit\n");
  const workBytes=await fs.readFile(result),parentBytes=await fs.readFile(path.join(root,"scripts/analysis.R"));
  const trees=await git(root,"worktree","list","--porcelain");
  const cases=[["absent",undefined,"incomplete"],["empty","","recovery-required"],["partial",'{"schemaVersion":1',"recovery-required"],["JSON null","null","recovery-required"],["missing fields","{}","recovery-required"]];
  for(const [name,bytes,expected] of cases){
    if(bytes===undefined)await fs.unlink(marker);else await fs.writeFile(marker,bytes);
    const detail=await W.inspectWorker(root,w.id),list=await W.listWorkers(root);
    assert.equal(detail.status,expected,name);assert.equal(detail.folder,undefined,name);
    assert.deepEqual(list.items.map(x=>[x.id,x.status]),[[w.id,expected]],name);assert.deepEqual(list.warnings,[],name);
    if(expected==="recovery-required")assert.match(detail.notice,/created\.json/,name);
    await assert.rejects(W.diffWorker(root,w.id),/not verified/);await assert.rejects(W.workerBrief(root,w.id),/not verified/);
    if(bytes===undefined)await assert.rejects(fs.stat(marker),e=>e.code==="ENOENT");
    else assert.equal(await fs.readFile(marker,"utf8"),bytes,name);
    assert.deepEqual(await fs.readFile(intent),intentBytes,name);assert.deepEqual(await fs.readFile(result),workBytes,name);
    assert.deepEqual(await fs.readFile(path.join(root,"scripts/analysis.R")),parentBytes,name);
    assert.equal(await git(root,"worktree","list","--porcelain"),trees,name);
  }
  // Manual fixture restoration only. The reader never performs this step.
  await fs.writeFile(marker,original);assert.equal((await W.inspectWorker(root,w.id)).status,"ready");
  assert.match((await W.diffWorker(root,w.id)).patch,/pending worker edit/);
});
test("porcelain worktree parser preserves spaces and locked and detached flags",()=>{
  const text="worktree /tmp/a b\0HEAD "+"a".repeat(40)+"\0branch refs/heads/potr/test\0\0worktree /tmp/other\0HEAD "+"b".repeat(40)+"\0detached\0locked reason\0\0";
  const list=W.parseWorktrees(text);assert.equal(list.length,2);assert.equal(list[0].path,"/tmp/a b");assert.equal(list[1].detached,true);assert.equal(list[1].locked,true);
});
test("CLI creates and inspects actual worker only with explicit authorization",async t=>{
  const root=await project(t),call=(cmd,...args)=>exec(process.execPath,[cli,cmd,"--root",root,...args],{timeout:30000,maxBuffer:1024*1024});
  await assert.rejects(call("worker-new","--label","No"),e=>e.code===1&&/--yes/.test(e.stderr));
  const w=JSON.parse((await call("worker-new","--label","CLI worker","--yes")).stdout);
  assert.equal(w.status,"ready");assert.equal(JSON.parse((await call("worker-list")).stdout).items[0].id,w.id);
  assert.equal(JSON.parse((await call("worker-diff","--id",w.id)).stdout).patch,"");
});
