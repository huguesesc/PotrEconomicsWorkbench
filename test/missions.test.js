"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const M=require("../src/missions"),A=require("../src/agent-ledger"),T=require("../src/tasks"),{initializeProject}=require("../src/project"),{startTransport}=require("../src/acp");
const peer=path.join(__dirname,"fixtures","acp-peer.js"),cli=path.join(__dirname,"../src/cli.js"),exec=promisify(execFile);
const opts=(mode="normal",signal)=>({authorized:true,signal,transportFactory:cwd=>startTransport(process.execPath,[peer,mode],{cwd,signal,requestMs:5000})});
async function project(t){const p=await fs.mkdtemp(path.join(os.tmpdir(),"potr-mission-"));t.after(()=>fs.rm(p,{recursive:true,force:true}));return initializeProject(p,"demo");}
async function task(root,provider,dependencies=[]){const x=await T.createTask(root,{title:provider+" review",goal:"Check synthetic results",criteria:"Report limitations",assignee:provider,dependencies});if(!dependencies.length)return T.changeTask(root,x.id,{kind:"transition",revision:0,to:"ready",reason:"Inputs checked"});return x;}
async function plan(t,providers=["opencode","codex"]){
 const root=await project(t),steps=[];
 for(const provider of providers){const a=await A.createSession(root,provider,opts()),x=await task(root,provider);steps.push({taskId:x.id,sessionId:a.id});}
 const m=await M.createMission(root,{title:"Independent review",objective:"Replicate synthetic model",steps});
 return {root,m,steps};
}
async function dispatch(root,id,options=opts()){const p=await M.prepareStep(root,id);return M.dispatchStep(root,id,{step:p.step,promptSha256:p.promptSha256},options);}
test("ordered cross-provider mission requires explicit review and forwards only the reviewed handoff",async t=>{
 const {root,m,steps}=await plan(t);
 assert.equal(m.status,"ready-to-prepare");assert.equal(m.steps[1].status,"waiting");
 const p=await M.prepareStep(root,m.id);
 assert.equal(p.provider,"opencode");assert.match(p.prompt,/Replicate synthetic model/);assert.match(p.prompt,/No preceding handoff/);
 await assert.rejects(M.dispatchStep(root,m.id,{step:1,promptSha256:p.promptSha256}),/authorization/);
 const first=await dispatch(root,m.id);
 assert.equal(first.status,"awaiting-review");assert.equal(first.steps[0].finish.reviewable,true);
 await assert.rejects(M.prepareStep(root,m.id),/no dispatchable/);
 const accepted=await M.reviewStep(root,m.id,{step:1,decision:"accept",handoff:"Operator reviewed coefficients; check sample composition."});
 assert.equal(accepted.nextStep,2);
 const second=await M.prepareStep(root,m.id);
 assert.equal(second.provider,"codex");assert.match(second.prompt,/Operator reviewed coefficients/);
 assert.ok(!second.prompt.includes("Synthetic agent review response."));
 const done=await dispatch(root,m.id);
 assert.equal(done.steps[1].finish.status,"completed");
 const final=await M.reviewStep(root,m.id,{step:2,decision:"accept",handoff:"Review complete."});
 assert.equal(final.status,"complete");assert.equal(final.nextStep,null);
 for(const s of steps)assert.equal((await T.getTask(root,s.taskId)).status,"ready");
 assert.equal((await M.listMissions(root)).items[0].accepted,2);
 const turn=await A.getTurn(root,steps[1].sessionId,done.steps[1].finish.turnId);assert.equal(turn.start.promptSha256,second.promptSha256);
});
test("stale prompt fingerprint and incorrect step cannot dispatch",async t=>{
 const {root,m,steps}=await plan(t,["opencode"]);
 const p=await M.prepareStep(root,m.id);
 await T.changeTask(root,steps[0].taskId,{kind:"transition",revision:1,to:"in-progress",reason:"Review underway"});
 await assert.rejects(M.dispatchStep(root,m.id,{step:1,promptSha256:p.promptSha256},opts()),/prompt changed/);
 await assert.rejects(M.dispatchStep(root,m.id,{step:2,promptSha256:(await M.prepareStep(root,m.id)).promptSha256},opts()),/prompt changed/);
 assert.equal((await M.inspectMission(root,m.id)).status,"ready-to-prepare");
 assert.equal((await A.listTurns(root,steps[0].sessionId)).items.length,0);
});
test("a failed response cannot be accepted and rejection stops a mission",async t=>{
 const {root,m}=await plan(t);
 const f=await dispatch(root,m.id,opts("error"));
 assert.equal(f.steps[0].finish.status,"error");assert.equal(f.steps[0].finish.reviewable,false);
 await assert.rejects(M.reviewStep(root,m.id,{step:1,decision:"accept",handoff:"Wrong"}),/Cannot accept/);
 assert.equal((await M.reviewStep(root,m.id,{step:1,decision:"reject",handoff:"Provider error"})).status,"rejected");
 await assert.rejects(M.prepareStep(root,m.id),/no dispatchable/);
});
test("competing dispatches cannot both reserve a mission step",async t=>{
 const {root,m,steps}=await plan(t,["opencode"]),p=await M.prepareStep(root,m.id),request={step:1,promptSha256:p.promptSha256};
 const r=await Promise.allSettled([M.dispatchStep(root,m.id,request,opts()),M.dispatchStep(root,m.id,request,opts())]);
 assert.equal(r.filter(x=>x.status==="fulfilled").length,1);
 assert.equal((await A.listTurns(root,steps[0].sessionId)).items.length,1);
});
test("interrupted mission start blocks blind retry",async t=>{
 const {root,m,steps}=await plan(t,["opencode"]),p=await M.prepareStep(root,m.id);
 const record={schemaVersion:1,missionId:m.id,step:1,taskId:p.taskId,sessionId:p.sessionId,revision:p.revision,promptSha256:p.promptSha256,created:new Date().toISOString()};
 await fs.writeFile(path.join(root,".potr","missions",m.id,"step-01-start.json"),JSON.stringify(record));
 assert.equal((await M.inspectMission(root,m.id)).status,"incomplete");
 await assert.rejects(M.prepareStep(root,m.id),/no dispatchable/);
 await assert.rejects(M.reviewStep(root,m.id,{step:1,decision:"reject",handoff:"Interrupted"}),/current finished/);
 assert.equal((await A.listTurns(root,steps[0].sessionId)).items.length,0);
});
test("plan validates matching providers, distinct task IDs and prerequisite ordering",async t=>{
 const {root,steps}=await plan(t),dependent=await task(root,"codex",[steps[0].taskId]);
 const d={taskId:dependent.id,sessionId:steps[1].sessionId};
 const req=steps=>({title:"Plan",objective:"Test",steps});
 await assert.rejects(M.createMission(root,req([steps[0],steps[0]])),/distinct/);
 await assert.rejects(M.createMission(root,req([{taskId:steps[0].taskId,sessionId:steps[1].sessionId}])),/match/);
 await assert.rejects(M.createMission(root,req([d,steps[0]])),/prerequisites/);
 const blocked=await M.createMission(root,req([d]));
 await assert.rejects(M.prepareStep(root,blocked.id),/prerequisites/);
 await assert.rejects(M.inspectMission(root,"../outside"),/Invalid mission ID/);
});
test("CLI can inspect and prepare without contacting an agent; dispatch requires consent",async t=>{
 const {root,m}=await plan(t,["claude"]);
 const call=(cmd,...args)=>exec(process.execPath,[cli,cmd,"--root",root,...args],{timeout:10000,maxBuffer:1024*1024});
 const p=JSON.parse((await call("mission-prepare","--id",m.id)).stdout);
 assert.equal(p.provider,"claude");assert.match(p.promptSha256,/^[a-f0-9]{64}$/);
 await assert.rejects(call("mission-dispatch","--id",m.id,"--step","1","--hash",p.promptSha256),e=>e.code===1&&/--yes/.test(e.stderr));
 assert.equal(JSON.parse((await call("mission-inspect","--id",m.id)).stdout).status,"ready-to-prepare");
});
