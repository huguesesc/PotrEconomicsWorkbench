"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parseEstimates}=require("../src/research"),{coefficientView}=require("../media/coefficients");
const table=(id,data)=>({id,rows:parseEstimates(data)});
const base="model,term,estimate,std_error", tagged=base+",potr_term_role";
test("opt-in alignments preserve raw terms and values and avoid literal-label collisions",()=>{
  const files=[table("R",tagged+"\nM,(Intercept),10,1,intercept\nM,const,2,.2,\nM,Intercept (declared),3,.2,\nM,x,4,.2,"),
               table("P",tagged+"\nM,const,9,.8,intercept\nM,x,5,.3,"),
               table("L",base+"\nM,(Intercept),7,1\nM,const,8,2")];
  const view=t=>coefficientView({files},t);
  assert.deepEqual(view({role:"intercept"}).rows.map(r=>[r.source,r.term,r.estimate,r.stdError,r.interval]),[
    ["R","(Intercept)",10,1,null],["P","const",9,.8,null]]);
  assert.deepEqual(view("const").rows.map(r=>[r.source,r.estimate]),[["R",2],["L",8]]);
  assert.deepEqual(view("(Intercept)").rows.map(r=>r.source),["L"]);
  assert.deepEqual(view("Intercept (declared)").rows.map(r=>r.estimate),[3]);
  assert.deepEqual(view("x").rows.map(r=>r.estimate),[4,5]);
  const v=view({role:"intercept"});
  assert.equal(new Set(v.terms).size,v.terms.length);
  assert.deepEqual(v.groups[v.selectedIndex].selector,{role:"intercept"});
});
test("legacy files keep the exact labels, default selection and separate intercept spellings",()=>{
  const c={files:[table("A",base+"\nA,(Intercept),2,1\nA,x,4,1"),table("B",base+"\nB,const,2,1\nB,x,4,1")]};
  const v=coefficientView(c,"");assert.equal(v.selected,"x");assert.deepEqual(new Set(v.terms),new Set(["(Intercept)","const","x"]));
  assert.equal(coefficientView(c,"const").total,1);
});
test("invalid roles and multiple declarations in one model are rejected",()=>{
  assert.throws(()=>table("bad",tagged+"\nA,x,2,1,constant"),/Unknown potr_term_role/);
  assert.throws(()=>table("bad",tagged+"\nA,a,2,1,intercept\nA,b,2,1,intercept"),/Multiple declared/);
  assert.equal(table("ok",tagged+"\nA,a,2,1,intercept\nB,b,2,1,intercept").rows.length,2);
});
