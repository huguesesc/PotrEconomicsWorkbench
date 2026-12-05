"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const M=require("../media/resources-model"),{ids,plan,createLayoutController}=require("../src/layout");
const {scanWorkspace}=require("../src/workspace"),{initializeProject}=require("../src/project");
const files=[
  {id:"scripts/analysis.R",name:"analysis.R",kind:"script",bytes:100},
  {id:"scripts/python/analysis.py",name:"analysis.py",kind:"script",bytes:120},
  {id:"notes/Start here.md",name:"Start here.md",kind:"note",bytes:10},
  {id:"notes/nested/A.md",name:"A.md",kind:"note",bytes:20},
  {id:"data/example.csv",name:"example.csv",kind:"data",bytes:30},
  {id:"README.md",name:"README.md",kind:"note",bytes:40}
];
const graph={nodes:[
  {id:"notes/Start here.md",title:"Start here",degree:2,backlinks:0,unresolved:[]},
  {id:"notes/nested/A.md",title:"A",degree:2,backlinks:1,unresolved:[{target:"missing",reason:"missing"}]},
  {id:"README.md",title:"Readme",degree:1,backlinks:1,unresolved:[]},
  {id:"notes/B.md",title:"B",degree:0,backlinks:0,unresolved:[]}
],edges:[{from:"notes/Start here.md",to:"notes/nested/A.md"},{from:"notes/nested/A.md",to:"README.md"}]};
test("compact browser groups project folders and preserves native relative paths",()=>{
  const root=M.browse(files);
  assert.deepEqual(root.entries.map(e=>e.id),["data","notes","scripts","README.md"]);
  assert.equal(root.entries.find(e=>e.id==="scripts").count,2);
  const scripts=M.browse(files,"scripts");
  assert.deepEqual(scripts.entries.map(e=>e.id),["scripts/python","scripts/analysis.R"]);
  assert.equal(scripts.parent,"");
  assert.equal(M.browse(files,"scripts/python").parent,"scripts");
});
test("file search is project-wide, case insensitive and bounded",()=>{
  const found=M.browse(files,"notes","ANALYSIS",1);
  assert.equal(found.total,2);assert.equal(found.entries.length,1);assert.equal(found.searching,true);assert.equal(found.entries[0].type,"file");
  assert.equal(M.browse(files,"","not-found").total,0);
});
test("stale and malformed folders cannot escape the inventory",()=>{
  for(const s of ["../outside","scripts/../data","/etc","C:/Users","a\\b","notes/.hidden","a//b"])assert.equal(M.normalizeFolder(files,s),"");
  assert.equal(M.normalizeFolder(files,"notes/nested/removed"),"notes/nested");
  assert.equal(M.normalizeFolder(files,"notes/removed"),"notes");
});
test("resource state isolates projects and repairs removed note or folder references",()=>{
  const saved={rootKey:"A",tab:"graph",folder:"notes/nested",selectedNote:"notes/nested/A.md",localGraph:true};
  assert.deepEqual(M.restoreState(saved,"A",files),saved);
  assert.deepEqual(M.restoreState(saved,"B",files),{rootKey:"B",tab:"files",folder:"",selectedNote:"",localGraph:false});
  assert.equal(M.restoreState({...saved,tab:"untrusted"}, "A",files).tab,"files");
  const removed=M.restoreState(saved,"A",files.filter(f=>!f.id.includes("nested")));
  assert.equal(removed.folder,"notes");assert.equal(removed.selectedNote,"");assert.equal(removed.localGraph,false);
});
test("backlinks distinguish incoming, outgoing and unresolved wikilinks",()=>{
  const result=M.backlinks(graph,"notes/nested/A.md");
  assert.deepEqual(result.incoming.map(x=>x.title),["Start here"]);
  assert.deepEqual(result.outgoing.map(x=>x.title),["Readme"]);
  assert.deepEqual(result.unresolved,[{target:"missing",reason:"missing"}]);
});
test("compact graph local mode keeps real one-hop neighbours and edges",()=>{
  const g=M.graphSlice(graph,{selected:"notes/nested/A.md",local:true});
  assert.deepEqual(new Set(g.nodes.map(n=>n.id)),new Set(["notes/nested/A.md","README.md","notes/Start here.md"]));
  assert.equal(g.edges.length,2);assert.ok(!g.nodes.some(n=>n.title==="B"));
  const searched=M.graphSlice(graph,{query:"Readme"});
  assert.deepEqual(searched.nodes.map(n=>n.id),["README.md"]);assert.equal(searched.edges.length,0);
});
test("compact graph is bounded and retains a selected matching low-degree note",()=>{
  const nodes=Array.from({length:110},(_,i)=>({id:"n"+i+".md",title:"Note "+i,degree:110-i,unresolved:[]}));
  const g=M.graphSlice({nodes,edges:[]},{selected:"n109.md",limit:80});
  assert.equal(g.total,110);assert.equal(g.nodes.length,80);assert.ok(g.nodes.some(n=>n.id==="n109.md"));
});
test("graph layout produces deterministic finite positions within canvas",()=>{
  const a=M.layout(graph.nodes,graph.edges),b=M.layout(graph.nodes,graph.edges);
  assert.deepEqual(a,b);assert.equal(a.length,graph.nodes.length);
  for(const p of a){assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));assert.ok(p.x>=30&&p.x<=390&&p.y>=22&&p.y<=214);}
  assert.deepEqual(M.layout([],[]),[]);
});
test("actual project inventory powers the compact navigator and graph",async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),"potr-pane-"));t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const root=await initializeProject(parent,"demo"),inv=await scanWorkspace(root);
  assert.ok(M.browse(inv.files).entries.some(e=>e.type==="folder"&&e.id==="scripts"));
  assert.ok(M.browse(inv.files,"scripts").entries.some(e=>e.id==="scripts/analysis.R"));
  assert.ok(M.backlinks(inv.graph,"notes/Identification.md").incoming.some(n=>n.id==="notes/Start here.md"));
});
function mock(mode){
  const calls=[],all=[...new Set(["four-pane","resources","plots","restore"].flatMap(m=>plan(m).map(([id])=>id)))];
  return {calls,all,commands:{async getCommands(){return all;},async executeCommand(id,...args){calls.push([id,...args]);if(id===mode)throw Error("deliberate host error");}}};
}
test("four-pane command preserves real native views and swaps lower-right resources",async()=>{
  const m=mock(),controller=createLayoutController(m.commands,"Positron");
  assert.deepEqual(await controller.apply("four-pane"),{mode:"four-pane",completed:7});
  assert.deepEqual(m.calls,plan("four-pane"));assert.deepEqual(m.calls[4],[ids.move,{viewIds:[ids.plots],destinationId:ids.parking}]);
  assert.deepEqual(m.calls[5],[ids.move,{viewIds:[ids.resources],destinationId:ids.session}]);
  assert.ok(m.calls.every(([,args])=>!args?.viewIds?.includes(ids.variables)));
  m.calls.length=0;await controller.apply("plots");
  assert.deepEqual(m.calls,plan("plots"));assert.equal(m.calls[1][1].destinationId,ids.session);
  m.calls.length=0;await controller.apply("resources");assert.deepEqual(m.calls,plan("resources"));
  m.calls.length=0;await controller.apply("restore");assert.deepEqual(m.calls,[[ids.stacked]]);
});
test("layout fails before mutations when required command or host is unavailable",async()=>{
  const m=mock(),controller=createLayoutController(m.commands,"Positron");
  m.all.splice(m.all.indexOf(ids.move),1);
  await assert.rejects(controller.apply("four-pane"),/required layout commands/);assert.equal(m.calls.length,0);
  await assert.rejects(createLayoutController(m.commands,"Visual Studio Code").apply("four-pane"),/requires Positron/);
  assert.throws(()=>plan("unknown"),/Unknown/);
});
test("partial native layout failure reports recovery without claiming success",async()=>{
  const m=mock(ids.move),controller=createLayoutController(m.commands,"Positron");
  await assert.rejects(controller.apply("four-pane"),/stopped after 4 of 7 steps.*Restore Native Layout/);
  assert.equal(m.calls.length,5);m.calls.length=0;
  await controller.apply("restore");assert.deepEqual(m.calls,[[ids.stacked]]);
});
test("layout controller refuses concurrent swaps",async()=>{
  const m=mock();let release;const gate=new Promise(resolve=>{release=resolve;});
  m.commands.getCommands=async()=>{await gate;return m.all;};
  const controller=createLayoutController(m.commands,"Positron");
  const first=controller.apply("resources");
  await assert.rejects(controller.apply("plots"),/already in progress/);
  release();await first;assert.deepEqual(m.calls,plan("resources"));
});
test("resource view is packaged as a docked webview and main shortcut opens four panes",()=>{
  const manifest=require("../package.json"),c=manifest.contributes;
  assert.equal(c.views["potr-outputs"][0].type,"webview");
  assert.equal(c.viewsContainers.auxiliarybar[0].id,"potr-outputs");
  assert.equal(c.keybindings.find(k=>k.key==="ctrl+alt+p").command,"potr.openFourPane");
  assert.ok(c.commands.some(x=>x.command==="potr.restoreNativeLayout"));
  const js=require("node:fs").readFileSync(path.join(__dirname,"../media/resources.js"),"utf8");
  assert.ok(!js.includes("innerHTML"));assert.ok(js.includes("textContent"));
});
