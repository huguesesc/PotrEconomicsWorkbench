"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {initializeProject}=require("../src/project"),{scanWorkspace}=require("../src/workspace");
const {parseExperiment,listExperiments,handoff,parseEstimates,compareEstimates,dependencyFiles,projectDir}=require("../src/research");
const {commandFor,hashInput,startRun,listRuns,getRun,runArtifact,cancelRun}=require("../src/runner");
const {parseBibtex,bibliography,importBibtex,zoteroItems,localZotero,snapshotZotero}=require("../src/library");
async function scratch(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),"potr-lab-"));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
async function project(t){return initializeProject(await scratch(t),"demo");}
test("experiment parser preserves restricted statuses and does not invent validation",()=>{
  assert.equal(parseExperiment("# Ordinary note","notes/A.md"),null);
  const x=parseExperiment("---\nkind: experiment\nstatus: validated\ncreated: 2026-12-04\n---\n# Baseline\n","notes/A.md");
  assert.deepEqual(x,{id:"notes/A.md",title:"Baseline",status:"validated",created:"2026-12-04"});
  assert.equal(parseExperiment("# Existing\n","notes/experiments/old.md").status,"unclassified");
});
test("experiment inventory and handoff persist local links without copying source content",async t=>{
  const root=await project(t),note=await require("../src/project").createExperiment(root,"baseline");
  await fs.appendFile(note,"\nSensitive example placeholder");
  const inv=await scanWorkspace(root),exp=await listExperiments(root,inv);
  assert.equal(exp.items.length,1);assert.equal(exp.items[0].status,"proposed");
  const file=await handoff(root,{experiment:exp.items[0].id,goal:"Challenge the assumptions."});
  const body=await fs.readFile(file,"utf8");assert.match(body,/notes\/experiments\/baseline\.md/);assert.match(body,/Challenge the assumptions/);assert.ok(!body.includes("Sensitive example placeholder"));
  await assert.rejects(handoff(root,{experiment:"../outside.md",goal:"Test"}));
});
test("estimate CSV parses actual supplied values and refuses invalid or duplicate rows",()=>{
  const text="model,term,estimate,std_error,ci_lower,ci_upper,nobs,sample\nm1,x,1.25,0.2,0.8,1.7,30,all\n";
  assert.deepEqual(parseEstimates(text),[{term:"x",model:"m1",estimate:1.25,stdError:.2,ciLower:.8,ciUpper:1.7,nobs:30,sample:"all"}]);
  for(const body of ["term,estimate,std_error\nx,,1","term,estimate,std_error\nx,NaN,1","term,estimate,std_error\nx,1,-1","term,estimate,std_error\nx,1,1\nx,2,1","term,estimate,std_error,ci_lower\nx,1,1,0","term,estimate,std_error,ci_lower,ci_upper\nx,1,1,3,2"])assert.throws(()=>parseEstimates(body));
  assert.equal(parseEstimates("term,estimate,std_error\nx,1,1")[0].ciLower,undefined);
});
test("estimate comparison uses selected files and labels limitations",async t=>{
  const root=await project(t),content="term,estimate,std_error\nx,1.5,0.5\n";
  await fs.writeFile(path.join(root,"outputs","estimate.csv"),content);
  const c=await compareEstimates(root,["outputs/estimate.csv"]);
  assert.equal(c.files[0].rows[0].estimate,1.5);assert.match(c.notice,/Descriptive/);
  await assert.rejects(compareEstimates(root,["outputs/estimate.csv","outputs/estimate.csv"]));
  await assert.rejects(compareEstimates(root,["../outside.csv"]));
});
test("dependency declarations are indexed but not installed",async t=>{
  const root=await project(t);await fs.writeFile(path.join(root,"renv.lock"),"{}");await fs.writeFile(path.join(root,"uv.lock"),"version = 1");
  const inv=await scanWorkspace(root),deps=await dependencyFiles(root,inv);
  assert.deepEqual(deps.map(d=>d.id).sort(),["renv.lock","uv.lock"]);
});
test("BibTeX preview handles nested braces, quoted fields and duplicate keys",()=>{
  const text='@string{journal = "A"}\n@article{k, title={Nested {Title}}, author="Doe, Jane and Smith, John", year=2024, doi={10.1/test}}\n@article{k,title="Other title"}';
  const data=parseBibtex(text);
  assert.equal(data.items.length,2);assert.equal(data.items[0].title,"Nested {Title}");assert.equal(data.items[0].authors,"Doe, Jane and Smith, John");assert.equal(data.items[0].date,"2024");assert.ok(data.items.every(i=>i.duplicate));
  assert.ok(parseBibtex("@article{a,title={Unclosed}").warnings.length);
});
test("BibTeX import preserves original bytes and never overwrites",async t=>{
  const root=await project(t),external=await scratch(t),source=path.join(external,"zotero.bib"),content=Buffer.from("@book{test,title={Example},year=2020}\r\n");
  await fs.writeFile(source,content);const a=await importBibtex(root,source),b=await importBibtex(root,source);
  assert.notEqual(a,b);assert.deepEqual(await fs.readFile(a),content);
  const id=path.relative(await fs.realpath(root),a).split(path.sep).join("/");
  assert.equal((await bibliography(root,id)).items[0].key,"test");
});
test("Zotero normalization keeps only metadata, does not invent citation keys or include notes",async t=>{
  const raw=[{key:"AAAA",data:{itemType:"journalArticle",title:" Example  paper ",creators:[{firstName:"Jane",lastName:"Doe"}],date:"2024",DOI:"10.1/test",abstractNote:"not selected"}},{key:"NOTE",data:{itemType:"note",note:"private"}}];
  const items=zoteroItems(raw);assert.equal(items.length,1);assert.equal(items[0].title,"Example paper");assert.equal(items[0].citationKey,"");assert.ok(!Object.hasOwn(items[0],"abstractNote"));
  const root=await project(t),file=await snapshotZotero(root,items),saved=JSON.parse(await fs.readFile(file,"utf8"));
  assert.equal(saved.source,"Zotero local API");assert.equal(saved.items[0].key,"AAAA");assert.ok(!JSON.stringify(saved).includes("not selected"));
});
test("runner uses fixed command mappings and records selected input hashes",async t=>{
  assert.equal(commandFor("scripts/test.R").command,"Rscript");assert.equal(commandFor("scripts/a.py","win32").command,"python");assert.deepEqual(commandFor("report.qmd").prefix,["render"]);assert.throws(()=>commandFor("x.sh"));
  const root=await project(t),data=await fs.readFile(path.join(root,"data/example.csv"));
  assert.equal((await hashInput(root,"data/example.csv")).sha256,crypto.createHash("sha256").update(data).digest("hex"));
});
test("tracked Python run records real result, version, selected hashes and stdout",async t=>{
  const root=await project(t);
  const run=await startRun(root,{script:"scripts/analysis.py",inputs:["data/example.csv"]});
  const finish=await run.done;assert.equal(finish.status,"succeeded");assert.equal(finish.exitCode,0);assert.equal(finish.persisted,true);
  const record=await getRun(root,run.id);assert.equal(record.status,"succeeded");assert.equal(record.start.inputs.length,2);assert.match(record.start.runtimeVersion,/Python/);
  const log=await fs.readFile(await runArtifact(root,run.id,"stdout.log"),"utf8");assert.match(log,/slope: 2\.000000/);
  assert.equal((await listRuns(root)).items[0].id,run.id);
  await assert.rejects(runArtifact(root,run.id,"../../secret"));
  assert.match(await fs.readFile(path.join(root,".gitignore"),"utf8"),/\.potr\//);
});
test("failed execution is never marked successful",async t=>{
  const root=await project(t);await fs.writeFile(path.join(root,"scripts","fail.py"),"import sys\nprint('deliberate error', file=sys.stderr)\nsys.exit(3)\n");
  const run=await startRun(root,{script:"scripts/fail.py"}),finish=await run.done;
  assert.equal(finish.status,"failed");assert.equal(finish.exitCode,3);assert.match(await fs.readFile(await runArtifact(root,run.id,"stderr.log"),"utf8"),/deliberate error/);
});
test("one tracked process per project; direct cancellation and historical record",async t=>{
  const root=await project(t);await fs.writeFile(path.join(root,"scripts","sleep.py"),"import time\ntime.sleep(30)\n");
  const run=await startRun(root,{script:"scripts/sleep.py"});
  try{await assert.rejects(startRun(root,{script:"scripts/analysis.py"}),/already/);assert.equal((await getRun(root,run.id)).status,"running");await cancelRun(root,run.id);const finish=await run.done;assert.equal(finish.status,"cancelled");assert.equal((await getRun(root,run.id)).status,"cancelled");}finally{try{await cancelRun(root,run.id);}catch{}await run.done;}
});
test("bounded stdout log records truncation and actual exit",async t=>{
  const root=await project(t);await fs.writeFile(path.join(root,"scripts","big.py"),"import sys\nsys.stdout.write('a' * (2 * 1024 * 1024 + 128))\n");
  const run=await startRun(root,{script:"scripts/big.py"}),finish=await run.done;
  assert.equal(finish.status,"succeeded");assert.equal(finish.stdoutTruncated,true);assert.equal((await fs.stat(await runArtifact(root,run.id,"stdout.log"))).size,2*1024*1024);
});
test("ledger storage rejects symlink/junction escape",async t=>{
  const root=await project(t),other=await scratch(t);await fs.symlink(other,path.join(root,".potr"),"junction");await assert.rejects(projectDir(root,[".potr","runs"],{create:true}),/linked directory/);
});

test("Zotero API uses a fixed loopback endpoint, page bounds and GET metadata response",async()=>{
  const {EventEmitter}=require("node:events");
  function fake(status,payload){
    return (options,callback)=>{
      assert.equal(options.hostname,"127.0.0.1");assert.equal(options.port,23119);
      assert.match(options.path,/^\/api\/users\/0\/items\/top\?/);
      const query=new URLSearchParams(options.path.split("?")[1]);assert.equal(query.get("q"),"Debt & climate");assert.equal(query.get("start"),"100");assert.equal(query.get("limit"),"100");assert.equal(options.headers["Zotero-API-Version"],"3");
      const req=new EventEmitter();req.setTimeout=()=>{};req.destroy=e=>req.emit("error",e);
      queueMicrotask(()=>{const response=new EventEmitter();response.statusCode=status;response.headers={"total-results":"101",location:"https://example.org"};response.resume=()=>{};callback(response);if(status===200){response.emit("data",Buffer.from(JSON.stringify(payload)));response.emit("end");}});
      return req;
    };
  }
  const opts={query:"Debt & climate",start:100};
  const page=await localZotero(opts,fake(200,[{key:"ONE",data:{itemType:"book",title:"A book"}}]));
  assert.equal(page.items[0].title,"A book");assert.equal(page.total,101);assert.equal(page.hasNext,false);
  await assert.rejects(localZotero(opts,fake(302,[])),/HTTP 302/);
  await assert.rejects(localZotero(opts,fake(403,[])),/Enable Zotero/);
  assert.throws(()=>localZotero({start:-1}));
});
