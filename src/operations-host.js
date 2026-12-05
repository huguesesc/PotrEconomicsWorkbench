"use strict";
const vscode=require("vscode"),tasks=require("./tasks"),runner=require("./runner"),{verifyRun}=require("./audit");
function createOperations({root,send,refresh,inventory,indexed,labSnapshot}){
  let snapshot={tasks:[],warnings:[],lock:null};
  async function load(){
    const warnings=[];let list={items:[],warnings:[]},lock=null;
    try{list=await tasks.listTasks(root);}catch(e){warnings.push("Task ledger: "+e.message);}
    try{lock=await runner.inspectLock(root);}catch(e){warnings.push("Run lock: "+e.message);}
    snapshot={tasks:list.items,warnings:[...warnings,...list.warnings].slice(0,20),lock};
    return snapshot;
  }
  async function publish(){await send({type:"operations",operations:await load()});}
  const choice=(items,placeholder,multi=false)=>vscode.window.showQuickPick(items,{placeHolder:placeholder,canPickMany:multi,ignoreFocusOut:true,matchOnDescription:true});
  async function prompt(label,max,placeholder){
    return vscode.window.showInputBox({prompt:label,placeHolder:placeholder,ignoreFocusOut:true,validateInput:v=>!v.trim()?"Enter a value.":v.length>max?"Maximum "+max+" characters.":undefined});
  }
  async function chooseOptional(items,placeholder){
    const picked=await choice([{label:"(None)",id:null},...items],placeholder);
    return picked===undefined?undefined:picked.id;
  }
  function taskId(id){
    if(typeof id!=="string"||!snapshot.tasks.some(t=>t.id===id))throw Error("Refresh and select an indexed task.");
    return id;
  }
  function runId(id){
    if(typeof id!=="string"||!labSnapshot().runs.some(r=>r.id===id))throw Error("Refresh and select an indexed run.");
    return id;
  }
  async function selectReferences(label){
    const available=(inventory()?.files||[]).filter(f=>!["file"].includes(f.kind)).map(f=>({label:f.id,id:f.id,description:f.kind}));
    if(!available.length)return [];
    const selected=await choice(available,label,true);
    if(selected===undefined)return undefined;
    if(selected.length>12)throw Error("Choose up to 12 references.");
    return selected.map(f=>indexed(f.id));
  }
  const handlers={
    async createTask(){
      const title=await prompt("Task title",160,"Review baseline specification");if(title===undefined)return;
      const goal=await prompt("Objective for the researcher or agent",4000,"Challenge the identification assumptions.");if(goal===undefined)return;
      const criteria=await prompt("Acceptance criteria (what evidence must be returned?)",2000,"Document threats, proposed tests and limitations.");if(criteria===undefined)return;
      const assignee=await choice(tasks.providers.map(id=>({label:id,id})),"Assign the planned task (no agent is started).");if(!assignee)return;
      const lab=labSnapshot(),experiment=await chooseOptional(lab.experiments.map(e=>({label:e.title,description:e.id,id:e.id})),"Link an experiment (optional).");if(experiment===undefined)return;
      const run=await chooseOptional(lab.runs.map(r=>({label:r.script,description:r.id,id:r.id})),"Link a run (optional).");if(run===undefined)return;
      const deps=snapshot.tasks.length?await choice(snapshot.tasks.map(t=>({label:t.title,description:t.status+" · "+t.id,id:t.id})),"Select prerequisite tasks (optional).",true):[];
      if(deps===undefined)return;
      const references=await selectReferences("Select project reference files (optional; paths only, no source contents copied).");if(references===undefined)return;
      const created=await tasks.createTask(root,{title,goal,criteria,assignee:assignee.id,experiment,runId:run,dependencies:deps.map(d=>d.id),references});
      await publish();await send({type:"taskDetails",task:created});await send({type:"notice",message:"Task created locally. No agent launched."});
    },
    async inspectTask(m){await send({type:"taskDetails",task:await tasks.getTask(root,taskId(m.id))});},
    async transitionTask(m){
      const id=taskId(m.id),current=await tasks.getTask(root,id);
      if(m.revision!==current.revision)throw Error("Task changed; refresh and inspect it again.");
      const next=await choice((tasks.transitions[current.status]||[]).map(id=>({label:id,id})),"Record next task state; this does not start or stop a provider.");
      if(!next)return;
      const reason=await prompt("Record the rationale or review decision",2000,"What changed and what evidence supports it?");if(reason===undefined)return;
      const evidence=await selectReferences("Attach references to local evidence (optional).");if(evidence===undefined)return;
      const changed=await tasks.changeTask(root,id,{kind:"transition",revision:current.revision,to:next.id,reason,evidence});
      await publish();await send({type:"taskDetails",task:changed});
    },
    async assignTask(m){
      const id=taskId(m.id),current=await tasks.getTask(root,id);
      if(m.revision!==current.revision)throw Error("Task changed; refresh and inspect it again.");
      const next=await choice(tasks.providers.filter(id=>id!==current.assignee).map(id=>({label:id,id})),"Change recorded assignee (no provider is started).");if(!next)return;
      const reason=await prompt("Reason for reassignment",2000,"Independent methodological review");if(reason===undefined)return;
      const changed=await tasks.changeTask(root,id,{kind:"assign",revision:current.revision,to:next.id,reason});
      await publish();await send({type:"taskDetails",task:changed});
    },
    async copyTaskBrief(m){
      const id=taskId(m.id),brief=await tasks.taskBrief(root,id);
      await vscode.env.clipboard.writeText(brief);
      await send({type:"notice",message:"Task brief copied locally. Review it before sharing; nothing was sent to an agent."});
    },
    async verifyRun(m){
      const id=runId(m.id);await send({type:"notice",message:"Checking current declared input bytes…"});
      const verification=await verifyRun(root,id);
      await send({type:"runVerification",verification});
      await send({type:"notice",message:verification.allMatch?"All declared input hashes match. Scientific validity is not established.":"Declared input drift or unavailable files detected."});
    }
  };
  return {load,publish,handlers};
}
module.exports={createOperations};
