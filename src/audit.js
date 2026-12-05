"use strict";
const {getRun,hashInput}=require("./runner"),{safeRelative}=require("./workspace");
const SHA=/^[a-f0-9]{64}$/;
async function verifyRun(root,id){
  const record=await getRun(root,id),inputs=record.start.inputs;
  if(inputs.length<1||inputs.length>22)throw Error("Invalid declared input count.");
  const seen=new Set(),results=[];
  for(const input of inputs){
    if(!input||typeof input.id!=="string"||!SHA.test(input.sha256)||!Number.isSafeInteger(input.bytes)||input.bytes<0||seen.has(input.id))throw Error("Invalid or duplicate recorded input.");
    safeRelative(input.id);seen.add(input.id);
    try{
      const current=await hashInput(root,input.id);
      results.push({id:input.id,expected:input.sha256,observed:current.sha256,expectedBytes:input.bytes,observedBytes:current.bytes,status:current.sha256===input.sha256&&current.bytes===input.bytes?"unchanged":"changed"});
    }catch(e){
      results.push({id:input.id,expected:input.sha256,observed:null,expectedBytes:input.bytes,observedBytes:null,status:e.code==="ENOENT"?"missing":"unreadable",reason:e.code==="ENOENT"?"File not found":String(e.message).slice(0,240)});
    }
  }
  if(!seen.has(record.start.script))throw Error("Run record lacks the script hash.");
  const counts={unchanged:0,changed:0,missing:0,unreadable:0};
  for(const item of results)counts[item.status]++;
  return {id,status:record.status,checkedAt:new Date().toISOString(),allMatch:counts.unchanged===results.length,counts,inputs:results,notice:"Checks current bytes against recorded declared input hashes. Does not verify undeclared inputs, outputs, runtime equivalence or scientific validity."};
}
module.exports={verifyRun};
