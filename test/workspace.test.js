"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {initializeProject}=require("../src/project");
const {wikiTargets,buildGraph,safeRelative,resolveFile,scanWorkspace,parseDelimited,previewTable,previewFigure,createNote}=require("../src/workspace");
async function scratch(t){const r=await fs.mkdtemp(path.join(os.tmpdir(),"potr-workspace-"));t.after(()=>fs.rm(r,{recursive:true,force:true}));return r;}
test("Obsidian aliases, headings, embeds and ignored code",()=>{
  assert.deepEqual(wikiTargets("[[One|Alias]] [[Two#Heading]] ![[Folder/Three.md]] [[One]]\n\x60[[inline]]\x60\n\x60\x60\x60md\n[[fenced]]\n\x60\x60\x60\n<!-- [[comment]] -->"),["One","Two","Folder/Three.md"]);
});
test("graph resolves explicit paths and local notes, preserves ambiguity",()=>{
  const graph=buildGraph([{id:"notes/A.md",title:"A",text:"[[B]] [[Elsewhere/B]] [[Missing]] [[A]] [[B]]"},{id:"notes/B.md",title:"B",text:"[[A]]"},{id:"Elsewhere/B.md",title:"Other B",text:""},{id:"D.md",title:"D",text:"[[B]]"}]);
  assert.deepEqual(graph.edges,[{from:"notes/A.md",to:"notes/B.md"},{from:"notes/A.md",to:"Elsewhere/B.md"},{from:"notes/B.md",to:"notes/A.md"}]);assert.equal(graph.nodes.find(n=>n.id==="notes/B.md").backlinks,1);
  assert.deepEqual(graph.nodes.find(n=>n.id==="D.md").unresolved,[{target:"B",reason:"ambiguous"}]);assert.equal(graph.unresolved,2);
});
test("real generated project inventory and graph",async t=>{
  const root=await initializeProject(await scratch(t),"demo"),data=await scanWorkspace(root);
  assert.equal(data.name,"demo");assert.ok(data.files.some(f=>f.id==="scripts/analysis.R"&&f.kind==="script"));
  assert.ok(data.graph.edges.some(e=>e.from==="notes/Start here.md"&&e.to==="notes/Identification.md"));assert.ok(data.counts.data>=1);assert.equal(data.truncated,false);
});
test("bounded inventory excludes hidden and dependency folders",async t=>{
  const root=await scratch(t);await fs.mkdir(path.join(root,"node_modules"));
  await fs.writeFile(path.join(root,"node_modules","leak.md"),"secret");await fs.writeFile(path.join(root,".env"),"secret");
  for(let i=0;i<4;i++)await fs.writeFile(path.join(root,i+".md"),"# "+i);
  const result=await scanWorkspace(root,{files:2});assert.equal(result.files.length,2);assert.equal(result.truncated,true);assert.ok(result.warnings.length);assert.ok(result.files.every(f=>!f.id.includes("node_modules")&&!f.id.startsWith(".")));
});
test("raw data Markdown and oversized notes excluded from graph",async t=>{
  const root=await initializeProject(await scratch(t),"demo");
  await fs.writeFile(path.join(root,"data","raw","private.md"),"[[Private]]");await fs.writeFile(path.join(root,"notes","large.md"),"x".repeat(700));
  const result=await scanWorkspace(root,{noteBytes:500});assert.ok(result.files.some(f=>f.id==="data/raw/private.md"));assert.ok(!result.graph.nodes.some(n=>n.id==="data/raw/private.md"||n.id==="notes/large.md"));assert.ok(result.skippedNotes>=1);
});
test("reject path traversal, absolute paths and hidden files",()=>{
  for(const bad of ["../secret","a/../secret","/etc/passwd","C:/secret","a\\b","a//b",".env","a/.git/x","a:stream",""])assert.throws(()=>safeRelative(bad),undefined,bad);
  assert.deepEqual(safeRelative("notes/Start here.md"),["notes","Start here.md"]);
});
test("resolver and index exclude symlinked directories",async t=>{
  const parent=await scratch(t),root=await fs.mkdtemp(path.join(parent,"root-")),outside=await fs.mkdtemp(path.join(parent,"other-"));
  await fs.writeFile(path.join(outside,"secret.md"),"secret");await fs.symlink(outside,path.join(root,"linked"),"junction");await assert.rejects(resolveFile(root,"linked/secret.md"));assert.equal((await scanWorkspace(root)).files.length,0);
});
test("CSV handles escaped quotes, CRLF, embedded newlines and BOM",()=>{
  const data=parseDelimited('\uFEFFa,b\r\n"one, two","line\nline"\r\n"say ""yes""",7',",");
  assert.deepEqual(data.rows,[["a","b"],["one, two","line\nline"],['say "yes"',"7"]]);assert.equal(data.malformed,false);
});
test("bounded previews drop incomplete rows and limit columns",()=>{
  const a=parseDelimited("a,b,c\n1,2,3\n4,5,6\n",",",{maxRows:2,maxCols:2});
  assert.deepEqual(a.rows,[["a","b"],["1","2"]]);assert.equal(a.colsTruncated,true);assert.equal(a.rowsTruncated,true);
  assert.deepEqual(parseDelimited("a,b\n1,2\n3,",",",{complete:false}).rows,[["a","b"],["1","2"]]);
  assert.deepEqual(parseDelimited("a\tb\nx\ty","\t").rows,[["a","b"],["x","y"]]);
});
test("data preview reads actual synthetic data",async t=>{
  const root=await initializeProject(await scratch(t),"demo"),preview=await previewTable(root,"data/example.csv");
  assert.deepEqual(preview.rows[0],["x","y"]);assert.deepEqual(preview.rows[1],["1","3"]);await assert.rejects(previewTable(root,"notes/Start here.md"));
});
test("figure preview verifies raster signature and refuses SVG",async t=>{
  const root=await scratch(t);
  await fs.writeFile(path.join(root,"test.png"),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDsQAAAAASUVORK5CYII=","base64"));
  assert.match((await previewFigure(root,"test.png")).data,/^data:image\/png;base64,/);
  await fs.writeFile(path.join(root,"fake.png"),"<svg></svg>");await assert.rejects(previewFigure(root,"fake.png"),/signature/);
  await fs.writeFile(path.join(root,"unsafe.svg"),"<svg></svg>");await assert.rejects(previewFigure(root,"unsafe.svg"),/Raster preview/);
});
test("new Markdown notes never overwrite existing files",async t=>{
  const root=await initializeProject(await scratch(t),"demo"),file=await createNote(root,"new-note");
  assert.equal(path.basename(path.dirname(file)),"notes");await fs.writeFile(file,"human edits");await assert.rejects(createNote(root,"new-note"),{code:"EEXIST"});
  assert.equal(await fs.readFile(file,"utf8"),"human edits");const vault=await scratch(t);assert.equal(path.dirname(await createNote(vault,"existing-vault-note")),await fs.realpath(vault));
});
