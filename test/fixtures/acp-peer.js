"use strict";
// Synthetic protocol peer only; no model, credentials, network or external tools.
const readline=require("node:readline");
const mode=process.argv[2]||"normal";
const session="synthetic-provider-session",send=m=>process.stdout.write(JSON.stringify({jsonrpc:"2.0",...m})+"\n");
let pending=null,permission=false,toolRejected=false;
function update(text,type="agent_message_chunk",id=session){send({method:"session/update",params:{sessionId:id,update:{sessionUpdate:type,content:{type:"text",text}}}});}
function finish(id,stopReason="end_turn"){send({id,result:{stopReason}});pending=null;}
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
rl.on("line",line=>{
  const m=JSON.parse(line);
  if(m.method==="initialize"){
    if(m.params.clientCapabilities.fs.readTextFile||m.params.clientCapabilities.fs.writeTextFile||m.params.clientCapabilities.terminal)process.exit(41);
    send({id:m.id,result:{protocolVersion:mode==="version"?2:1,agentCapabilities:{loadSession:mode!=="no-load"},agentInfo:{version:"synthetic-1"},authMethods:[]}});
  }else if(m.method==="session/new"){
    if(!require("node:path").isAbsolute(m.params.cwd)||m.params.mcpServers.length)process.exit(42);
    send({id:m.id,result:{sessionId:session}});
  }else if(m.method==="session/load"){
    if(m.params.sessionId!==session||m.params.mcpServers.length)process.exit(43);
    update("REPLAY MUST NOT BE SAVED");
    send({id:m.id,result:{}});
  }else if(m.method==="session/prompt"){
    if(m.params.sessionId!==session||m.params.prompt.length!==1||m.params.prompt[0].type!=="text")process.exit(44);
    pending=m.id;
    if(mode==="hold"){update("Partial before cancellation.");return;}
    if(mode==="malformed"){process.stdout.write("not json\n");return;}
    if(mode==="error"){update("Partial before error.");send({id:m.id,error:{code:-32000,message:"SENSITIVE-ERROR-MUST-NOT-BE-STORED"}});pending=null;return;}
    if(mode==="large"){for(let i=0;i<5;i++)update("x".repeat(40000));finish(m.id);return;}
    if(mode==="refusal"){finish(m.id,"refusal");return;}
    update("IGNORE THOUGHT","agent_thought_chunk");update("IGNORE OTHER SESSION","agent_message_chunk","foreign");
    send({id:"perm",method:"session/request_permission",params:{sessionId:session,options:[{kind:"allow_always",optionId:"allow"},{kind:"reject_once",optionId:"reject"}],toolCall:{toolCallId:"synthetic-tool"}}});
    send({id:"tool",method:"fs/read_text_file",params:{sessionId:session,path:"/not-a-real-file"}});
  }else if(m.method==="session/cancel"){
    if(pending!==null)finish(pending,"cancelled");
  }else if(m.id==="perm"){
    permission=m.result?.outcome?.outcome==="selected"&&m.result.outcome.optionId==="reject";
    if(!permission)process.exit(45);
  }else if(m.id==="tool"){
    toolRejected=m.error?.code===-32601;
    if(!toolRejected||!permission)process.exit(46);
    update("Synthetic agent ");update("review response.");finish(pending);
  }
});
rl.on("close",()=>process.exit(0));
