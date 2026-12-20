"use strict";
// Pure coefficient comparison model. Plot supplied uncertainty only.
function coefficientView(comparison,term,limit=16){
  const all=comparison.files.flatMap(f=>f.rows.map(row=>({...row,source:f.id})));
  const isDeclared=r=>r.termRole==="intercept";
  const hasDeclared=all.some(isDeclared);
  const raw=[...new Set(all.filter(r=>!isDeclared(r)).map(r=>r.term))].sort((a,b)=>a.localeCompare(b));
  // Keep the raw-label namespace separate: no string (even "Intercept (declared)") names a role.
  const groups=raw.map(t=>({selector:t,label:hasDeclared?"Term: "+t:t}));
  if(hasDeclared)groups.push({selector:{role:"intercept"},label:"Intercept (declared)"});
  const terms=groups.map(g=>g.label);
  let index=typeof term==="string"?raw.indexOf(term):term?.role==="intercept"&&hasDeclared?raw.length:-1;
  if(index<0){
    // Retain the old initial choice on legacy files. With an explicit role, names are just names.
    const preferred=hasDeclared?0:raw.findIndex(t=>!["(Intercept)","Intercept","const"].includes(t));
    index=groups.length?Math.max(0,preferred):-1;
  }
  const selected=groups[index]?.selector??"",selectedLabel=groups[index]?.label??"";
  const matching=all.filter(r=>typeof selected==="string"?!isDeclared(r)&&r.term===selected:isDeclared(r));
  const rows=matching.slice(0,limit);
  const values=rows.flatMap(r=>[r.estimate,...(Number.isFinite(r.ciLower)&&Number.isFinite(r.ciUpper)?[r.ciLower,r.ciUpper]:[])]);
  const scale=(Math.max(0,...values.map(Math.abs))||1);
  const lo=Math.min(0,...values.map(v=>v/scale)),hi=Math.max(0,...values.map(v=>v/scale));
  const lower=lo===hi?-1:lo,upper=lo===hi?1:hi;
  const fraction=x=>(x/scale-lower)/(upper-lower);
  return {terms,groups,selected,selectedLabel,selectedIndex:index,total:matching.length,rows:rows.map(r=>({...r,point:fraction(r.estimate),interval:Number.isFinite(r.ciLower)&&Number.isFinite(r.ciUpper)?[fraction(r.ciLower),fraction(r.ciUpper)]:null})),zero:fraction(0),min:lower*scale,max:upper*scale,notice:"Supplied intervals only; compare estimates only after checking estimands, units, samples and inference."};
}
if(typeof module==="object"&&module.exports)module.exports={coefficientView};
else window.PotrCoefficients={coefficientView};
