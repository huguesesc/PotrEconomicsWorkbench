"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto");
const {projectDir,uniqueId,readBounded}=require("./research"),tasks=require("./tasks");
const {startTransport,validSessionId,MAX_REPLY}=require("./acp");
const {providerSpec,providers}=require("./agent-providers");
const SESSION=/^agent-[0-9TZ]+-[0-9a-f]{12}$/,TURN=/^turn-[0-9TZ]+-[0-9a-f]{12}$/;
const rootHash=root=>crypto.createHash("sha256").update(root).digest("hex");
function idCheck(id,regex=SESSION){if(typeof id!=="string"||!regex.test(id))throw Error("Invalid local agent record ID.");return id;}
async function write(dir,file,record){await fs.writeFile(path.join(dir,file),JSON.stringify(record,null,2)+"\n",{flag:"wx",mode:0o600});}
async function read(dir,file){const p=path.join(dir,file),stat=await fs.lstat(p);if(!stat.isFile()||stat.isSymbolicLink())throw Error("Invalid agent record file.");return JSON.parse((await readBounded(p,1024*1024)).toString("utf8"));}
async function resolveExecutable(root,provider){
  const spec=providerSpec(provider),exe=spec.binary+(process.platform==="win32"?".exe":"");
  for(const entry of (process.env.PATH||"").split(path.delimiter)){
    const dir=entry.replace(/^"|"$/g,"");if(!path.isAbsolute(dir))continue;
    try{
      const file=await fs.realpath(path.join(dir,exe)),relative=path.relative(root,file);
      if(!relative||(!relative.startsWith(".."+path.sep)&&relative!==".."&&!path.isAbsolute(relative)))continue;
      if(!(await fs.stat(file)).isFile())continue;
      await fs.access(file,require("node:fs").constants.X_OK);
      return file;
    }catch{}
  }
  throw Error("Installed "+exe+" not found on absolute PATH outside the project. Shell shims are not supported.");
}
async function openAgent(root,provider,opts){
  const spec=providerSpec(provider);
  if(opts.transportFactory)return opts.transportFactory(root,opts.signal,provider);
  return startTransport(await resolveExecutable(root,provider),spec.args,{cwd:root,signal:opts.signal});
}
async function sessionDir(root,id){return projectDir(root,[".potr","agent-sessions",idCheck(id)]);}
async function getSession(root,id){
  const canonical=await fs.realpath(root),dir=await sessionDir(canonical,id),s=await read(dir,"session.json");
  if(s.schemaVersion!==1||s.id!==id||!Object.hasOwn(providers,s.provider)||!validSessionId(s.providerSessionId)||s.rootHash!==rootHash(canonical)||typeof s.created!=="string")throw Error("Invalid agent record or project moved; session resume requires the original project location.");
  return s;
}
async function createSession(root,provider,opts={}){
  if(opts.authorized!==true)throw Error("Explicit authorization is required to launch an ACP agent.");
  providerSpec(provider);
  const canonical=await fs.realpath(root),transport=await openAgent(canonical,provider,opts);
  try{
    const init=await transport.initialize(),providerSessionId=await transport.newSession();
    if(!validSessionId(providerSessionId))throw Error("Invalid provider session identity.");
    const id=uniqueId("agent"),parent=await projectDir(canonical,[".potr","agent-sessions"],{create:true}),dir=path.join(parent,id);
    await fs.mkdir(dir,{mode:0o700});
    const record={schemaVersion:1,id,provider,providerSessionId,rootHash:rootHash(canonical),created:new Date().toISOString(),loadSupported:init.loadSession,agentVersion:init.agentVersion};
    await write(dir,"session.json",record);
    return record;
  }finally{if(!await transport.close())throw Error("Agent process did not confirm exit; check it manually.");}
}
async function listSessions(root){
  let dir;try{dir=await projectDir(root,[".potr","agent-sessions"]);}catch(e){if(e.code==="ENOENT")return {items:[],warnings:[]};throw e;}
  const entries=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&SESSION.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));
  const items=[],warnings=[];
  for(const entry of entries.slice(0,100)){
    try{
      const s=await getSession(root,entry.name),d=await sessionDir(root,entry.name);
      let locked=false;try{await fs.lstat(path.join(d,"turn.lock"));locked=true;}catch(e){if(e.code!=="ENOENT")throw e;}
      const turns=(await fs.readdir(d,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&TURN.test(e.name)).length;
      items.push({...s,locked,turns});
    }catch{warnings.push("Unreadable agent session: "+entry.name);}
  }
  if(entries.length>100)warnings.push("Showing latest 100 agent sessions.");
  return {items,warnings};
}
async function getTurn(root,id,turnId){
  await getSession(root,id);idCheck(turnId,TURN);
  const dir=await projectDir(root,[".potr","agent-sessions",id,turnId]),start=await read(dir,"start.json");
  if(start.id!==turnId||start.sessionId!==id||start.schemaVersion!==1)throw Error("Invalid turn start.");
  let finish=null;try{finish=await read(dir,"finish.json");if(finish.id!==turnId||finish.sessionId!==id||finish.schemaVersion!==1||!["completed","stopped","cancelled","error"].includes(finish.status)||typeof finish.response!=="string"||Buffer.byteLength(finish.response)>MAX_REPLY)throw Error("Invalid turn finish.");}catch(e){if(e.code!=="ENOENT")throw e;}
  return {start,finish,status:finish?.status||"incomplete"};
}
async function listTurns(root,id){
  await getSession(root,id);const dir=await sessionDir(root,id);
  const entries=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&TURN.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));
  const items=[],warnings=[];
  for(const e of entries.slice(0,100)){try{const r=await getTurn(root,id,e.name);items.push({id:e.name,created:r.start.created,taskId:r.start.taskId,taskRevision:r.start.taskRevision,status:r.status,stopReason:r.finish?.stopReason||null});}catch{warnings.push("Unreadable turn: "+e.name);}}
  if(entries.length>100)warnings.push("Showing latest 100 turns.");
  return {items,warnings};
}
async function taskPrompt(root,id,revision,provider="opencode"){
  const spec=providerSpec(provider);
  const t=await tasks.getTask(root,id);
  if(!Number.isSafeInteger(revision)||t.revision!==revision)throw Error("Task revision changed; review its brief again.");
  if(t.assignee!==provider)throw Error("Assign this task to "+spec.label+" explicitly before sending.");
  if(!["ready","in-progress","review"].includes(t.status))throw Error("Task must be ready, in progress or in review.");
  const text=await tasks.taskBrief(root,id),after=await tasks.getTask(root,id);
  if(after.revision!==revision)throw Error("Task changed while preparing brief.");
  return text;
}
async function composeTaskPrompt(root,id,revision,provider,context){
  const brief=await taskPrompt(root,id,revision,provider);
  if(context===undefined)return brief;
  if(typeof context!=="string"||!context.trim()||Buffer.byteLength(context)>16000||context.includes("\0"))throw Error("Invalid reviewed mission context.");
  return brief+"\n## Reviewed mission context\n"+context+"\n";
}
async function sendTurn(root,id,request,opts={}){
  if(opts.authorized!==true)throw Error("Explicit authorization is required to send an agent prompt.");
  const canonical=await fs.realpath(root),s=await getSession(canonical,id),dir=await sessionDir(canonical,id);
  if(!s.loadSupported)throw Error("This agent did not advertise session loading.");
  const hasTask=request.taskId!==undefined,hasMessage=request.message!==undefined;
  if(hasTask===hasMessage)throw Error("Provide either one task revision or one message.");
  if(!hasTask&&request.context!==undefined)throw Error("Mission context requires a task.");
  const text=hasTask?await composeTaskPrompt(canonical,request.taskId,request.revision,s.provider,request.context):request.message;
  if(typeof text!=="string"||!text.trim()||Buffer.byteLength(text)>MAX_REPLY)throw Error("Prompt must be nonempty and at most 128 KiB.");
  const hash=crypto.createHash("sha256").update(text).digest("hex");
  if(request.expectedHash&&request.expectedHash!==hash)throw Error("Reviewed prompt changed; inspect it again.");
  const turnId=uniqueId("turn"),lock=path.join(dir,"turn.lock");
  try{await write(dir,"turn.lock",{id:turnId,pid:process.pid,created:new Date().toISOString()});}catch(e){if(e.code==="EEXIST")throw Error("Agent session is locked; inspect active process before manual recovery.");throw e;}
  let transport=null,release=true;
  const turnDir=path.join(dir,turnId),start={schemaVersion:1,id:turnId,sessionId:id,created:new Date().toISOString(),taskId:hasTask?request.taskId:null,taskRevision:hasTask?request.revision:null,promptSha256:hash,promptBytes:Buffer.byteLength(text)};
  try{
    await fs.mkdir(turnDir,{mode:0o700});await write(turnDir,"start.json",start);
    let finish;
    try{
      if(opts.signal?.aborted)throw Object.assign(Error("Cancelled before agent launch."),{code:"cancelled"});
      transport=await openAgent(canonical,s.provider,opts);
      const init=await transport.initialize();if(!init.loadSession)throw Error("Current agent does not support session loading.");
      await transport.loadSession(s.providerSessionId);
      const result=await transport.prompt(text);
      finish={...result,status:result.stopReason==="end_turn"?"completed":result.stopReason==="cancelled"?"cancelled":"stopped"};
    }catch(e){
      finish={...(transport?.partial()||{response:"",responseTruncated:false,permissionRequestsDenied:0}),stopReason:null,status:opts.signal?.aborted||e.code==="cancelled"?"cancelled":"error",errorCode:typeof e.code==="string"?e.code.slice(0,80):"agent-error"};
    }finally{if(transport){try{release=await transport.close();}catch{release=false;}}}
    finish={schemaVersion:1,id:turnId,sessionId:id,finished:new Date().toISOString(),...finish,processExited:release};
    await write(turnDir,"finish.json",finish);
    return {start,finish,status:finish.status};
  }finally{
    if(release){
      const owner=await read(dir,"turn.lock");
      if(owner.id!==turnId)throw Error("Agent lock ownership changed; refusing removal.");
      await fs.unlink(lock);
    }
  }
}
module.exports={providers,createSession,listSessions,getSession,listTurns,getTurn,taskPrompt,composeTaskPrompt,sendTurn};
