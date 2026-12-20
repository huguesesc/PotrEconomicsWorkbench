"use strict";
const path=require("node:path"),fs=require("node:fs/promises"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const {resolveFile}=require("./workspace"),{projectDir}=require("./research");
const exec=promisify(execFile), MAX_BYTES=2*1024**3;
const kitFiles=Object.freeze(["potr_estimates.py","potr_estimates.R"]);
async function profileDataset(root,id){
  if(typeof id!=="string"||!/\.(csv|tsv|parquet)$/i.test(id))throw Error("DuckDB profile supports CSV, TSV and Parquet.");
  const file=await resolveFile(root,id);
  if(/[*?\[\]]/.test(file)||(await fs.stat(file)).size>MAX_BYTES)throw Error("Unsupported filename or dataset exceeds 2 GiB profile limit.");
  const python=process.platform==="win32"?"python":"python3";
  let stdout;
  try{({stdout}=await exec(python,["-I","-B",path.join(__dirname,"science","duckdb_profile.py"),file],{cwd:await fs.realpath(root),timeout:30000,maxBuffer:2*1024*1024,windowsHide:true,shell:false}));}
  catch(e){
    let message;try{message=JSON.parse(e.stdout||"{}").error;}catch{}
    throw Error(typeof message==="string"?message.slice(0,400):e.code==="ENOENT"?"Python not found on PATH. Install DuckDB in that local environment.":"Dataset profile failed or timed out (30 seconds).");
  }
  const p=JSON.parse(stdout);
  if(p.schemaVersion!==1||p.engine!=="DuckDB"||!Number.isInteger(p.rows)||p.rows<0||p.rows>10000||!Array.isArray(p.columns)||p.columns.length>40)throw Error("Unexpected profile response.");
  return {...p,id};
}
async function installScientificKit(root,{samplePreview=false}={}){
  const dir=await projectDir(root,["scripts","potr-tools"],{create:true}),results=[];
  for(const name of samplePreview?[...kitFiles,"potr_sample_preview.py"]:kitFiles){
    const target=path.join(dir,name),content=await fs.readFile(path.join(__dirname,"science",name));
    try{await fs.writeFile(target,content,{flag:"wx",mode:0o600});results.push({id:"scripts/potr-tools/"+name,status:"created"});}
    catch(e){if(e.code!=="EEXIST")throw e;results.push({id:"scripts/potr-tools/"+name,status:"preserved-existing"});}
  }
  return results;
}
module.exports={profileDataset,installScientificKit};
