"use strict";
const fs=require("node:fs"),fsp=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto");
const {spawn,execFile}=require("node:child_process"),{promisify}=require("node:util");
const {resolveFile}=require("./workspace"),{projectDir,uniqueId,readBounded,parseExperiment}=require("./research");
const {acquireLock,releaseLock,inspectLock}=require("./run-lock");
const outputs=require("./outputs");
const exec=promisify(execFile), active=new Map(), reserved=new Set();
const LOG_LIMIT=2*1024*1024;
const runIdPattern=/^run-[0-9TZ]+-[0-9a-f]{12}$/;
function commandFor(id,platform=process.platform){
  const ext=path.posix.extname(id).toLowerCase();
  if(ext===".r")return {tool:"R",command:"Rscript",prefix:[]};
  if(ext===".py")return {tool:"Python",command:platform==="win32"?"python":"python3",prefix:[]};
  if(ext===".qmd")return {tool:"Quarto",command:"quarto",prefix:["render"]};
  if(ext===".tex")return {tool:"LaTeX",command:"latexmk",prefix:["-pdf","-interaction=nonstopmode","-halt-on-error"]};
  throw Error("Tracked runs support .R, .py, .qmd and .tex files.");
}
async function probe(command,args,cwd){
  try{const {stdout,stderr}=await exec(command,args,{cwd,timeout:8000,maxBuffer:65536,windowsHide:true,shell:false});return {available:true,value:(stdout||stderr||"").trim().slice(0,500)};}
  catch(e){return {available:false,value:e.code==="ENOENT"?"Not found on PATH":"Probe failed ("+String(e.code||"error").slice(0,80)+")"};}
}
async function toolVersions(root){
  const tools=[["R","Rscript",["--version"]],["Python",process.platform==="win32"?"python":"python3",["--version"]],["Quarto","quarto",["--version"]],["LaTeX","latexmk",["-v"]],["Git","git",["--version"]],["uv","uv",["--version"]]];
  return Promise.all(tools.map(async ([name,command,args])=>({name,command,...await probe(command,args,root)})));
}
async function gitState(root){
  const commit=await probe("git",["rev-parse","--verify","HEAD"],root);
  if(!commit.available||!/^[a-f0-9]{40,64}$/i.test(commit.value))return {commit:null,dirty:null};
  try{
    const {stdout}=await exec("git",["--no-optional-locks","status","--porcelain","--untracked-files=normal"],{cwd:root,timeout:8000,maxBuffer:1048576,windowsHide:true,shell:false});
    return {commit:commit.value,dirty:!!stdout.trim()};
  }catch{return {commit:commit.value,dirty:null};}
}
async function hashInput(root,id,maxBytes=Infinity){
  const file=await resolveFile(root,id),before=await fsp.stat(file),digest=crypto.createHash("sha256");
  if(before.size>maxBytes)throw Error("File exceeds hash limit: "+id);
  let bytes=0;for await(const chunk of fs.createReadStream(file)){bytes+=chunk.length;if(bytes>maxBytes)throw Error("File exceeds hash limit: "+id);digest.update(chunk);}
  if(bytes!==before.size)throw Error("File size changed while hashing: "+id);
  const after=await fsp.stat(file);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ino!==after.ino)throw Error("Input changed while hashing: "+id);
  return {id,bytes:before.size,modified:before.mtime.toISOString(),sha256:digest.digest("hex")};
}
async function writeRecord(dir,name,data){await fsp.writeFile(path.join(dir,name),JSON.stringify(data,null,2)+"\n",{flag:"wx",encoding:"utf8",mode:0o600});}
async function safeRecord(dir,name){
  const file=path.join(dir,name),stat=await fsp.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error("Invalid run record file.");
  return JSON.parse((await readBounded(file,1024*1024)).toString("utf8"));
}
async function getRun(root,id){
  if(typeof id!=="string"||!runIdPattern.test(id))throw Error("Invalid run ID.");
  const dir=await projectDir(root,[".potr","runs",id]),start=await safeRecord(dir,"start.json");
  if(start.schemaVersion!==1||start.id!==id||typeof start.script!=="string"||!Array.isArray(start.inputs))throw Error("Invalid run metadata.");
  let finish=null;try{finish=await safeRecord(dir,"finish.json");if(finish.id!==id||!["succeeded","failed","cancelled","launch-error"].includes(finish.status))throw Error("Invalid finish record.");}catch(e){if(e.code!=="ENOENT")throw e;}
  const canonical=await fsp.realpath(root);
  let lock=null;try{lock=await inspectLock(canonical);}catch{}
  return {start,finish,status:finish?.status||(active.has(canonical+"\0"+id)?"running":lock?.runId===id?"lock-held":"incomplete")};
}
async function listRuns(root){
  let dir;
  try{dir=await projectDir(root,[".potr","runs"]);}catch(e){if(e.code==="ENOENT")return {items:[],warnings:[]};throw e;}
  const entries=(await fsp.readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&runIdPattern.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));
  const items=[],warnings=[];
  for(const e of entries.slice(0,200)){
    try{
      const r=await getRun(root,e.name),s=r.start,f=r.finish;
      items.push({id:s.id,script:s.script,experiment:s.experiment||null,tool:s.tool,started:s.started,status:r.status,finished:f?.finished||null,exitCode:f?.exitCode??null,inputs:s.inputs.length,declaredOutputs:Array.isArray(s.outputs)?s.outputs.length:0,git:s.git?.commit||null,dirty:s.git?.dirty??null,logTruncated:!!(f?.stdoutTruncated||f?.stderrTruncated)});
    }catch{warnings.push("Unreadable run: "+e.name);}
  }
  if(entries.length>200)warnings.push("Showing latest 200 run records.");
  return {items,warnings};
}
async function runArtifact(root,id,name){
  if(!runIdPattern.test(id)||!["start.json","finish.json","stdout.log","stderr.log"].includes(name))throw Error("Unknown run artifact.");
  const dir=await projectDir(root,[".potr","runs",id]),file=path.join(dir,name),stat=await fsp.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error("Invalid run artifact.");
  return file;
}
async function startRun(root,request,options={}){
  const canonical=await fsp.realpath(root),script=request.script,experiment=request.experiment||null;
  const program=commandFor(script);
  if(reserved.has(canonical))throw Error("A tracked run is already preparing or running in this project.");
  const selected=request.inputs||[];
  if(!Array.isArray(selected)||selected.length>20||selected.some(v=>typeof v!=="string"))throw Error("Choose at most 20 explicit input files.");
  reserved.add(canonical);
  let dir,id,key,child,fdOut,fdErr,start,owner,created=false;
  try{
    const file=await resolveFile(canonical,script);
    id=uniqueId("run");key=canonical+"\0"+id;
    owner=await acquireLock(canonical,id);
    if(experiment){
      const note=await resolveFile(canonical,experiment);
      if(!parseExperiment((await readBounded(note,524288)).toString("utf8"),experiment))throw Error("Selected file is not an experiment.");
    }
    const inputIds=[...new Set([script,...selected,...(experiment?[experiment]:[])])];
    const outputDeclarations=outputs.validateOutputs(request.outputs??[],inputIds);
    const outputIds=outputs.expandOutputs(outputDeclarations,id,inputIds);
    const inputs=[];for(const input of inputIds)inputs.push(await hashInput(canonical,input));
    const outputBefore=await outputs.captureOutputs(canonical,outputIds,hashInput);
    if(outputBefore.some(o=>o.status==="unreadable"))throw Error("Cannot safely observe declared output before execution: "+outputBefore.find(o=>o.status==="unreadable").id);
    const [git,version]=await Promise.all([gitState(canonical),probe(program.command,program.tool==="LaTeX"?["-v"]:["--version"],canonical)]);
    if(!version.available)throw Error(program.command+" unavailable: "+version.value+". Install/configure it separately; Potr never installs dependencies.");
    const runs=await projectDir(canonical,[".potr","runs"],{create:true});
    dir=path.join(runs,id);await fsp.mkdir(dir,{mode:0o700});created=true;
    const args=[...program.prefix,file];
    start={schemaVersion:1,id,started:new Date().toISOString(),script,experiment,tool:program.tool,command:program.command,args:[...program.prefix,script],runtimeVersion:version.value,inputs,outputDeclarations,outputs:outputIds,outputBefore,git,workingDirectory:".",platform:process.platform,provenanceScope:"Explicit selected input hashes before execution; not a hermetic snapshot. Runtime and script may access or modify additional files."};
    await writeRecord(dir,"start.json",start);
    fdOut=fs.openSync(path.join(dir,"stdout.log"),"wx",0o600);fdErr=fs.openSync(path.join(dir,"stderr.log"),"wx",0o600);
    let cancelRequested=false,finished=false,launchError=null,loggingError=null;
    const streams={stdout:{fd:fdOut,written:0,truncated:false},stderr:{fd:fdErr,written:0,truncated:false}};
    function log(kind,chunk){
      const s=streams[kind],buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk),n=Math.max(0,Math.min(buffer.length,LOG_LIMIT-s.written));
      if(n&& !loggingError){try{let pos=0;while(pos<n){const written=fs.writeSync(s.fd,buffer,pos,n-pos);if(!written)throw Error("Short log write");pos+=written;}s.written+=pos;}catch(e){loggingError=e.message;}}
      if(n<buffer.length)s.truncated=true;
    }
    child=spawn(program.command,args,{cwd:canonical,shell:false,windowsHide:true,env:{...process.env,POTR_RUN_ID:id},stdio:["ignore","pipe","pipe"]});
    const control={id,root:canonical,child,cancel(){if(finished)return false;const sent=child.kill();if(sent)cancelRequested=true;return sent;}};
    active.set(key,control);
    const done=new Promise(resolve=>{
      child.stdout.on("data",chunk=>log("stdout",chunk));child.stderr.on("data",chunk=>log("stderr",chunk));
      child.once("error",error=>{launchError=String(error.code||error.message);});
      child.once("close",async(code,signal)=>{
        finished=true;
        for(const s of Object.values(streams)){try{fs.closeSync(s.fd);}catch{}}
        const status=launchError?"launch-error":cancelRequested?"cancelled":code===0&&!loggingError?"succeeded":"failed";
        const finish={schemaVersion:1,id,finished:new Date().toISOString(),status,exitCode:code,signal:signal||null,launchError,loggingError,stdoutTruncated:streams.stdout.truncated,stderrTruncated:streams.stderr.truncated,stdoutBytes:streams.stdout.written,stderrBytes:streams.stderr.written,cancellationScope:cancelRequested?"Direct process signal only; descendants may continue.":null};
        try{finish.outputs=outputs.compareCaptured(outputBefore,await outputs.captureOutputs(canonical,outputIds,hashInput));}
        catch(e){finish.outputCaptureError=String(e.message).slice(0,240);}
        let persisted=true;
        try{await writeRecord(dir,"finish.json",finish);}catch(e){persisted=false;finish.persistenceError=e.message;}
        let lockReleased=true;
        try{await releaseLock(canonical,owner);}catch(e){lockReleased=false;finish.lockError=e.message;}
        active.delete(key);reserved.delete(canonical);
        try{Promise.resolve(options.onFinish?.({id,status,persisted,lockReleased})).catch(()=>{});}catch{}
        resolve({...finish,persisted,lockReleased});
      });
    });
    return {id,start,done};
  }catch(error){
    if(child)try{child.kill();}catch{}
    for(const fd of [fdOut,fdErr])if(fd!==undefined)try{fs.closeSync(fd);}catch{}
    if(created&&start)try{await writeRecord(dir,"finish.json",{schemaVersion:1,id,finished:new Date().toISOString(),status:"launch-error",exitCode:null,launchError:error.message});}catch{}
    if(owner)try{await releaseLock(canonical,owner);}catch(e){error.message+="; lock release failed: "+e.message;}
    if(key)active.delete(key);reserved.delete(canonical);throw error;
  }
}
async function cancelRun(root,id){
  if(!runIdPattern.test(id))throw Error("Invalid run ID.");
  const control=active.get(await fsp.realpath(root)+"\0"+id);
  if(!control||!control.cancel())throw Error("No running direct process could be signaled.");
  return true;
}
function cancelAll(){for(const control of active.values())try{control.cancel();}catch{}}
async function verifyRunOutputs(root,id){return outputs.verifyOutputs(root,await getRun(root,id),hashInput);}
module.exports={verifyRunOutputs,commandFor,toolVersions,hashInput,startRun,listRuns,getRun,runArtifact,cancelRun,cancelAll,inspectLock};
