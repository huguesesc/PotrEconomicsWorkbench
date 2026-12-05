"use strict";
const path=require("node:path").posix;
// Explicit links only; not inferred dependencies or proof of execution.
function cleanMarkdown(text){
  let fence=null;
  return String(text).replace(/<!--[\s\S]*?-->/g,"").split(/\r?\n/).filter(line=>{
    const f=line.match(/^\s{0,3}(\x60{3,}|~{3,})/);
    if(f){if(!fence)fence={type:f[1][0],len:f[1].length};else if(f[1][0]===fence.type&&f[1].length>=fence.len)fence=null;return false;}
    return !fence;
  }).join("\n").replace(/(\x60+)[^\n]*?\1/g,"");
}
function targets(text){
  const clean=cleanMarkdown(text),result=[];
  // Basic inline links/embeds only. Reference-style links, nested brackets and complex
  // Markdown URL syntax are deliberately not parsed.
  for(const m of clean.matchAll(/!?\[\[([^\]\n]+)\]\]/g)){
    const target=m[1].split("|")[0].split("#")[0].trim();
    if(target)result.push({syntax:"wiki",target});
  }
  for(const m of clean.matchAll(/!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s()]+))(?:\s+["'][^"' \n]*(?: [^"'\n]*)?["'])?\s*\)/g)){
    const raw=(m[1]||m[2]||"").split("#")[0];
    if(!raw)continue;
    let target;try{target=decodeURIComponent(raw);}catch{continue;}
    result.push({syntax:"markdown",target});
  }
  return result.filter(t=>t.target.length<=4096&&!/[\0\r\n\\]/.test(t.target)&&!t.target.startsWith("//")&&!/^[a-z][a-z0-9+.-]*:/i.test(t.target));
}
function buildAssetLinks(notes,files,{limit=12000}={}){
  const exact=new Map(files.map(f=>[f.id,f])),byBase=new Map(),edges=[],unresolved=[],seen=new Set();
  for(const f of files){const name=path.basename(f.id);const a=byBase.get(name)||[];a.push(f.id);byBase.set(name,a);}
  let truncated=false;
  outer:for(const note of notes){
    // Notes are already bounded by scanWorkspace. Limit edge and problem count too.
    for(const {syntax,target} of targets(note.text)){
      if(edges.length+unresolved.length>=limit){truncated=true;break outer;}
      const relative=path.normalize(path.join(path.dirname(note.id),target)),root=path.normalize(target.replace(/^\/+/,""));
      let matches=[];
      if(syntax==="markdown"){
        const candidate=target.startsWith("/")?root:relative;
        if(exact.has(candidate))matches=[candidate];
      }else{
        // Non-note wikilinks must explicitly include a filename extension. The
        // existing Markdown note graph handles extensionless names and ambiguity.
        if(!path.extname(target)||/\.md$/i.test(target))continue;
        if(target.startsWith("/"))matches=exact.has(root)?[root]:[];
        else if(target.includes("/"))matches=exact.has(root)?[root]:exact.has(relative)?[relative]:[];
        else matches=exact.has(relative)?[relative]:byBase.get(target)||[];
      }
      const key=note.id+"\0"+syntax+"\0"+target;
      if(seen.has(key))continue;seen.add(key);
      if(matches.length!==1){
        unresolved.push({from:note.id,target,syntax,reason:matches.length?"ambiguous":"missing-or-excluded"});continue;
      }
      const to=matches[0];if(to!==note.id)edges.push({from:note.id,to,syntax});
    }
  }
  return {edges,unresolved,truncated};
}
function linkedAssets(inventory,id){
  const file=inventory.files.find(f=>f.id===id);if(!file)return null;
  const byId=new Map(inventory.files.map(f=>[f.id,f])),incoming=new Map(),outgoing=new Map();
  function link(map,other,syntax){const f=byId.get(other);if(!f)return;const prior=map.get(other)||{id:f.id,name:f.name,kind:f.kind,via:[]};if(!prior.via.includes(syntax))prior.via.push(syntax);map.set(other,prior);}
  for(const e of [...(inventory.graph?.edges||[]).map(e=>({...e,syntax:"wiki"})),...(inventory.assetLinks?.edges||[])]){
    if(e.from===id)link(outgoing,e.to,e.syntax);
    if(e.to===id)link(incoming,e.from,e.syntax);
  }
  const sort=map=>[...map.values()].sort((a,b)=>a.id.localeCompare(b.id));
  return {file,incoming:sort(incoming),outgoing:sort(outgoing),unresolved:(inventory.assetLinks?.unresolved||[]).filter(e=>e.from===id),notice:"Explicit saved Markdown references only; not a dependency trace or evidence that code used a dataset."};
}
function markdownLink(from,to){
  if(typeof from!=="string"||typeof to!=="string"||!from||!to||[from,to].some(s=>s.startsWith("/")||s.includes("\\")||s.includes("\0")||s.split("/").some(p=>!p||p===".."||p===".")))throw Error("Choose indexed project files.");
  const relative=path.relative(path.dirname(from),to)||path.basename(to);
  const encoded=relative.split("/").map(s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16).toUpperCase())).join("/");
  const label=path.basename(to).replace(/([\\[\]])/g,"\\$1").replace(/[\r\n]/g," ");
  return "["+label+"]("+encoded+")";
}
module.exports={targets,buildAssetLinks,linkedAssets,markdownLink};
