"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const {projectDir,uniqueId,readBounded,parseExperiment}=require("./research");
const {resolveFile,safeRelative}=require("./workspace");
const {getRun}=require("./runner"),{agents}=require("./agents");
const taskId=/^task-[0-9TZ]+-[0-9a-f]{12}$/;
const providers=Object.freeze(["unassigned","human",...agents.map(a=>a.id)]);
const transitions=Object.freeze({
  proposed:["ready","cancelled"],ready:["in-progress","blocked","cancelled"],
  "in-progress":["review","blocked","cancelled"],blocked:["ready","cancelled"],
  review:["done","in-progress","blocked","cancelled"],done:[],cancelled:[]
});
function text(value,name,max,optional=false){
  if(optional&&(value===undefined||value===null||value===""))return "";
  if(typeof value!=="string"||!value.trim()||value.length>max||value.includes("\0"))throw Error("Invalid "+name+" (maximum "+max+" characters).");
  return value.trim();
}
function provider(value){if(!providers.includes(value))throw Error("Unknown assignee.");return value;}
function idCheck(id){if(typeof id!=="string"||!taskId.test(id))throw Error("Invalid task ID.");return id;}
function dependencies(value=[]){if(!Array.isArray(value)||value.length>12||new Set(value).size!==value.length)throw Error("Choose up to 12 distinct task dependencies.");return value.map(idCheck);}
function refs(value=[]){if(!Array.isArray(value)||value.length>12||new Set(value).size!==value.length)throw Error("Choose up to 12 distinct project file references.");for(const v of value)safeRelative(v);return value;}
async function write(dir,name,value){await fs.writeFile(path.join(dir,name),JSON.stringify(value,null,2)+"\n",{flag:"wx",encoding:"utf8",mode:0o600});}
async function read(dir,name){
  const f=path.join(dir,name),s=await fs.lstat(f);
  if(!s.isFile()||s.isSymbolicLink())throw Error("Invalid task record.");
  return JSON.parse((await readBounded(f,65536)).toString("utf8"));
}
function validateStart(record,id){
  if(!record||record.schemaVersion!==1||record.id!==id||record.status!=="proposed"||record.revision!==0||typeof record.created!=="string")throw Error("Invalid task creation record.");
  text(record.title,"title",160);text(record.goal,"objective",4000);text(record.criteria,"acceptance criteria",2000);provider(record.assignee);if(!Array.isArray(record.dependencies)||!Array.isArray(record.references))throw Error("Invalid task reference arrays.");dependencies(record.dependencies);refs(record.references);
  if(record.experiment!==null){safeRelative(record.experiment);if(!/\.md$/i.test(record.experiment))throw Error("Invalid experiment reference.");}
  if(record.runId!==null&&!/^run-[0-9TZ]+-[0-9a-f]{12}$/.test(record.runId))throw Error("Invalid run reference.");
}
function applyEvent(state,event,revision){
  if(!event||event.schemaVersion!==1||event.id!==state.id||event.revision!==revision||event.previousRevision!==revision-1||typeof event.created!=="string")throw Error("Invalid task event sequence.");
  text(event.reason,"transition rationale",2000);if(!Array.isArray(event.evidence))throw Error("Invalid task evidence array.");refs(event.evidence);
  if(event.kind==="transition"){
    if(event.from!==state.status||!transitions[state.status]?.includes(event.to))throw Error("Invalid task state transition.");
    state.status=event.to;
  }else if(event.kind==="assign"){
    if(!transitions[state.status]?.length||event.from!==state.assignee)throw Error("Invalid task reassignment.");
    state.assignee=provider(event.to);
  }else throw Error("Unknown task event kind.");
  state.revision=revision;state.updated=event.created;state.history.push(event);
}
async function getTask(root,id){
  idCheck(id);const dir=await projectDir(root,[".potr","tasks",id]),start=await read(dir,"task.json");validateStart(start,id);
  const state={...start,updated:start.created,history:[]};
  const files=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>/^event-\d{6}\.json$/.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if(files.length>1000)throw Error("Task history exceeds 1000 revisions.");
  for(let i=0;i<files.length;i++){
    const expected="event-"+String(i+1).padStart(6,"0")+".json";
    if(files[i].name!==expected)throw Error("Missing task history revision.");
    applyEvent(state,await read(dir,expected),i+1);
  }
  return state;
}
async function createTask(root,request){
  const title=text(request.title,"title",160),goal=text(request.goal,"objective",4000),criteria=text(request.criteria,"acceptance criteria",2000);
  const assignee=provider(request.assignee??"unassigned"),deps=dependencies(request.dependencies),references=refs(request.references);
  for(const dep of deps)await getTask(root,dep); // dependencies must already exist, preventing cycles through ordinary creation
  for(const ref of references)await resolveFile(root,ref);
  const experiment=request.experiment||null,runId=request.runId||null;
  if(experiment){
    if(!/\.md$/i.test(experiment))throw Error("Choose an experiment Markdown note.");
    const data=await readBounded(await resolveFile(root,experiment),524288);
    if(!parseExperiment(data.toString("utf8"),experiment))throw Error("Not an experiment note.");
  }
  if(runId)await getRun(root,runId);
  const dir=await projectDir(root,[".potr","tasks"],{create:true}),id=uniqueId("task"),taskDir=path.join(dir,id);
  await fs.mkdir(taskDir,{mode:0o700});
  const record={schemaVersion:1,id,title,goal,criteria,assignee,dependencies:deps,references,experiment,runId,status:"proposed",revision:0,created:new Date().toISOString()};
  await write(taskDir,"task.json",record);
  return {...record,updated:record.created,history:[]};
}
async function blockers(root,task){
  const blocked=[];
  for(const id of task.dependencies){
    try{const dependency=await getTask(root,id);if(dependency.status!=="done")blocked.push({id,title:dependency.title,status:dependency.status});}
    catch{blocked.push({id,title:"Dependency unavailable",status:"unreadable"});}
  }
  return blocked;
}
async function changeTask(root,id,request){
  const current=await getTask(root,id);
  if(!Number.isSafeInteger(request.revision)||request.revision!==current.revision)throw Error("Task changed since you opened it. Refresh and retry.");
  if(current.revision>=1000)throw Error("Task revision limit reached.");
  const reason=text(request.reason,"transition rationale",2000),evidence=refs(request.evidence);
  for(const file of evidence)await resolveFile(root,file);
  let event={schemaVersion:1,id,revision:current.revision+1,previousRevision:current.revision,kind:request.kind,reason,evidence,created:new Date().toISOString()};
  if(request.kind==="transition"){
    event={...event,from:current.status,to:request.to};
    if(!transitions[current.status]?.includes(event.to))throw Error("Illegal task transition.");
    if(["ready","in-progress","review","done"].includes(event.to)&&(await blockers(root,current)).length)throw Error("Complete the task dependencies before advancing.");
  }else if(request.kind==="assign"){
    if(!transitions[current.status]?.length)throw Error("Closed tasks cannot be reassigned.");
    const to=provider(request.to);if(to===current.assignee)throw Error("Choose a different assignee.");
    event={...event,from:current.assignee,to};
  }else throw Error("Unknown task event.");
  const dir=await projectDir(root,[".potr","tasks",id]),name="event-"+String(event.revision).padStart(6,"0")+".json";
  try{await write(dir,name,event);}catch(e){if(e.code==="EEXIST")throw Error("Concurrent task update detected. Refresh and retry.");throw e;}
  return getTask(root,id);
}
async function listTasks(root){
  let dir;
  try{dir=await projectDir(root,[".potr","tasks"]);}catch(e){if(e.code==="ENOENT")return {items:[],warnings:[]};throw e;}
  const entries=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&taskId.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));
  const items=[],warnings=[];
  for(const entry of entries.slice(0,200)){
    try{const task=await getTask(root,entry.name);items.push({...task,history:undefined,blockedBy:await blockers(root,task),allowedTransitions:transitions[task.status]||[]});}
    catch{warnings.push("Unreadable task: "+entry.name);}
  }
  if(entries.length>200)warnings.push("Showing latest 200 tasks; older tasks can still be inspected by ID.");
  return {items,warnings};
}
async function taskBrief(root,id){
  const t=await getTask(root,id),blocked=await blockers(root,t);
  const lines=["# "+t.title,"","Task: "+t.id+" · revision "+t.revision,"Assignee: "+t.assignee+" · "+t.status,"","## Objective",t.goal,"","## Acceptance criteria",t.criteria,"","## Local references"];
  if(t.experiment)lines.push("- Experiment: "+t.experiment);
  if(t.runId)lines.push("- Run: .potr/runs/"+t.runId+"/start.json (and finish.json if present)");
  for(const ref of t.references)lines.push("- "+ref);
  lines.push("","## Dependencies",...(t.dependencies.length?t.dependencies.map(dep=>"- "+dep+(blocked.some(b=>b.id===dep)?" (not complete)":" (recorded done)")):["None"]),"","## Boundaries","- Read local AGENTS.md if present; honor data-sharing and review boundaries.","- Do not silently change the estimand, sample, specification or raw inputs.","- Record assumptions, evidence and limitations. Do not equate process success with scientific validity.","- Do not disclose restricted material or credentials to a provider without explicit authorization.","- Return proposed changes and evidence for independent human review. Only the operator advances the Potr task status.","","No source file contents were copied automatically.");
  return lines.join("\n")+"\n";
}
module.exports={providers,transitions,createTask,getTask,listTasks,changeTask,taskBrief};
