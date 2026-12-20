"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto");
const {resolveFile,safeRelative,parseDelimited}=require("./workspace");
const MAX_TEXT=8*1024*1024;
async function readBounded(file,limit=MAX_TEXT){
  const handle=await fs.open(file,"r");
  try{
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size>limit)throw Error("File exceeds the "+limit+" byte metadata limit or is not a regular file.");
    const buffer=Buffer.alloc(stat.size+1);let offset=0;
    while(offset<buffer.length){const r=await handle.read(buffer,offset,buffer.length-offset,offset);if(!r.bytesRead)break;offset+=r.bytesRead;}
    if(offset!==stat.size)throw Error("File changed during read; retry.");
    return buffer.subarray(0,offset);
  }finally{await handle.close();}
}
async function projectDir(root,parts,{create=false}={}){
  let current=await fs.realpath(root);
  for(const part of parts){
    // Internal directory names are supplied by code, never external messages.
    if(!/^[a-zA-Z0-9._-]+$/.test(part)||part==="."||part==="..")throw Error("Invalid project directory component.");
    current=path.join(current,part);
    if(create)try{await fs.mkdir(current);}catch(e){if(e.code!=="EEXIST")throw e;}
    const stat=await fs.lstat(current);
    if(!stat.isDirectory()||stat.isSymbolicLink())throw Error("Refusing non-directory or linked directory: "+part);
  }
  return current;
}
function uniqueId(prefix="run"){return prefix+"-"+new Date().toISOString().replace(/[-:.]/g,"")+"-"+crypto.randomBytes(6).toString("hex");}
function parseExperiment(text,id){
  const front=String(text).match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1]||"";
  const fields={};for(const line of front.split(/\r?\n/)){
    const m=line.match(/^(kind|id|status|created):\s*([^\r\n]+)\s*$/);
    if(m)fields[m[1]]=m[2].trim().replace(/^(["'])(.*)\1$/,"$2");
  }
  const inFolder=/^notes\/experiments\/[^/]+\.md$/i.test(id);
  if(fields.kind!=="experiment"&&!inFolder)return null;
  const title=String(text).match(/^#\s+(.+?)\s*$/m)?.[1]||path.posix.basename(id,".md");
  const statuses=["proposed","in-progress","review","validated","rejected","archived"];
  return {id,title:title.slice(0,200),status:statuses.includes(fields.status)?fields.status:"unclassified",created:/^\d{4}-\d{2}-\d{2}$/.test(fields.created||"")?fields.created:null};
}
async function listExperiments(root,inventory){
  const candidates=inventory.files.filter(f=>f.kind==="note"&&!/^(data|outputs|literature\/papers)\//i.test(f.id));
  const results=[],warnings=[];
  // Prioritize generated experiment notes. Do not silently claim full inventory coverage.
  candidates.sort((a,b)=>Number(!a.id.startsWith("notes/experiments/"))-Number(!b.id.startsWith("notes/experiments/"))||a.id.localeCompare(b.id));
  const max=600;let bytes=0;
  for(const f of candidates.slice(0,max)){
    if(f.bytes>524288||bytes+f.bytes>24*1024*1024){if(f.id.startsWith("notes/experiments/"))warnings.push("Skipped large experiment "+f.id);continue;}
    try{const data=await readBounded(await resolveFile(root,f.id),524288);bytes+=data.length;const e=parseExperiment(data.toString("utf8"),f.id);if(e)results.push(e);}
    catch{if(f.id.startsWith("notes/experiments/"))warnings.push("Could not read "+f.id);}
  }
  if(candidates.length>max)warnings.push("Experiment scan limited to 600 notes.");
  return {items:results.sort((a,b)=>(b.created||"").localeCompare(a.created||"")||a.title.localeCompare(b.title)),warnings};
}
async function handoff(root,{experiment,runId,goal}={}){
  if(typeof goal!=="string"||!goal.trim()||goal.length>4000)throw Error("Enter a nonempty handoff objective (up to 4000 characters).");
  if(experiment){
    safeRelative(experiment);
    if(!/\.md$/i.test(experiment))throw Error("Experiment must be Markdown.");
    const parsed=parseExperiment((await readBounded(await resolveFile(root,experiment),524288)).toString("utf8"),experiment);
    if(!parsed)throw Error("Selected file is not an experiment note.");
  }
  if(runId&&!/^run-[0-9TZ]+-[0-9a-f]{12}$/.test(runId))throw Error("Invalid run ID.");
  const dir=await projectDir(root,["notes","handoffs"],{create:true});
  const file=path.join(dir,uniqueId("handoff")+".md");
  const lines=["---","kind: agent-handoff","status: proposed","created: "+new Date().toISOString(),"---","","# Research handoff","","## Objective",goal.trim(),"","## Context and evidence","- Read AGENTS.md if present; honor data-sharing and review boundaries."];
  if(experiment)lines.push("- Experiment: "+experiment.replace(/[\r\n]/g," ")+"\n- Open that note locally and verify its current assumptions.");
  if(runId)lines.push("- Run record: .potr/runs/"+runId+"/start.json and finish.json (if available). Review local logs only if authorized.");
  lines.push("","## Instructions","- Do not silently change the estimand, sample, specification or raw inputs.","- Record assumptions, evidence, data/code versions, results and limitations.","- Do not transmit restricted data or credentials to a provider without explicit approval.","","## Agent response / proposed changes","","## Independent review","","## Human decision","");
  await fs.writeFile(file,lines.join("\n"),{flag:"wx",encoding:"utf8"});
  return file;
}
function number(value,label){
  const s=String(value??"").trim();
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)||!Number.isFinite(Number(s)))throw Error("Invalid numeric "+label+": "+s.slice(0,50));
  return Number(s);
}
function parseEstimates(text){
  const parsed=parseDelimited(text,",",{maxRows:1001,maxCols:32});
  if(parsed.malformed||parsed.rowsTruncated||parsed.colsTruncated)throw Error("Estimate table exceeds limits or contains malformed CSV; use at most 1000 estimates and 32 fields.");
  const [header,...data]=parsed.rows;
  if(!header||!data.length)throw Error("Estimate CSV requires a header and at least one estimate.");
  const names=header.map(x=>x.trim().toLowerCase());
  if(new Set(names).size!==names.length)throw Error("Duplicate estimate column.");
  for(const required of ["term","estimate","std_error"])if(!names.includes(required))throw Error("Missing required estimate column: "+required);
  if(names.includes("ci_lower")!==names.includes("ci_upper"))throw Error("Both confidence interval bounds are required together.");
  const rows=[],seen=new Set(),declaredIntercepts=new Set();
  for(const row of data){
    if(row.length===1&&row[0].trim()==="")continue;
    if(row.length!==names.length)throw Error("Estimate row does not match header width.");
    const r=Object.fromEntries(names.map((n,i)=>[n,row[i].trim()]));
    const term=r.term;if(!term||term.length>300)throw Error("Missing or oversized term.");
    const model=(r.model||"model").slice(0,200),key=model+"\0"+term;
    if(seen.has(key))throw Error("Duplicate model/term in estimate file: "+model+" / "+term);
    seen.add(key);
    const estimate=number(r.estimate,"estimate"),stdError=number(r.std_error,"standard error");
    if(stdError<0)throw Error("Negative standard error.");
    const item={term,model,estimate,stdError};
    if(r.potr_term_role){
      if(r.potr_term_role!=="intercept")throw Error("Unknown potr_term_role; use blank or intercept.");
      if(declaredIntercepts.has(model))throw Error("Multiple declared intercepts for model: "+model);
      declaredIntercepts.add(model);item.termRole="intercept";
    }
    if(r.ci_lower||r.ci_upper){item.ciLower=number(r.ci_lower,"CI lower");item.ciUpper=number(r.ci_upper,"CI upper");if(item.ciLower>item.ciUpper)throw Error("Reversed confidence interval.");}
    if(r.nobs){item.nobs=number(r.nobs,"nobs");if(!Number.isSafeInteger(item.nobs)||item.nobs<1)throw Error("nobs must be a positive integer.");}
    for(const field of ["specification","sample","estimand","inference","ci_level"]){if(r[field])item[field]=r[field].slice(0,500);}
    rows.push(item);
  }
  if(!rows.length)throw Error("No nonempty estimates.");
  return rows;
}
async function compareEstimates(root,ids){
  if(!Array.isArray(ids)||ids.length<1||ids.length>4||new Set(ids).size!==ids.length)throw Error("Choose one to four distinct estimate CSV files.");
  const results=[];
  for(const id of ids){
    if(!/\.csv$/i.test(id))throw Error("Estimate comparison requires CSV files.");
    const data=await readBounded(await resolveFile(root,id),2*1024*1024);
    results.push({id,rows:parseEstimates(data.toString("utf8"))});
  }
  return {files:results,notice:"Descriptive comparison only. Estimates, samples, estimands, units, confidence levels and inference methods must be checked before interpreting differences. No confidence intervals are synthesized."};
}
async function dependencyFiles(root,inventory){
  const recognized=new Set(["renv.lock","uv.lock","poetry.lock","pipfile.lock","requirements.txt","environment.yml","environment.yaml","pyproject.toml","description","_quarto.yml","_quarto.yaml"]);
  return inventory.files.filter(f=>recognized.has(path.posix.basename(f.id).toLowerCase())).map(f=>({id:f.id,bytes:f.bytes,modified:f.modified}));
}
module.exports={readBounded,projectDir,uniqueId,parseExperiment,listExperiments,handoff,parseEstimates,compareEstimates,dependencyFiles};
