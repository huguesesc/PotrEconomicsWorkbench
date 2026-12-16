"use strict";
const {spawn}=require("node:child_process"),{StringDecoder}=require("node:string_decoder");
const MAX_LINE=1024*1024,MAX_WIRE=24*1024*1024,MAX_REPLY=128*1024;
const STOP=new Set(["end_turn","max_tokens","max_turn_requests","refusal","cancelled"]);
function error(code,message){const e=Error(message);e.code=code;return e;}
function validSessionId(id){return typeof id==="string"&&id.length>0&&id.length<=512&&!/[\x00-\x1f\x7f]/.test(id);}
function startTransport(command,args,{cwd,signal,requestMs=300000}={}){
  const child=spawn(command,args,{cwd,shell:false,windowsHide:true,stdio:["pipe","pipe","pipe"]});
  let pending=new Map(),sequence=0,dead=null,closed=false,buffer="",wire=0,sessionId=null,collect=false,reply="",replyBytes=0,truncated=false,denied=0,abortTimer=null;
  const decoder=new StringDecoder("utf8");
  let exitResolve;const exited=new Promise(r=>exitResolve=r);
  function fail(e){if(dead)return;dead=e;for(const p of pending.values()){clearTimeout(p.timer);p.reject(e);}pending.clear();}
  function send(message){
    if(dead||closed)throw dead||error("closed","ACP transport closed.");
    child.stdin.write(JSON.stringify({jsonrpc:"2.0",...message})+"\n",e=>{if(e)fail(error("write","ACP transport write failed."));});
  }
  function stop(e){fail(e);try{child.kill();}catch{}}
  function receive(m){
    if(!m||m.jsonrpc!=="2.0"||Array.isArray(m))throw error("protocol","Invalid ACP envelope.");
    if(typeof m.method==="string"){
      if(Object.hasOwn(m,"id")){
        if(!["string","number"].includes(typeof m.id))throw error("protocol","Invalid ACP request ID.");
        if(m.method==="session/request_permission"){
          denied++;
          const options=m.params?.sessionId===sessionId&&Array.isArray(m.params?.options)?m.params.options:[];
          const reject=options.find(o=>o?.kind==="reject_once"&&typeof o.optionId==="string");
          send({id:m.id,result:{outcome:reject?{outcome:"selected",optionId:reject.optionId}:{outcome:"cancelled"}}});
        }else send({id:m.id,error:{code:-32601,message:"Potr does not expose client tools."}});
      }else if(collect&&m.method==="session/update"&&m.params?.sessionId===sessionId){
        const u=m.params.update;
        if(u?.sessionUpdate==="agent_message_chunk"&&u.content?.type==="text"&&typeof u.content.text==="string"){
          const text=u.content.text,n=Buffer.byteLength(text);
          if(!truncated&&replyBytes+n<=MAX_REPLY){reply+=text;replyBytes+=n;}
          else truncated=true;
        }
      }
      return;
    }
    const p=pending.get(m.id);if(!p)throw error("protocol","Unexpected ACP response ID.");
    if(Object.hasOwn(m,"result")===Object.hasOwn(m,"error"))throw error("protocol","Invalid ACP response.");
    pending.delete(m.id);clearTimeout(p.timer);
    if(Object.hasOwn(m,"error"))p.reject(error("rpc","Agent rejected "+p.method+" (RPC "+(Number.isInteger(m.error?.code)?m.error.code:"unknown")+"). Check the installed agent and authentication in its own terminal."));
    else p.resolve(m.result);
  }
  child.stdout.on("data",chunk=>{
    if(dead)return;
    try{
      wire+=chunk.length;if(wire>MAX_WIRE)throw error("limit","ACP response exceeded transport byte limit.");
      buffer+=decoder.write(chunk);
      for(let pos;(pos=buffer.indexOf("\n"))>=0;){
        const line=buffer.slice(0,pos).trim();buffer=buffer.slice(pos+1);
        if(Buffer.byteLength(line)>MAX_LINE)throw error("limit","ACP message exceeded line limit.");
        if(line)receive(JSON.parse(line));
      }
      if(Buffer.byteLength(buffer)>MAX_LINE)throw error("limit","ACP line exceeded size limit.");
    }catch(e){stop(e.code?e:error("protocol","Invalid JSON on ACP stdout."));}
  });
  // Drain but do not retain provider stderr; it may contain sensitive details.
  child.stderr.resume();child.stdin.on("error",()=>{if(!closed)fail(error("write","ACP stdin closed unexpectedly."));});
  child.once("error",()=>fail(error("launch","Unable to start the installed ACP executable.")));
  child.once("close",()=>{closed=true;exitResolve(true);fail(error("closed","ACP process exited before a pending response."));});
  function request(method,params,ms=requestMs){
    if(dead||closed)return Promise.reject(dead||error("closed","ACP process closed."));
    return new Promise((resolve,reject)=>{
      const id=++sequence,timer=setTimeout(()=>stop(error("timeout","ACP request timed out: "+method)),ms);
      pending.set(id,{method,resolve,reject,timer});
      try{send({id,method,params});}catch(e){clearTimeout(timer);pending.delete(id);reject(e);}
    });
  }
  function cancel(){
    if(dead||closed)return;
    if(collect&&sessionId){
      try{send({method:"session/cancel",params:{sessionId}});}catch{}
      abortTimer=setTimeout(()=>stop(error("cancelled","ACP cancellation grace period expired.")),3000);
    }else stop(error("cancelled","ACP operation cancelled."));
  }
  signal?.addEventListener("abort",cancel,{once:true});if(signal?.aborted)cancel();
  async function initialize(){
    const init=await request("initialize",{protocolVersion:1,clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false},clientInfo:{name:"potr",title:"Potr Economics Workbench",version:"0.9.0"}},20000);
    if(init?.protocolVersion!==1)throw error("version","Agent did not negotiate ACP v1.");
    return {loadSession:init.agentCapabilities?.loadSession===true,agentVersion:typeof init.agentInfo?.version==="string"?init.agentInfo.version.slice(0,100):null};
  }
  async function newSession(){
    const result=await request("session/new",{cwd,mcpServers:[]},30000);
    if(!validSessionId(result?.sessionId))throw error("protocol","Invalid agent session identity.");
    sessionId=result.sessionId;return sessionId;
  }
  async function loadSession(id){
    if(!validSessionId(id))throw error("session","Invalid saved session ID.");
    sessionId=id;
    await request("session/load",{cwd,sessionId:id,mcpServers:[]},60000);
  }
  async function prompt(text){
    if(!sessionId)throw error("session","No ACP session.");
    if(signal?.aborted)throw error("cancelled","Cancelled before sending prompt.");
    if(typeof text!=="string"||!text.trim()||Buffer.byteLength(text)>MAX_REPLY)throw error("prompt","Prompt must be nonempty and at most 128 KiB.");
    collect=true;reply="";replyBytes=0;truncated=false;denied=0;
    try{
      const result=await request("session/prompt",{sessionId,prompt:[{type:"text",text}]});
      if(!STOP.has(result?.stopReason))throw error("protocol","Unsupported ACP stop reason.");
      return {stopReason:signal?.aborted?"cancelled":result.stopReason,response:reply,responseTruncated:truncated,permissionRequestsDenied:denied};
    }finally{collect=false;clearTimeout(abortTimer);}
  }
  function partial(){return {response:reply,responseTruncated:truncated,permissionRequestsDenied:denied};}
  async function close(){
    clearTimeout(abortTimer);signal?.removeEventListener("abort",cancel);
    if(closed)return true;
    try{child.stdin.end();}catch{}
    async function wait(ms){let timer;try{return await Promise.race([exited,new Promise(r=>timer=setTimeout(()=>r(false),ms))]);}finally{clearTimeout(timer);}}
    if(await wait(1500))return true;
    try{child.kill();}catch{}
    if(await wait(1500))return true;
    try{child.kill("SIGKILL");}catch{}
    return wait(1500);
  }
  return {initialize,newSession,loadSession,prompt,partial,close};
}
module.exports={startTransport,validSessionId,MAX_REPLY};
