"use strict";
const path=require("node:path");
const {agents,agentById}=require("./agents");
function normalize(value,platform=process.platform){
  if(typeof value!=="string"||!value)return null;
  const p=platform==="win32"?path.win32:path.posix;if(!p.isAbsolute(value))return null;
  const normalized=p.resolve(value);return platform==="win32"?normalized.toLowerCase():normalized;
}
function terminalScope(terminal,root,platform=process.platform){
  const cwd=terminal.creationOptions?.cwd;
  const value=typeof cwd==="string"?cwd:cwd?.scheme==="file"?cwd.fsPath:null;
  const a=normalize(value,platform),b=normalize(root,platform);
  return !a||!b?"unknown":a===b?"project":"other";
}
function createSessionRegistry(window){
  let counter=0;const ids=new Map(),metadata=new WeakMap();
  function register(t,provider="shell"){
    if(provider!=="shell"&&!agentById(provider))throw Error("Unknown provider.");
    metadata.set(t,{provider});return t;
  }
  function list(root){
    const visible=window.terminals;
    for(const [t] of ids)if(!visible.includes(t))ids.delete(t);
    for(const t of visible)if(!ids.has(t))ids.set(t,"terminal-"+(++counter));
    return visible.map(t=>({id:ids.get(t),name:String(t.name).slice(0,200),active:t===window.activeTerminal,scope:terminalScope(t,root),provider:metadata.get(t)?.provider||null})).filter(t=>t.scope!=="other").sort((a,b)=>Number(b.scope==="project")-Number(a.scope==="project")||a.name.localeCompare(b.name));
  }
  function focus(root,id){
    if(!list(root).some(t=>t.id===id))throw Error("Terminal is closed or belongs to another project.");
    const terminal=[...ids].find(([,value])=>value===id)?.[0];
    if(!terminal||!window.terminals.includes(terminal))throw Error("Terminal is no longer available.");
    terminal.show();return true;
  }
  return {register,list,focus,providers:agents.map(a=>({id:a.id,label:a.label}))};
}
module.exports={normalize,terminalScope,createSessionRegistry};
