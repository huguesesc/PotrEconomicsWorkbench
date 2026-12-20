"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const {catalog,skills,skillByName,installSkills}=require("../src/toolkit"),{profileDataset,installScientificKit}=require("../src/science");
const {coefficientView}=require("../media/coefficients"),{parseEstimates}=require("../src/research"),{initializeProject}=require("../src/project");
const exec=promisify(execFile),cli=path.join(__dirname,"../src/cli.js");
async function project(t){const p=await fs.mkdtemp(path.join(os.tmpdir(),"potr-toolkit-"));t.after(()=>fs.rm(p,{recursive:true,force:true}));return initializeProject(p,"demo");}
test("reviewed catalog distinguishes adapters, references and candidates",()=>{
  const c=catalog();assert.equal(c.sources.length,24);assert.equal(c.skills.length,9);
  assert.equal(new Set(c.sources.map(s=>s.repo)).size,24);
  assert.ok(c.sources.every(s=>s.url==="https://github.com/"+s.repo));
  assert.equal(c.sources.find(s=>s.name==="ACP").status,"Candidate");
  assert.ok(c.skills.every(s=>!Object.hasOwn(s,"text")));
});
test("original skills have valid names, descriptions and text-only format",()=>{
  for(const s of skills){assert.match(s.name,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);assert.ok(s.name.length<=64&&s.description.length<=1024);assert.ok(s.text.startsWith("---\nname: "+s.name+"\ndescription: "));assert.ok(s.text.includes("## Procedure"));assert.ok(s.text.includes("authorization"));assert.equal(skillByName(s.name),s);}
  assert.throws(()=>skillByName("../arbitrary"));
});
test("selected skill installation is project scoped, exclusive and preserves edited skills",async t=>{
  const root=await project(t),name=skills[0].name,first=await installSkills(root,"agents",[name]);
  assert.equal(first[0].status,"created");const file=path.join(root,first[0].path);
  assert.equal(await fs.readFile(file,"utf8"),skills[0].text);
  await fs.writeFile(file,"human-edited skill");
  assert.equal((await installSkills(root,"agents",[name]))[0].status,"preserved-existing");
  assert.equal(await fs.readFile(file,"utf8"),"human-edited skill");
  await assert.rejects(installSkills(root,"../../outside",[name]));
  await assert.rejects(installSkills(root,"claude",[name,name]));
});
test("skill installation rejects symlink/junction discovery root",async t=>{
  const root=await project(t),outside=await fs.mkdtemp(path.join(os.tmpdir(),"potr-outside-"));t.after(()=>fs.rm(outside,{recursive:true,force:true}));
  await fs.symlink(outside,path.join(root,".agents"),"junction");
  await assert.rejects(installSkills(root,"agents",[skills[0].name]),/linked directory/);
  assert.deepEqual(await fs.readdir(outside),[]);
});
test("exporter kit copies original helpers without executing or overwriting",async t=>{
  const root=await project(t),first=await installScientificKit(root);assert.equal(first.length,2);
  assert.ok(first.every(x=>x.status==="created"));
  const file=path.join(root,"scripts/potr-tools/potr_estimates.py");
  assert.match(await fs.readFile(file,"utf8"),/def export_statsmodels/);
  await fs.writeFile(file,"custom exporter");
  assert.ok((await installScientificKit(root)).every(x=>x.status==="preserved-existing"));
  assert.equal(await fs.readFile(file,"utf8"),"custom exporter");
});
test("data profiler refuses unsafe paths and unsupported formats before launching Python",async t=>{
  const root=await project(t);
  await assert.rejects(profileDataset(root,"../outside.csv"));
  await assert.rejects(profileDataset(root,"scripts/analysis.R"),/supports CSV/);
  await assert.rejects(profileDataset(root,"data/missing.csv"));
});
test("coefficient comparison keeps supplied uncertainty, no invented intervals",()=>{
  const rows=parseEstimates("model,term,estimate,std_error,ci_lower,ci_upper,ci_level\nm1,x,2,0.5,1,3,0.95\nm2,x,-1,0.1,,,\n");
  const v=coefficientView({files:[{id:"fit.csv",rows}]},"x");
  assert.equal(v.rows.length,2);assert.equal(v.min,-1);assert.equal(v.max,3);assert.equal(v.zero,0.25);
  assert.equal(v.rows[0].point,0.75);assert.deepEqual(v.rows[0].interval,[0.5,1]);assert.equal(v.rows[1].interval,null);
  assert.match(v.notice,/Supplied intervals only/);
});
test("coefficient viewer selects a non-intercept term and handles huge/zero values",()=>{
  const c={files:[{id:"x.csv",rows:[{model:"m",term:"(Intercept)",estimate:0,stdError:0},{model:"m",term:"x",estimate:1e308,stdError:1,ciLower:-1e308,ciUpper:1e308}]}]};
  const v=coefficientView(c,"");assert.equal(v.selected,"x");assert.equal(v.rows[0].point,1);assert.equal(v.zero,.5);assert.deepEqual(v.rows[0].interval,[0,1]);
  const z=coefficientView(c,"(Intercept)");assert.equal(z.rows[0].point,.5);assert.equal(z.rows[0].interval,null);
});
test("CLI exposes toolkit and preserves explicit installation consent",async t=>{
  const root=await project(t),call=(...args)=>exec(process.execPath,[cli,...args,"--root",root],{timeout:15000});
  const c=JSON.parse((await call("toolkit")).stdout);assert.equal(c.skills.length,9);
  await assert.rejects(call("install-kit"),e=>e.code===1&&/--yes/.test(e.stderr));
  await assert.rejects(call("install-skills","--target","agents","--name",skills[0].name),e=>e.code===1&&/--yes/.test(e.stderr));
  const result=JSON.parse((await call("install-skills","--target","agents","--name",skills[0].name,"--yes")).stdout);assert.equal(result[0].status,"created");
});

test("optional sample preview requires consent and never changes or overwrites default kit",async t=>{
  const root=await project(t),call=(...args)=>exec(process.execPath,[cli,"install-kit",...args,"--root",root]);
  await assert.rejects(call("--sample-preview"),e=>e.code===1 && /--yes/.test(e.stderr));
  assert.equal(JSON.parse((await call("--yes")).stdout).length,2);
  const added=JSON.parse((await call("--yes","--sample-preview")).stdout);
  const id="scripts/potr-tools/potr_sample_preview.py",file=path.join(root,id);
  assert.deepEqual(added.map(x=>x.status),["preserved-existing","preserved-existing","created"]);
  assert.equal(added[2].id,id); assert.match(await fs.readFile(file,"utf8"),/class SamplePreview/);
  await fs.writeFile(file,"custom user helper");
  assert.equal(JSON.parse((await call("--yes","--sample-preview")).stdout)[2].status,"preserved-existing");
  assert.equal(await fs.readFile(file,"utf8"),"custom user helper");
});
