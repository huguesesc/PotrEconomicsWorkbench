"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {targets,buildAssetLinks,linkedAssets,markdownLink}=require("../src/asset-links");
const {normalize,terminalScope,createSessionRegistry}=require("../src/sessions");
const {scanWorkspace}=require("../src/workspace"),{initializeProject}=require("../src/project");
const files=[
  {id:"notes/design.md",name:"design.md",kind:"note"},
  {id:"notes/other.md",name:"other.md",kind:"note"},
  {id:"scripts/main.R",name:"main.R",kind:"script"},
  {id:"data/sample data.csv",name:"sample data.csv",kind:"data"},
  {id:"outputs/fit.png",name:"fit.png",kind:"figure"},
  {id:"archive/main.R",name:"main.R",kind:"script"}
];
test("saved Markdown links and explicit asset wikilinks connect real indexed paths",()=>{
  const text="[Script](../scripts/main.R) · [Data](../data/sample%20data.csv) · ![[outputs/fit.png]] · [[other]]";
  const result=buildAssetLinks([{id:"notes/design.md",text}],files);
  assert.deepEqual(result.edges.map(x=>x.to),["outputs/fit.png","scripts/main.R","data/sample data.csv"]);
  assert.equal(result.unresolved.length,0);
});
test("link parsing excludes external URLs, comments, fenced code and inline code",()=>{
  const text="<!-- [[ignored.png]] -->\n~~~md\n[[bad.csv]]\n~~~\n"+String.fromCharCode(96)+"[[inline.R]]"+String.fromCharCode(96)+"\n[x](https://example.com/a) [x](file:///tmp/x) [x](//example.com/a) [[outputs/fit.png]]";
  assert.deepEqual(targets(text),[{syntax:"wiki",target:"outputs/fit.png"}]);
});
test("link resolution refuses to guess ambiguous files and nonexistent or escaping references",()=>{
  const result=buildAssetLinks([{id:"notes/design.md",text:"[[main.R]] [[missing.csv]] [Outside](../../outside.csv)"}],files);
  assert.equal(result.edges.length,0);
  assert.deepEqual(result.unresolved.map(x=>x.reason),["ambiguous","missing-or-excluded","missing-or-excluded"]);
});
test("asset links are bounded and deduplicated by reference",()=>{
  const note={id:"notes/design.md",text:"[[outputs/fit.png]] [[outputs/fit.png]] [[scripts/main.R]] [[data/sample data.csv]]"};
  const result=buildAssetLinks([note],files,{limit:2});
  assert.equal(result.edges.length,2);assert.equal(result.truncated,true);
});
test("linked assets merge note graph and explicit saved asset references without duplication",()=>{
  const assetLinks=buildAssetLinks([{id:"notes/design.md",text:"[Other](other.md) [Script](../scripts/main.R)"}],files);
  const inv={files,graph:{edges:[{from:"notes/design.md",to:"notes/other.md"}]},assetLinks};
  const outgoing=linkedAssets(inv,"notes/design.md");
  assert.deepEqual(outgoing.outgoing.map(x=>x.id),["notes/other.md","scripts/main.R"]);
  assert.deepEqual(outgoing.outgoing[0].via,["wiki","markdown"]);
  assert.equal(linkedAssets(inv,"scripts/main.R").incoming[0].id,"notes/design.md");
  assert.equal(linkedAssets(inv,"unindexed"),null);
});
test("copyable relative Markdown link preserves encoded spaces and local relative path",()=>{
  const link=markdownLink("notes/design.md","data/sample data.csv");
  assert.equal(link,"[sample data.csv](../data/sample%20data.csv)");
  assert.equal(buildAssetLinks([{id:"notes/design.md",text:link}],files).edges[0].to,"data/sample data.csv");
  assert.throws(()=>markdownLink("../outside.md","data/file.csv"));assert.throws(()=>markdownLink("notes/design.md","/outside"));
});
test("actual project scan adds research asset links without touching original note graph",async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),"potr-links-"));t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const root=await initializeProject(parent,"demo");
  await fs.appendFile(path.join(root,"notes/Identification.md"),"\n[Analysis](../scripts/analysis.R) · [[data/example.csv]]\n");
  const inv=await scanWorkspace(root);
  assert.ok(linkedAssets(inv,"scripts/analysis.R").incoming.some(x=>x.id==="notes/Identification.md"));
  assert.ok(linkedAssets(inv,"data/example.csv").incoming.some(x=>x.id==="notes/Identification.md"));
  assert.ok(inv.graph.edges.length>0);
});
test("terminal launch-directory scope is explicit and platform-aware",()=>{
  assert.equal(normalize("C:\\Research\\Project","win32"),"c:\\research\\project");
  assert.equal(terminalScope({creationOptions:{cwd:"C:\\Research\\Project"}},"c:\\research\\project","win32"),"project");
  assert.equal(terminalScope({creationOptions:{cwd:{scheme:"file",fsPath:"/work/demo"}}},"/work/demo","linux"),"project");
  assert.equal(terminalScope({creationOptions:{cwd:"/other"}},"/work/demo","linux"),"other");
  assert.equal(terminalScope({creationOptions:{cwd:"relative"}},"/work/demo","linux"),"unknown");
  assert.equal(terminalScope({creationOptions:{cwd:{scheme:"remote",fsPath:"/work/demo"}}},"/work/demo","linux"),"unknown");
});
test("session registry focuses actual terminals, excludes known other projects and never submits input",()=>{
  const root=process.platform==="win32"?"C:\\work\\demo":"/work/demo";
  const other=process.platform==="win32"?"C:\\work\\other":"/work/other";
  let focused=0;
  const project={name:"Research shell",creationOptions:{cwd:root},show(){focused++;},sendText(){throw Error("Must not send input");}};
  const unknown={name:"Codex",show(){focused++;}},foreign={name:"Other",creationOptions:{cwd:other},show(){throw Error("Wrong project");}};
  const win={terminals:[project,unknown,foreign],activeTerminal:project};
  const sessions=createSessionRegistry(win);sessions.register(project,"shell");
  let list=sessions.list(root);
  assert.equal(list.length,2);assert.equal(list[0].provider,"shell");assert.equal(list[1].provider,null);
  assert.equal(list[1].scope,"unknown");assert.equal(list[0].active,true);
  const id=list[0].id;assert.equal(sessions.focus(root,id),true);assert.equal(focused,1);
  win.terminals=[unknown,foreign];assert.throws(()=>sessions.focus(root,id),/closed or belongs/);
  assert.throws(()=>sessions.register(unknown,"invalid"));
});
