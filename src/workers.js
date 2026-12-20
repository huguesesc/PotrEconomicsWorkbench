"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto");
const {execFile}=require("node:child_process"),{promisify}=require("node:util");
const {projectDir,uniqueId,readBounded}=require("./research"),tasks=require("./tasks");
const exec=promisify(execFile),ID=/^worker-[0-9TZ]+-[a-f0-9]{12}$/,OID=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const samePath=(a,b)=>process.platform==="win32"?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);
function workerId(id){if(typeof id!=="string"||!ID.test(id))throw Error("Invalid worker ID.");return id;}
function label(s){if(typeof s!=="string"||!s.trim()||Buffer.byteLength(s)>200||/[\x00-\x1f]/.test(s))throw Error("Enter a worker label up to 200 bytes.");return s.trim();}
function env(){
  const e={...process.env};
  for(const key of Object.keys(e))if(/^GIT_/i.test(key))delete e[key];
  return {...e,GIT_TERMINAL_PROMPT:"0",GIT_NO_LAZY_FETCH:"1",GIT_LFS_SKIP_SMUDGE:"1"};
}
async function git(root,args,{maxBuffer=1024*1024,timeout=20000}={}){
  try{return (await exec("git",["--no-pager","-c","core.fsmonitor=false","-c","core.hooksPath="+(process.platform==="win32"?"NUL":"/dev/null"),...args],{cwd:root,env:env(),shell:false,windowsHide:true,timeout,maxBuffer,encoding:"utf8"})).stdout;}
  catch(e){throw Error("Git "+args[0]+" failed ("+String(e.code||e.signal||"error").slice(0,100)+"). Inspect the trusted repository and Git configuration.");}
}
async function repoRoot(root){
  const canonical=await fs.realpath(root),top=(await git(canonical,["rev-parse","--show-toplevel"])).trim();
  if(!samePath(canonical,await fs.realpath(top)))throw Error("Open the Git repository root, not a subdirectory.");
  const commit=(await git(canonical,["rev-parse","--verify","HEAD^{commit}"])).trim();
  if(!OID.test(commit))throw Error("Repository needs an existing commit.");
  return {root:canonical,commit};
}
function location(root,id){return path.join(path.dirname(root),".potr-workers-"+hash(root).slice(0,16),workerId(id));}
function branchFor(id){return "potr/"+workerId(id);}
async function ensureParent(root,id,create=false){
  const parent=path.dirname(location(root,id));
  if(create)try{await fs.mkdir(parent,{mode:0o700});}catch(e){if(e.code!=="EEXIST")throw e;}
  const s=await fs.lstat(parent);
  if(!s.isDirectory()||s.isSymbolicLink()||!samePath(parent,await fs.realpath(parent)))throw Error("Worker directory must be an ordinary local sibling directory.");
  return parent;
}
async function read(dir,name,optional=false){
  const f=path.join(dir,name);
  try{const s=await fs.lstat(f);if(!s.isFile()||s.isSymbolicLink())throw Error("Invalid worker record.");return JSON.parse((await readBounded(f,65536)).toString("utf8"));}
  catch(e){if(optional&&e.code==="ENOENT")return undefined;throw e;}
}
async function write(dir,name,value){await fs.writeFile(path.join(dir,name),JSON.stringify(value,null,2)+"\n",{flag:"wx",mode:0o600});}
async function directory(root,id){return projectDir(root,[".potr","workers",workerId(id)]);}
function parseWorktrees(text){
  const items=[];let current=null;
  for(const line of text.split("\0")){
    if(!line){if(current)items.push(current);current=null;continue;}
    const i=line.indexOf(" "),key=i<0?line:line.slice(0,i),value=i<0?"":line.slice(i+1);
    if(key==="worktree"){if(current)items.push(current);current={path:value};}
    else if(current&&key==="HEAD")current.commit=value;
    else if(current&&key==="branch")current.branch=value;
    else if(current&&["bare","detached","locked","prunable"].includes(key))current[key]=true;
  }
  if(current)items.push(current);return items;
}
async function membership(root,record){
  const folder=location(root,record.id);
  try{await ensureParent(root,record.id);const s=await fs.lstat(folder);if(!s.isDirectory()||s.isSymbolicLink()||!samePath(folder,await fs.realpath(folder)))return {status:"mismatch"};}
  catch(e){if(e.code==="ENOENT")return {status:"missing"};throw e;}
  const list=parseWorktrees(await git(root,["worktree","list","--porcelain","-z"]));
  const entry=list.find(x=>samePath(x.path,folder));
  if(!entry||entry.branch!=="refs/heads/"+record.branch||entry.prunable||!OID.test(entry.commit))return {status:"mismatch"};
  const [top,commonA,commonB,head]=await Promise.all([
    git(folder,["rev-parse","--show-toplevel"]),
    git(root,["rev-parse","--path-format=absolute","--git-common-dir"]),
    git(folder,["rev-parse","--path-format=absolute","--git-common-dir"]),
    git(folder,["rev-parse","--verify","HEAD^{commit}"])
  ]);
  if(!samePath(await fs.realpath(top.trim()),folder)||!samePath(await fs.realpath(commonA.trim()),await fs.realpath(commonB.trim()))||head.trim()!==entry.commit)return {status:"mismatch"};
  return {status:"ready",folder,head:entry.commit};
}
async function createWorker(root,request,opts={}){
  if(opts.authorized!==true)throw Error("Explicit authorization required to create a Git worktree.");
  const name=label(request.label),{root:canonical,commit}=await repoRoot(root);
  let task=null;
  if(request.taskId!==undefined&&request.taskId!==null){
    task=await tasks.getTask(canonical,request.taskId);
    if(["done","cancelled"].includes(task.status))throw Error("Choose an open research task.");
  }
  const id=uniqueId("worker"),branch=branchFor(id),folder=location(canonical,id);
  await ensureParent(canonical,id,true);
  try{await fs.lstat(folder);throw Error("Worker destination already exists.");}catch(e){if(e.code!=="ENOENT")throw e;}
  const parent=await projectDir(canonical,[".potr","workers"],{create:true}),dir=path.join(parent,id);
  await fs.mkdir(dir,{mode:0o700});
  const record={schemaVersion:1,id,label:name,rootHash:hash(canonical),branch,base:commit,taskId:task?.id??null,created:new Date().toISOString()};
  await write(dir,"worker.json",record);
  try{
    await git(canonical,["worktree","add","--no-track","-b",branch,folder,commit],{timeout:120000});
    const member=await membership(canonical,record);
    if(member.status!=="ready")throw Error("Created worktree could not be verified.");
    await write(dir,"created.json",{schemaVersion:1,id,base:commit,created:new Date().toISOString()});
  }catch(e){throw Error("Worker creation incomplete ("+id+"). Inspect the saved record and Git worktrees; no automatic deletion: "+e.message);}
  return inspectWorker(canonical,id);
}
async function inspectWorker(root,id){
  const {root:canonical}=await repoRoot(root),dir=await directory(canonical,id),record=await read(dir,"worker.json");
  if(record.schemaVersion!==1||record.id!==id||record.rootHash!==hash(canonical)||record.branch!==branchFor(id)||!OID.test(record.base)||typeof record.created!=="string")throw Error("Invalid worker record or moved repository.");
  label(record.label);
  let created;
  try{created=await read(dir,"created.json",true);}
  catch(e){if(!(e instanceof SyntaxError))throw e;created=null;}
  if(created===undefined)return {...record,status:"incomplete"};
  if(!created||created.id!==id||created.base!==record.base||created.schemaVersion!==1||typeof created.created!=="string")
    return {...record,status:"recovery-required",notice:"The created.json completion marker is invalid. Inspect Git and the saved records manually. No checkout or records were changed."};
  const member=await membership(canonical,record);
  if(member.status!=="ready")return {...record,status:member.status};
  const [status,stat,commits]=await Promise.all([
    git(member.folder,["--no-optional-locks","status","--porcelain=v1","-z","--untracked-files=normal"]),
    git(member.folder,["diff","--no-ext-diff","--no-textconv","--stat",record.base,"--"]),
    git(member.folder,["rev-list","--count",record.base+"..HEAD"])
  ]);
  return {...record,...member,dirty:!!status,changes:status.split("\0").filter(Boolean).slice(0,100),diffStat:stat.slice(0,16000),commitsAhead:Number(commits.trim()),notice:"Tracked changes relative to the original commit; untracked files are listed by status, not included in the diff."};
}
async function listWorkers(root){
  let dir;try{dir=await projectDir(root,[".potr","workers"]);}catch(e){if(e.code==="ENOENT")return {items:[],warnings:[]};throw e;}
  const entries=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&ID.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));
  const items=[],warnings=[];
  for(const e of entries.slice(0,40)){try{const w=await inspectWorker(root,e.name);items.push({id:w.id,label:w.label,branch:w.branch,base:w.base,taskId:w.taskId,status:w.status,dirty:w.dirty,commitsAhead:w.commitsAhead});}catch{warnings.push("Unreadable worker: "+e.name);}}
  if(entries.length>40)warnings.push("Showing latest 40 workers.");return {items,warnings};
}
async function diffWorker(root,id){
  const w=await inspectWorker(root,id);if(w.status!=="ready")throw Error("Worker is not verified and available.");
  const patch=await git(w.folder,["diff","--no-color","--no-ext-diff","--no-textconv","--no-renames",w.base,"--"],{maxBuffer:512*1024});
  return {id,base:w.base,head:w.head,patch,notice:"Tracked-file text diff against original commit; untracked and ignored files are not included. No changes applied."};
}
async function workerBrief(root,id){
  const w=await inspectWorker(root,id);if(w.status!=="ready")throw Error("Worker is not verified and available.");
  if(!w.taskId)throw Error("No research task linked to this worker.");
  const task=await tasks.getTask(root,w.taskId);
  if(["done","cancelled"].includes(task.status))throw Error("Linked task is closed.");
  const brief=await tasks.taskBrief(root,w.taskId),after=await tasks.getTask(root,w.taskId);
  if(after.revision!==task.revision)throw Error("Task changed while preparing the worker brief; review again.");
  return {id,taskId:w.taskId,revision:task.revision,provider:task.assignee,brief:brief+"\n## Independent worker\nBase commit: "+w.base+"\nBranch: "+w.branch+"\nWork only in this worker's checked-out files. Untracked/ignored inputs are not automatically copied. Do not edit the parent workspace, push or merge without explicit approval. Return proposed changes for review.\n"};
}
module.exports={parseWorktrees,createWorker,inspectWorker,listWorkers,diffWorker,workerBrief};
