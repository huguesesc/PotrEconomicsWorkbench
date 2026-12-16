"use strict";
const vscode=require("vscode"),path=require("node:path"),fs=require("node:fs/promises");
const runner=require("./runner"),{validateOutputs}=require("./outputs"),{resolveFile}=require("./workspace");
function parseOutputText(text,inputs){
  if(typeof text!=="string")throw Error("Invalid output paths.");
  const values=validateOutputs(text.split(",").map(s=>s.trim()).filter(Boolean),inputs);
  if(values.some(id=>id.split("/").some(part=>part.includes("{run_id}")&&part!=="{run_id}")))throw Error("Use {run_id} as a complete path component.");
  return values;
}
async function prepareRun({root,script,experiment=null,inventory,isCurrent=()=>true}){
  const program=runner.commandFor(script);
  const canonical=await fs.realpath(root);
  async function checkSaved(ids){
    const paths=await Promise.all(ids.map(id=>resolveFile(root,id)));
    const norm=s=>process.platform==="win32"?path.normalize(s).toLowerCase():path.normalize(s);
    const selected=new Set(paths.map(norm));
    for(const doc of vscode.workspace.textDocuments){
      if(doc.uri.scheme!=="file"||!doc.isDirty)continue;
      let real=doc.uri.fsPath;try{real=await fs.realpath(real);}catch{}
      if(selected.has(norm(real)))throw Error("Save declared input before running: "+path.relative(canonical,real));
    }
  }
  await checkSaved([script,...(experiment?[experiment]:[])]);
  const options=inventory.files.filter(f=>f.id!==script&&f.id!==experiment&&["data","script","metadata","bibliography","note","manuscript"].includes(f.kind)).map(f=>({label:f.id,description:f.kind,id:f.id}));
  const chosen=options.length?await vscode.window.showQuickPick(options,{canPickMany:true,placeHolder:"Optional: select input datasets, scripts and lockfiles to hash (up to 20). Confirm with Enter.",matchOnDescription:true,ignoreFocusOut:true}):[];
  if(chosen===undefined||!isCurrent())return null;
  if(chosen.length>20)throw Error("Select no more than 20 input files.");
  const inputs=chosen.map(f=>f.id),all=[script,...inputs,...(experiment?[experiment]:[])];
  const text=await vscode.window.showInputBox({prompt:"Optional expected output files under outputs/ (comma-separated; may not exist yet)",placeHolder:"outputs/{run_id}/baseline.csv, outputs/figure.png",ignoreFocusOut:true,validateInput:v=>{try{parseOutputText(v,all);}catch(e){return e.message;}return undefined;}});
  if(text===undefined||!isCurrent())return null;
  const outputs=parseOutputText(text,all);
  const confirmed=await vscode.window.showWarningMessage("Run "+script+" using "+program.command+"? Potr records "+all.length+" declared input hashes, "+outputs.length+" expected outputs before/after, and local logs in .potr/runs. This is not a sandbox: code can modify files, execute additional code or access the network. Existing output files are not backed up. Keep private logs out of Git.",{modal:true},"Start tracked run");
  if(confirmed!=="Start tracked run"||!isCurrent())return null;
  await checkSaved(all);
  if(!isCurrent()||!vscode.workspace.isTrusted||vscode.env.remoteName)throw Error("A trusted local project is required.");
  return {script,experiment,inputs,outputs};
}
module.exports={prepareRun,parseOutputText};
