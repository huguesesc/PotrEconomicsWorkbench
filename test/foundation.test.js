"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const {slugError,projectFiles,experimentMarkdown,initializeProject,createExperiment} = require("../src/project");
const {agents,agentById} = require("../src/agents");

async function scratch(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),"potr-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return root;
}
test("portable slug validation",()=>{
  for (const bad of ["","../escape","a/b","a b","NUL","con","com1","a;echo","a".repeat(64),".","a\\b"]) assert.ok(slugError(bad),bad);
  for (const good of ["thesis","a","2026-panel","x".repeat(63)]) assert.equal(slugError(good),undefined);
});
test("template includes linked notes, example scripts and private data ignores",()=>{
  const files = projectFiles("thesis");
  assert.equal(JSON.parse(files["research.json"]).schemaVersion,1);
  assert.match(files["notes/Start here.md"],/\[\[Identification\]\]/);
  assert.match(files[".gitignore"],/\/data\/raw\/\*/);
  assert.ok(files["scripts/analysis.R"]);
  assert.ok(files["scripts/analysis.py"]);
});
test("new project is created and cannot overwrite existing files",async t=>{
  const root = await scratch(t);
  const project = await initializeProject(root,"thesis");
  assert.equal(await fs.readFile(path.join(project,"README.md"),"utf8"),projectFiles("thesis")["README.md"]);
  await fs.writeFile(path.join(project,"notes","Start here.md"),"human edits");
  await assert.rejects(initializeProject(root,"thesis"),{code:"EEXIST"});
  assert.equal(await fs.readFile(path.join(project,"notes","Start here.md"),"utf8"),"human edits");
  await assert.rejects(initializeProject(root,"../escape"));
});
test("existing directory is not modified",async t=>{
  const root = await scratch(t);
  const dest = path.join(root,"existing");
  await fs.mkdir(dest);
  await fs.writeFile(path.join(dest,"sentinel"),"unchanged");
  await assert.rejects(initializeProject(root,"existing"),{code:"EEXIST"});
  assert.deepEqual(await fs.readdir(dest),["sentinel"]);
});
test("experiment is created once with methodology fields",async t=>{
  const project = await initializeProject(await scratch(t),"thesis");
  const file = await createExperiment(project,"baseline","2026-12-04");
  const original = await fs.readFile(file,"utf8");
  assert.equal(original,experimentMarkdown("baseline","2026-12-04"));
  assert.match(original,/Identification assumptions/);
  assert.match(original,/Human review/);
  await assert.rejects(createExperiment(project,"baseline"),{code:"EEXIST"});
  assert.equal(await fs.readFile(file,"utf8"),original);
  await assert.rejects(createExperiment(project,"../escape"));
});
test("experiment refuses unmarked project",async t=>{
  const root = await scratch(t);
  await assert.rejects(createExperiment(root,"baseline"));
});
test("experiment refuses linked notes directory",async t=>{
  const parent = await scratch(t);
  const root = await initializeProject(parent,"thesis");
  await fs.rename(path.join(root,"notes"),path.join(parent,"external-notes"));
  // Windows junctions avoid requiring symlink privileges for this directory test.
  await fs.symlink(path.join(parent,"external-notes"),path.join(root,"notes"),"junction");
  await assert.rejects(createExperiment(root,"baseline"),/regular directory/);
  assert.deepEqual(await fs.readdir(path.join(parent,"external-notes","experiments")),[".gitkeep"]);
});
test("AI terminal commands are a fixed allowlist",()=>{
  assert.deepEqual(agents.map(a=>a.command),["codex","claude","opencode","grok"]);
  assert.equal(agentById("codex").command,"codex");
  assert.equal(agentById("codex; anything"),undefined);
  assert.ok(Object.isFrozen(agents[0]));
});
test("command contributions match implementation",()=>{
  const manifest=require("../package.json");
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported,false);
  assert.equal(manifest.capabilities.virtualWorkspaces.supported,false);
  assert.equal(new Set(manifest.contributes.commands.map(c=>c.command)).size,manifest.contributes.commands.length);
  assert.ok(manifest.contributes.commands.some(c=>c.command==='potr.openDashboard'));
  assert.ok(manifest.contributes.commands.some(c=>c.command==='potr.runSelection'));
  assert.ok(manifest.contributes.views.potr[0].id==="potr.actions");
});
