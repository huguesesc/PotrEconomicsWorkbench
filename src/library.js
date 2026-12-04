"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),http=require("node:http");
const {resolveFile}=require("./workspace"),{readBounded,projectDir,uniqueId}=require("./research");
function compact(value,limit=600){return typeof value==="string"?value.replace(/\s+/g," ").trim().slice(0,limit):"";}
function balanced(text,start,open,close){
  let depth=1,quoted=false,escaped=false;
  for(let i=start+1;i<text.length;i++){
    const c=text[i];if(escaped){escaped=false;continue;}if(c==="\\"){escaped=true;continue;}
    if(c==='"'&&(open==="("||depth===1)){quoted=!quoted;continue;}
    if(!quoted){if(c===open)depth++;else if(c===close&&--depth===0)return i;}
  }
  return -1;
}
function bibFields(body){
  const out={};let i=0;
  while(i<body.length){
    while(/[\s,]/.test(body[i]||"")&&i<body.length)i++;
    const m=body.slice(i).match(/^([a-z][a-z0-9_-]*)\s*=\s*/i);if(!m)break;
    i+=m[0].length;const key=m[1].toLowerCase();let value="",parts=0;
    do{
      while(/\s/.test(body[i]||"")&&i<body.length)i++;
      if(body[i]==="{"){
        // Nested BibTeX braces; preserve LaTeX rather than interpreting it.
        let depth=1,j=i+1,escape=false;
        for(;j<body.length&&depth;j++){const c=body[j];if(escape){escape=false;continue;}if(c==="\\"){escape=true;continue;}if(c==="{")depth++;else if(c==="}")depth--;}
        if(depth)return out;value+=body.slice(i+1,j-1);i=j;
      }else if(body[i]==='"'){
        let j=i+1,escaped=false,depth=0;
        for(;j<body.length;j++){const c=body[j];if(escaped){escaped=false;continue;}if(c==="\\"){escaped=true;continue;}if(c==="{")depth++;else if(c==="}")depth--;else if(c==='"'&&depth===0)break;}
        if(j>=body.length)return out;value+=body.slice(i+1,j);i=j+1;
      }else{const atom=body.slice(i).match(/^[^,\s#]+/);if(!atom)break;value+=atom[0];i+=atom[0].length;}
      parts++;while(/\s/.test(body[i]||"")&&i<body.length)i++;
      if(body[i]!=="#")break;
      i++;value+=" ";
    }while(parts<32&&i<body.length);
    out[key]=compact(value,1200);
    while(i<body.length&&body[i]!==",")i++;
  }
  return out;
}
function parseBibtex(text,{limit=500}={}){
  const items=[],warnings=[];let cursor=0;
  while(cursor<text.length&&items.length<limit){
    const re=/@([a-z]+)\s*([({])/ig;re.lastIndex=cursor;const m=re.exec(text);if(!m)break;
    const start=re.lastIndex-1,open=m[2],close=open==="{"?"}":")",end=balanced(text,start,open,close);
    if(end<0){warnings.push("Unclosed BibTeX entry near character "+start);break;}
    cursor=end+1;
    const type=m[1].toLowerCase();if(["comment","string","preamble"].includes(type))continue;
    const body=text.slice(start+1,end),comma=body.indexOf(",");
    if(comma<0){warnings.push("Entry missing a citation key or fields.");continue;}
    const key=body.slice(0,comma).trim();if(!key||key.length>300){warnings.push("Invalid citation key.");continue;}
    const fields=bibFields(body.slice(comma+1));
    items.push({key,type,title:fields.title||"",authors:fields.author||"",date:fields.year||fields.date||"",doi:fields.doi||"",url:fields.url||"",venue:fields.journal||fields.booktitle||fields.publisher||""});
  }
  if(items.length===limit)warnings.push("Bibliography preview limited to "+limit+" entries.");
  const keys=new Map();for(const item of items)keys.set(item.key,(keys.get(item.key)||0)+1);
  return {items:items.map(item=>({...item,duplicate:keys.get(item.key)>1})),warnings};
}
async function bibliography(root,id){
  if(!/\.bib$/i.test(id))throw Error("Choose a BibTeX bibliography.");
  const text=(await readBounded(await resolveFile(root,id),8*1024*1024)).toString("utf8");
  return {id,...parseBibtex(text),notice:"Metadata preview: BibTeX macros/crossrefs and LaTeX commands are not expanded. The original bibliography is authoritative."};
}
async function importBibtex(root,source){
  const stat=await fs.lstat(source);
  if(!stat.isFile()||stat.isSymbolicLink()||! /\.bib$/i.test(source))throw Error("Select an ordinary .bib export.");
  const data=await readBounded(source,8*1024*1024);
  const dir=await projectDir(root,["literature","imports"],{create:true}),file=path.join(dir,uniqueId("bib")+".bib");
  await fs.writeFile(file,data,{flag:"wx",mode:0o600});
  return file;
}
function zoteroItems(raw){
  if(!Array.isArray(raw))throw Error("Unexpected Zotero response format.");
  return raw.slice(0,100).map(row=>{
    const d=row?.data||{};
    const key=compact(row?.key||d.key,80);
    if(!key||["attachment","note","annotation"].includes(d.itemType))return null;
    const creators=Array.isArray(d.creators)?d.creators.slice(0,50).map(c=>compact(c.name||[c.firstName,c.lastName].filter(Boolean).join(" "),100)).filter(Boolean):[];
    return {key,type:compact(d.itemType,80),title:compact(d.title,600),authors:creators.join("; "),date:compact(d.date,100),doi:compact(d.DOI,250),url:compact(d.url,800),venue:compact(d.publicationTitle||d.bookTitle||d.publisher,300),citationKey:compact(d.citationKey,200)};
  }).filter(Boolean);
}
function localZotero({query="",start=0}={},requester=http.get){
  if(typeof query!=="string"||query.length>200||!Number.isSafeInteger(start)||start<0||start>1000000)throw Error("Invalid Zotero page/search.");
  const params=new URLSearchParams({limit:"100",start:String(start),format:"json"});
  if(query.trim())params.set("q",query.trim());
  return new Promise((resolve,reject)=>{
    // Fixed loopback endpoint. No redirects, proxy, authentication, browser Origin or writes.
    const request=requester({hostname:"127.0.0.1",port:23119,path:"/api/users/0/items/top?"+params.toString(),headers:{"Zotero-API-Version":"3","User-Agent":"Potr-local-research/0.3","Accept":"application/json"}},response=>{
      if(response.statusCode!==200){response.resume();reject(Error(response.statusCode===403?"Enable Zotero's local API in Settings → Advanced.":"Zotero local API returned HTTP "+response.statusCode));return;}
      const chunks=[];let size=0;
      response.on("data",chunk=>{size+=chunk.length;if(size>8*1024*1024){request.destroy(Error("Zotero page exceeded 8 MiB."));return;}chunks.push(chunk);});
      response.on("error",reject);
      response.on("end",()=>{try{const raw=JSON.parse(Buffer.concat(chunks).toString("utf8"));const total=Number(response.headers["total-results"]);resolve({items:zoteroItems(raw),start,query,rawCount:raw.length,total:Number.isSafeInteger(total)&&total>=0?total:null,hasNext:raw.length===100});}catch(e){reject(e);}});
    });
    request.setTimeout(8000,()=>request.destroy(Error("Zotero local API timed out.")));
    request.on("error",e=>reject(Error("Zotero connection: "+e.message)));
  });
}
async function snapshotZotero(root,items){
  if(!Array.isArray(items)||!items.length||items.length>100)throw Error("Choose at most 100 returned Zotero items.");
  const dir=await projectDir(root,["literature","imports"],{create:true}),file=path.join(dir,uniqueId("zotero")+".json");
  // Metadata only; not a fabricated BibTeX export or a citation key assignment.
  const snapshot={schemaVersion:1,source:"Zotero local API",captured:new Date().toISOString(),items:items.map(i=>Object.fromEntries(["key","type","title","authors","date","doi","url","venue","citationKey"].map(k=>[k,compact(i[k],3000)])))};
  await fs.writeFile(file,JSON.stringify(snapshot,null,2)+"\n",{flag:"wx",encoding:"utf8",mode:0o600});return file;
}
module.exports={parseBibtex,bibliography,importBibtex,zoteroItems,localZotero,snapshotZotero};
