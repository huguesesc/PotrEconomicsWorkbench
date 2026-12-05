"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto");
const {projectDir,readBounded}=require("./research");
const RUN_ID=/^run-[0-9TZ]+-[0-9a-f]{12}$/;
async function readLock(root){
  try{
    const dir=await projectDir(root,[".potr"]),file=path.join(dir,"run.lock");
    const stat=await fs.lstat(file);
    if(!stat.isFile()||stat.isSymbolicLink())throw Error("Run lock is not an ordinary file.");
    const record=JSON.parse((await readBounded(file,16384)).toString("utf8"));
    if(record.schemaVersion!==1||!RUN_ID.test(record.runId)||!/^[a-f0-9]{32}$/.test(record.token)||!Number.isSafeInteger(record.pid)||record.pid<1||typeof record.host!=="string"||typeof record.created!=="string")throw Error("Invalid run lock record.");
    return record;
  }catch(e){if(e.code==="ENOENT")return null;throw e;}
}
async function inspectLock(root){
  const record=await readLock(root);
  if(!record)return null;
  let ownerProcess="not-checked";
  if(record.host===os.hostname()){
    try{process.kill(record.pid,0);ownerProcess="pid-present";}catch(e){ownerProcess=e.code==="ESRCH"?"pid-not-found":"unknown";}
  }
  return {runId:record.runId,pid:record.pid,host:record.host,created:record.created,ownerProcess,notice:"PID presence is not proof of process identity or child liveness. Never automatically reclaim a lock."};
}
async function acquireLock(root,runId){
  if(!RUN_ID.test(runId))throw Error("Invalid run lock ID.");
  const dir=await projectDir(root,[".potr"],{create:true}),file=path.join(dir,"run.lock");
  const record={schemaVersion:1,runId,token:crypto.randomBytes(16).toString("hex"),pid:process.pid,host:os.hostname(),created:new Date().toISOString()};
  let handle;
  try{handle=await fs.open(file,"wx",0o600);}
  catch(e){if(e.code==="EEXIST")throw Error("A project run lock already exists (.potr/run.lock). Inspect the lock; do not remove it while a process may still be active.");throw e;}
  try{await handle.writeFile(JSON.stringify(record,null,2)+"\n","utf8");await handle.sync();}
  finally{await handle.close();}
  return {runId,token:record.token};
}
async function releaseLock(root,owner){
  const record=await readLock(root);
  if(!record||record.runId!==owner.runId||record.token!==owner.token)throw Error("Run lock ownership changed; refusing to remove it.");
  const dir=await projectDir(root,[".potr"]);
  await fs.unlink(path.join(dir,"run.lock"));
}
module.exports={inspectLock,acquireLock,releaseLock};
