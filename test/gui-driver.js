"use strict";
// Test-only real DOM driver. Excluded from the packaged extension.
(() => {
  if(document.documentElement.dataset.potrTest!=="true")return;
  window.addEventListener("message",e=>{
    const m=e.data;if(m?.type!=="potrGuiTest")return;
    const result={id:m.id,ok:false};
    try{
      const selector=m.selector;
      const nodes=selector?[...document.querySelectorAll(selector)]:[];
      const target=m.op==="select"||m.text===undefined?nodes[0]:nodes.find(n=>n.textContent.trim()===m.text);
      if(m.op==="click"){if(!target)throw Error("Element not found: "+selector+" "+m.text);target.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,view:window}));result.ok=true;}
      else if(m.op==="select"){if(!target||target.tagName!=="SELECT"||![...target.options].some(o=>o.value===m.text))throw Error("Select option not found");target.value=m.text;target.dispatchEvent(new Event("change",{bubbles:true}));result.ok=true;}
      else if(m.op==="inspect"){result.ok=true;result.count=nodes.length;result.text=target?.textContent?.trim().slice(0,2000)||"";result.loaded=!!(target?.complete&&target?.naturalWidth>0);}
      else throw Error("Unknown GUI test operation");
    }catch(error){result.error=String(error.message||error);}
    window.dispatchEvent(new CustomEvent("potrGuiTestResult",{detail:result}));
  });
})();
