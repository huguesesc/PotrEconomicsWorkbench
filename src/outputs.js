"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const {safeRelative}=require("./workspace");
const MAX_OUTPUTS=20,MAX_BYTES=256*1024*1024;
function validateOutputs(values=[],inputs=[]){
  if(!Array.isArray(values)||values.length>MAX_OUTPUTS)throw Error("Declare at most "+MAX_OUTPUTS+" output files.");
  const seen=new Set(inputs.map(s=>s.toLowerCase()));
  for(const id of values){
    const parts=safeRelative(id);
    if(parts[0]!=="outputs"||parts.length<2||parts.some(p=>/[<>:"|?*\x00-\x1f]/.test(p)||/[. ]$/.test(p)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))throw Error("Declare portable file paths under outputs/ only.");
    const key=id.toLowerCase();if(seen.has(key))throw Error("Duplicate output or overlap with a declared input: "+id);seen.add(key);
  }
  for(const a of values)for(const b of values)if(a!==b&&b.toLowerCase().startsWith(a.toLowerCase()+"/"))throw Error("Output declarations must be files, not nested file/directory conflicts.");
  return [...values];
}
function expandOutputs(values,runId,inputs=[]){
  if(!/^run-[0-9TZ]+-[0-9a-f]{12}$/.test(runId))throw Error("Invalid run ID for output expansion.");
  const declarations=validateOutputs(values,inputs);
  const expanded=declarations.map(id=>id.split("/").map(part=>{if(part==="{run_id}")return runId;if(part.includes("{run_id}"))throw Error("Use {run_id} as a complete path component.");return part;}).join("/"));
  return validateOutputs(expanded,inputs);
}
async function capture(root,id,hash){
  const parts=safeRelative(id);
  try{
    let current=await fs.realpath(root);
    for(let i=0;i<parts.length;i++){
      current=path.join(current,parts[i]);const stat=await fs.lstat(current);
      if(stat.isSymbolicLink()||(i===parts.length-1?!stat.isFile():!stat.isDirectory()))throw Error("Output path is not an ordinary project file or parent directory.");
      if(i===parts.length-1&&stat.size>MAX_BYTES)throw Error("Output exceeds 256 MiB hash limit.");
    }
    const result=await hash(root,id,MAX_BYTES);
    return {id,status:"present",bytes:result.bytes,sha256:result.sha256};
  }catch(e){return {id,status:e.code==="ENOENT"?"missing":"unreadable",reason:e.code==="ENOENT"?"Not found":String(e.message).slice(0,240)};}
}
async function captureOutputs(root,ids,hash){
  const result=[];for(const id of ids)result.push(await capture(root,id,hash));return result;
}
function change(before,after){
  if(before.status==="unreadable"||after.status==="unreadable")return "unreadable";
  if(after.status==="missing")return before.status==="present"?"removed":"missing";
  if(before.status==="missing")return "produced";
  return before.sha256===after.sha256&&before.bytes===after.bytes?"unchanged":"changed";
}
function compareCaptured(before,after){
  if(before.length!==after.length||before.some((b,i)=>b.id!==after[i].id))throw Error("Output capture paths differ.");
  return before.map((b,i)=>({id:b.id,before:b,after:after[i],change:change(b,after[i])}));
}
function validCapture(c,id){
  if(!c||c.id!==id||!["present","missing","unreadable"].includes(c.status))throw Error("Invalid recorded output state.");
  if(c.status==="present"&&(!/^[a-f0-9]{64}$/.test(c.sha256)||!Number.isSafeInteger(c.bytes)||c.bytes<0||c.bytes>MAX_BYTES))throw Error("Invalid recorded output fingerprint.");
}
async function verifyOutputs(root,record,hash){
  const {start,finish}=record;
  const ids=validateOutputs(start.outputs??[],start.inputs.map(x=>x.id));
  const notice="Compares current declared output bytes with post-process observations. No output contents are preserved; an unchanged file may predate the run. Does not establish scientific validity or exclusive authorship.";
  if(!ids.length)return {id:start.id,available:false,reason:"No outputs declared for this run.",allMatch:false,items:[],notice};
  if(!finish||!Array.isArray(finish.outputs))return {id:start.id,available:false,reason:"No completed output capture is available.",allMatch:false,items:[],notice};
  if(!Array.isArray(start.outputBefore)||start.outputBefore.length!==ids.length||finish.outputs.length!==ids.length)throw Error("Invalid output ledger length.");
  for(let i=0;i<ids.length;i++){
    const r=finish.outputs[i];
    validCapture(start.outputBefore[i],ids[i]);if(!r||r.id!==ids[i])throw Error("Invalid output ledger path.");
    validCapture(r.before,ids[i]);validCapture(r.after,ids[i]);
    const b=start.outputBefore[i];
    if(b.status!==r.before.status||b.sha256!==r.before.sha256||b.bytes!==r.before.bytes||r.change!==change(r.before,r.after))throw Error("Inconsistent output ledger.");
  }
  const current=await captureOutputs(root,ids,hash);
  const items=finish.outputs.map((r,i)=>{
    const c=current[i],expected=r.after;
    const status=expected.status!=="present"?"not-recorded":c.status!=="present"?c.status:c.sha256===expected.sha256&&c.bytes===expected.bytes?"match":"changed";
    return {id:r.id,change:r.change,expected,current:c,status};
  });
  return {id:start.id,available:true,allMatch:items.every(x=>x.status==="match"),items,notice};
}
module.exports={MAX_OUTPUTS,MAX_BYTES,validateOutputs,expandOutputs,captureOutputs,compareCaptured,verifyOutputs};
