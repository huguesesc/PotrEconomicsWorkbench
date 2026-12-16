"use strict";
// Pure coefficient comparison model. Plot supplied uncertainty only.
function coefficientView(comparison,term,limit=16){
  const all=comparison.files.flatMap(f=>f.rows.map(row=>({...row,source:f.id})));
  const terms=[...new Set(all.map(r=>r.term))].sort((a,b)=>a.localeCompare(b));
  const selected=terms.includes(term)?term:terms.find(t=>!["(Intercept)","Intercept","const"].includes(t))||terms[0]||"";
  const matching=all.filter(r=>r.term===selected);
  const rows=matching.slice(0,limit);
  const values=rows.flatMap(r=>[r.estimate,...(Number.isFinite(r.ciLower)&&Number.isFinite(r.ciUpper)?[r.ciLower,r.ciUpper]:[])]);
  const scale=Math.max(1e-300,...values.map(Math.abs));
  const lo=Math.min(0,...values.map(v=>v/scale)),hi=Math.max(0,...values.map(v=>v/scale));
  const lower=lo===hi?-1:lo,upper=lo===hi?1:hi;
  const fraction=x=>(x/scale-lower)/(upper-lower);
  return {terms,selected,total:matching.length,rows:rows.map(r=>({...r,point:fraction(r.estimate),interval:Number.isFinite(r.ciLower)&&Number.isFinite(r.ciUpper)?[fraction(r.ciLower),fraction(r.ciUpper)]:null})),zero:fraction(0),min:lower*scale,max:upper*scale,notice:"Supplied intervals only; compare estimates only after checking estimands, units, samples and inference."};
}
if(typeof module==="object"&&module.exports)module.exports={coefficientView};
else window.PotrCoefficients={coefficientView};
