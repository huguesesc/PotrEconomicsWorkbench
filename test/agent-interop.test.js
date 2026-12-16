"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const {startTransport,MAX_REPLY}=require("../src/acp"),ledger=require("../src/agent-ledger"),tasks=require("../src/tasks"),{initializeProject}=require("../src/project");
const peer=path.join(__dirname,"fixtures","acp-peer.js"),cli=path.join(__dirname,"../src/cli.js"),exec=promisify(execFile);
const factory=(mode="normal",requestMs=5000)=>(cwd,signal)=>startTransport(process.execPath,[peer,mode],{cwd,signal,requestMs});
const options=(mode="normal",signal)=>({authorized:true,transportFactory:factory(mode),signal});
async function project(t){const p=await fs.mkdtemp(path.join(os.tmpdir(),"potr-acp-"));t.after(()=>fs.rm(p,{recursive:true,force:true}));return initializeProject(p,"demo");}
test("real ACP subprocess negotiates v1, loads session, rejects client tools and captures only agent text",async t=>{
  const root=await project(t),transport=factory()(root);
  try{
    assert.deepEqual(await transport.initialize(),{loadSession:true,agentVersion:"synthetic-1"});
    const id=await transport.newSession();assert.equal(id,"synthetic-provider-session");
    await transport.loadSession(id);
    const result=await transport.prompt("Review synthetic evidence.");
    assert.equal(result.stopReason,"end_turn");assert.equal(result.response,"Synthetic agent review response.");
    assert.equal(result.permissionRequestsDenied,1);assert.equal(result.responseTruncated,false);
  }finally{assert.equal(await transport.close(),true);}
});
test("unsupported protocol version and malformed stdout fail closed",async t=>{
  const root=await project(t),bad=factory("version")(root);
  try{await assert.rejects(bad.initialize(),/ACP v1/);}finally{await bad.close();}
  const transport=factory("malformed")(root);
  try{await transport.initialize();await transport.newSession();await assert.rejects(transport.prompt("Test"),/Invalid JSON/);}finally{assert.equal(await transport.close(),true);}
});
test("transport bounds response and does not preserve provider thought, replay or raw error text",async t=>{
  const root=await project(t);
  for(const mode of ["large","error"]){
    const tr=factory(mode)(root);
    try{
      await tr.initialize();await tr.newSession();
      if(mode==="large"){const r=await tr.prompt("Test");assert.equal(r.responseTruncated,true);assert.ok(Buffer.byteLength(r.response)<=MAX_REPLY);}
      else{await assert.rejects(tr.prompt("Test"),e=>e.code==="rpc"&&!e.message.includes("SENSITIVE"));assert.equal(tr.partial().response,"Partial before error.");}
    }finally{await tr.close();}
  }
});
test("managed sessions require authorization and support actual subprocess reconnect with persistent history",async t=>{
  const root=await project(t);
  await assert.rejects(ledger.createSession(root,"opencode",{transportFactory:factory()}),/authorization/);
  await assert.rejects(ledger.createSession(root,"unknown",options()),/Unsupported managed provider/);
  const s=await ledger.createSession(root,"opencode",options());
  const message="Review synthetic regression, not personal data.";
  await assert.rejects(ledger.sendTurn(root,s.id,{message},{transportFactory:factory()}),/authorization/);
  const a=await ledger.sendTurn(root,s.id,{message},options()),b=await ledger.sendTurn(root,s.id,{message:"Continue."},options());
  assert.equal(a.status,"completed");assert.equal(a.finish.processExited,true);assert.notEqual(a.start.id,b.start.id);
  assert.equal(a.start.promptSha256,crypto.createHash("sha256").update(message).digest("hex"));
  assert.equal((await ledger.listSessions(root)).items[0].turns,2);
  assert.equal((await ledger.listTurns(root,s.id)).items.length,2);
  assert.equal((await ledger.getTurn(root,s.id,a.start.id)).finish.response,"Synthetic agent review response.");
  const start=await fs.readFile(path.join(root,".potr","agent-sessions",s.id,a.start.id,"start.json"),"utf8");assert.ok(!start.includes(message));
  await assert.rejects(ledger.getSession(root,"../outside"));
});
test("task-linked prompts enforce assignment, state, revision and reviewed fingerprint without advancing task",async t=>{
  const root=await project(t),s=await ledger.createSession(root,"opencode",options());
  const task=await tasks.createTask(root,{title:"Review synthetic baseline",goal:"Check sample",criteria:"Report limitations",assignee:"opencode"});
  await assert.rejects(ledger.taskPrompt(root,task.id,0),/ready/);
  await tasks.changeTask(root,task.id,{kind:"transition",revision:0,to:"ready",reason:"Inputs checked"});
  await assert.rejects(ledger.taskPrompt(root,task.id,0),/revision changed/);
  const text=await ledger.taskPrompt(root,task.id,1);
  assert.match(text,/Check sample/);
  await assert.rejects(ledger.sendTurn(root,s.id,{taskId:task.id,revision:1,expectedHash:"bad"},options()),/Reviewed prompt changed/);
  const result=await ledger.sendTurn(root,s.id,{taskId:task.id,revision:1,expectedHash:crypto.createHash("sha256").update(text).digest("hex")},options());
  assert.equal(result.start.taskId,task.id);assert.equal(result.start.taskRevision,1);assert.equal((await tasks.getTask(root,task.id)).status,"ready");
});
test("session lock rejects competing managed turn and cancellation persists outcome",async t=>{
  const root=await project(t),s=await ledger.createSession(root,"opencode",options()),controller=new AbortController();
  const first=ledger.sendTurn(root,s.id,{message:"Hold"},options("hold",controller.signal));
  try{
    for(let i=0;i<100;i++){if((await ledger.listSessions(root)).items[0].locked)break;await new Promise(r=>setTimeout(r,20));}
    await assert.rejects(ledger.sendTurn(root,s.id,{message:"Competing"},options()),/locked/);
    controller.abort();const result=await first;assert.equal(result.status,"cancelled");assert.equal(result.finish.processExited,true);
    assert.equal((await ledger.listSessions(root)).items[0].locked,false);
  }finally{controller.abort();await first;}
});
test("agent RPC failures, refusals and unsupported session loading are distinguished from completed turns",async t=>{
  const root=await project(t),s=await ledger.createSession(root,"opencode",options());
  const error=await ledger.sendTurn(root,s.id,{message:"Test"},options("error"));
  assert.equal(error.status,"error");assert.equal(error.finish.errorCode,"rpc");assert.equal(error.finish.response,"Partial before error.");
  const refusal=await ledger.sendTurn(root,s.id,{message:"Test"},options("refusal"));assert.equal(refusal.status,"stopped");assert.equal(refusal.finish.stopReason,"refusal");
  const no=await ledger.createSession(root,"opencode",options("no-load"));assert.equal(no.loadSupported,false);
  await assert.rejects(ledger.sendTurn(root,no.id,{message:"Test"},options()),/did not advertise/);
});
test("managed session record cannot be resumed from copied project location",async t=>{
  const root=await project(t),s=await ledger.createSession(root,"opencode",options()),copy=path.join(path.dirname(root),"copy");
  await fs.cp(root,copy,{recursive:true});await assert.rejects(ledger.getSession(copy,s.id),/project moved/);
});
test("CLI refuses unapproved agent calls and reads existing fixture-backed records",async t=>{
  const root=await project(t),s=await ledger.createSession(root,"opencode",options()),r=await ledger.sendTurn(root,s.id,{message:"Test"},options());
  const call=(cmd,...args)=>exec(process.execPath,[cli,cmd,"--root",root,...args],{timeout:10000,maxBuffer:1024*1024});
  await assert.rejects(call("agent-new","--provider","opencode"),e=>e.code===1&&/--yes/.test(e.stderr));
  await assert.rejects(call("agent-turn","--id",s.id,"--message","Test"),e=>e.code===1&&/--yes/.test(e.stderr));
  assert.equal(JSON.parse((await call("agent-list")).stdout).items[0].id,s.id);
  assert.equal(JSON.parse((await call("agent-read","--id",s.id,"--turn",r.start.id)).stdout).finish.response,"Synthetic agent review response.");
});

test("provider catalog and session routing keep provider identity separate",async t=>{
 const root=await project(t),seen=[];
 const opts={authorized:true,transportFactory:(cwd,signal,provider)=>{seen.push(provider);return factory()(cwd,signal);}};
 for(const provider of ["codex","claude"]){
  const s=await ledger.createSession(root,provider,opts);
  assert.equal(s.provider,provider);
  const task=await tasks.createTask(root,{title:"Independent review",goal:"Check model",criteria:"Return limitations",assignee:provider});
  await tasks.changeTask(root,task.id,{kind:"transition",revision:0,to:"ready",reason:"Reviewed"});
  await assert.rejects(ledger.taskPrompt(root,task.id,1,"opencode"),/Assign/);
  const result=await ledger.sendTurn(root,s.id,{taskId:task.id,revision:1},opts);
  assert.equal(result.status,"completed");
 }
 assert.deepEqual(seen,["codex","codex","claude","claude"]);
});
test("provider catalog rejects arbitrary executable identifiers",()=>{
 const {providerSpec}=require("../src/agent-providers");
 assert.deepEqual(providerSpec("opencode").args,["acp"]);
 assert.equal(providerSpec("codex").binary,"codex-acp");
 assert.equal(providerSpec("claude").binary,"claude-agent-acp");
 for(const id of ["constructor","__proto__","../agent","grok"])assert.throws(()=>providerSpec(id),/Unsupported/);
});
