"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const {buildAssetLinks}=require("./asset-links");
const limitsDefault=Object.freeze({files:5000,entries:20000,depth:16,notes:600,noteBytes:524288,totalNoteBytes:25165824});
const excluded=new Set(["node_modules","renv","venv","__pycache__"]);
const imageTypes=Object.freeze({".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",".webp":"image/webp"});
const kinds=Object.freeze({".r":"script",".py":"script",".ipynb":"notebook",".qmd":"manuscript",".rmd":"manuscript",".md":"note",".csv":"data",".tsv":"data",".parquet":"data",".feather":"data",".xlsx":"data",".rds":"data",".rdata":"data",".png":"figure",".jpg":"figure",".jpeg":"figure",".gif":"figure",".webp":"figure",".svg":"figure",".pdf":"document",".bib":"bibliography",".tex":"manuscript",".html":"document",".json":"metadata",".yaml":"metadata",".yml":"metadata"});
function hidden(s){return s.startsWith(".")||excluded.has(s)||/^(credentials|secrets)(\..*)?$/i.test(s);}
function kindOf(id){return kinds[path.posix.extname(id).toLowerCase()]||"file";}
function safeRelative(value){
  if(typeof value!=="string"||!value||value.length>4096||value.includes("\\")||value.includes("\0")||value.includes(":")||value.startsWith("/"))throw Error("Invalid project-relative path.");
  const parts=value.split("/");
  if(parts.some(p=>!p||p==="."||p===".."||hidden(p)))throw Error("Path outside visible project inventory.");
  return parts;
}
async function resolveFile(root,id){
  const parts=safeRelative(id),canonical=await fs.realpath(root);
  let current=canonical;
  for(let i=0;i<parts.length;i++){
    current=path.join(current,parts[i]);const stat=await fs.lstat(current);
    if(stat.isSymbolicLink()||(i<parts.length-1?!stat.isDirectory():!stat.isFile()))throw Error("Only ordinary files within the project may be opened.");
  }
  const real=await fs.realpath(current),rel=path.relative(canonical,real);
  if(!rel||rel===".."||rel.startsWith(".."+path.sep)||path.isAbsolute(rel))throw Error("File escapes workspace.");
  return real;
}
async function readPrefix(file,limit){
  const handle=await fs.open(file,"r");
  try{
    const stat=await handle.stat();if(!stat.isFile())throw Error("Not an ordinary file.");
    const buffer=Buffer.alloc(Math.min(limit+1,stat.size));let n=0;
    while(n<buffer.length){const r=await handle.read(buffer,n,buffer.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
    return {bytes:buffer.subarray(0,Math.min(n,limit)),truncated:stat.size>limit||n>limit};
  }finally{await handle.close();}
}
function wikiTargets(text){
  let fence=null;
  const lines=String(text).replace(/<!--[\s\S]*?-->/g,"").split(/\r?\n/).filter(line=>{
    const f=line.match(/^\s{0,3}(\x60{3,}|~{3,})/);
    if(f){if(!fence)fence={type:f[1][0],len:f[1].length};else if(f[1][0]===fence.type&&f[1].length>=fence.len)fence=null;return false;}
    return !fence;
  });
  const clean=lines.join("\n").replace(/(\x60+)[^\n]*?\1/g,"");
  return [...new Set([...clean.matchAll(/!?\[\[([^\]\n]+)\]\]/g)].map(m=>m[1].split("|")[0].split("#")[0].trim()).filter(t=>t&&!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)&&!t.includes("\\")))];
}
function buildGraph(notes){
  const norm=s=>s.normalize("NFC").toLowerCase().replace(/\.md$/i,""),full=new Map(),names=new Map();
  function add(map,key,id){const a=map.get(key)||[];a.push(id);map.set(key,a);}
  const nodes=notes.map(n=>({id:n.id,title:n.title,degree:0,backlinks:0,unresolved:[]}));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for(const n of nodes){add(full,norm(n.id),n.id);add(names,norm(path.posix.basename(n.id)),n.id);}
  const edges=[],seen=new Set();
  for(const note of notes)for(const target of wikiTargets(note.text)){
    const clean=target.replace(/^\/+/,""),near=path.posix.normalize(path.posix.join(path.posix.dirname(note.id),clean));
    const exact=full.get(norm(clean))||[],nearby=full.get(norm(near))||[];
    const matches=target.includes("/")?(exact.length?exact:nearby):(nearby.length?nearby:names.get(norm(clean))||[]);
    if(matches.length!==1){byId.get(note.id).unresolved.push({target,reason:matches.length?"ambiguous":"missing"});continue;}
    const to=matches[0],key=note.id+"\0"+to;if(to===note.id||seen.has(key))continue;
    seen.add(key);edges.push({from:note.id,to});byId.get(note.id).degree++;byId.get(to).degree++;byId.get(to).backlinks++;
  }
  return {nodes,edges,unresolved:nodes.reduce((s,n)=>s+n.unresolved.length,0)};
}
async function scanWorkspace(root,overrides={}){
  const limits={...limitsDefault,...overrides},canonical=await fs.realpath(root),files=[],notes=[],warnings=[];
  let visited=0,noteBytes=0,truncated=false,skippedNotes=0;
  async function walk(dir,relative="",depth=0){
    if(depth>limits.depth||files.length>=limits.files||visited>=limits.entries){truncated=true;return;}
    let entries;
    try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(error){warnings.push((relative||".")+": "+error.code);return;}
    entries.sort((a,b)=>a.name.localeCompare(b.name,"en"));
    for(const entry of entries){
      if(++visited>limits.entries||files.length>=limits.files){truncated=true;return;}
      if(hidden(entry.name)||entry.isSymbolicLink())continue;
      const id=relative?relative+"/"+entry.name:entry.name,absolute=path.join(dir,entry.name);
      try{safeRelative(id);}catch{continue;}
      let stat;try{stat=await fs.lstat(absolute);if(stat.isSymbolicLink())continue;}catch{continue;}
      if(stat.isDirectory()){await walk(absolute,id,depth+1);continue;}
      if(!stat.isFile())continue;
      const kind=kindOf(id);files.push({id,name:entry.name,kind,bytes:stat.size,modified:stat.mtime.toISOString()});
      if(kind!=="note"||/^(data|outputs|literature\/papers)\//i.test(id))continue;
      if(notes.length>=limits.notes||stat.size>limits.noteBytes||noteBytes+stat.size>limits.totalNoteBytes){skippedNotes++;continue;}
      try{
        const result=await readPrefix(await resolveFile(canonical,id),limits.noteBytes);
        if(result.truncated){skippedNotes++;continue;}
        const text=result.bytes.toString("utf8"),title=text.match(/^#\s+(.+?)\s*$/m)?.[1]||path.posix.basename(id).replace(/\.md$/i,"");
        noteBytes+=result.bytes.length;notes.push({id,title:title.slice(0,140),text});
      }catch{skippedNotes++;warnings.push(id+": note read failed");}
    }
  }
  await walk(canonical);
  if(truncated)warnings.push("Inventory is bounded: some files are not included. Native Explorer remains available.");
  if(skippedNotes)warnings.push(skippedNotes+" notes exceeded graph/read limits or were unreadable.");
  const counts={};for(const f of files)counts[f.kind]=(counts[f.kind]||0)+1;
  return {name:path.basename(canonical),files,graph:buildGraph(notes),assetLinks:buildAssetLinks(notes,files),counts,warnings:warnings.slice(0,12),truncated,skippedNotes};
}
function parseDelimited(text,delimiter=",",options={}){
  if(![",","\t"].includes(delimiter))throw Error("Unsupported delimiter.");
  const maxRows=options.maxRows||41,maxCols=options.maxCols||60,complete=options.complete!==false;
  text=String(text).replace(/^\uFEFF/,"");
  let rows=[],row=[],field="",quoted=false,afterQuote=false,colsTruncated=false,rowsTruncated=false,malformed=false;
  function pushField(){if(row.length<maxCols)row.push(field);else colsTruncated=true;field="";afterQuote=false;}
  function pushRow(){pushField();rows.push(row);row=[];}
  for(let i=0;i<text.length;i++){
    if(rows.length>=maxRows){rowsTruncated=true;break;}
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"'){quoted=false;afterQuote=true;}else field+=c;continue;}
    if(c==='"'&&!field&&!afterQuote){quoted=true;continue;}
    if(c===delimiter){pushField();continue;}
    if(c==="\n"||c==="\r"){if(c==="\r"&&text[i+1]==="\n")i++;pushRow();continue;}
    if(afterQuote)malformed=true;field+=c;
  }
  if(!rowsTruncated&&complete&&!quoted&&(field.length||row.length||afterQuote)&&rows.length<maxRows)pushRow();
  if(quoted&&complete)malformed=true;
  return {rows,colsTruncated,rowsTruncated:rowsTruncated||!complete,malformed};
}
async function previewTable(root,id){
  const ext=path.posix.extname(id).toLowerCase();
  if(![".csv",".tsv"].includes(ext))throw Error("Quick preview supports CSV/TSV; use the native IDE for other formats.");
  const {bytes,truncated}=await readPrefix(await resolveFile(root,id),262144);
  return {...parseDelimited(bytes.toString("utf8"),ext===".tsv"?"\t":",",{complete:!truncated}),id};
}
async function previewFigure(root,id){
  const type=imageTypes[path.posix.extname(id).toLowerCase()];
  if(!type)throw Error("Raster preview supports PNG, JPEG, GIF, WebP. Use the native editor for PDF/SVG.");
  const {bytes,truncated}=await readPrefix(await resolveFile(root,id),8388608);
  if(truncated)throw Error("Figure exceeds 8 MiB preview limit. Open it in the native editor.");
  const signature=type==="image/png"?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    type==="image/jpeg"?bytes[0]===255&&bytes[1]===216:type==="image/gif"?/^GIF8[79]a$/.test(bytes.subarray(0,6).toString("ascii")):
    bytes.subarray(0,4).toString("ascii")==="RIFF"&&bytes.subarray(8,12).toString("ascii")==="WEBP";
  if(!signature)throw Error("File signature does not match expected image format.");
  return {id,data:"data:"+type+";base64,"+bytes.toString("base64")};
}
async function createNote(root,slug){
  if(typeof slug!=="string"||!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug))throw Error("Invalid portable note name.");
  const canonical=await fs.realpath(root);let dir=canonical;
  try{const candidate=path.join(canonical,"notes"),stat=await fs.lstat(candidate);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error("Unsafe notes directory.");dir=candidate;}catch(error){if(error.code!=="ENOENT")throw error;}
  const file=path.join(dir,slug+".md");await fs.writeFile(file,"# "+slug+"\n\n## Notes\n\n## Related\n\n",{encoding:"utf8",flag:"wx"});return file;
}
module.exports={kindOf,wikiTargets,buildGraph,safeRelative,resolveFile,scanWorkspace,parseDelimited,previewTable,previewFigure,createNote};
