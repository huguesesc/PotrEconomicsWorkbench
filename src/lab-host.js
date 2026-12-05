"use strict";
const vscode=require("vscode"),path=require("node:path");
const research=require("./research"),runner=require("./runner"),library=require("./library"),{resolveFile}=require("./workspace");
function createLab({root,send,refresh,inventory,indexed,onChange}){
  let snapshot={experiments:[],runs:[],dependencies:[],warnings:[]},zotero=null,bib=null,consented=false;
  async function load(inv){
    const warnings=[];
    const wrap=async(fn,label,fallback)=>{try{return await fn();}catch(e){warnings.push(label+": "+e.message);return fallback;}};
    const [ex,rr,deps]=await Promise.all([
      wrap(()=>research.listExperiments(root,inv),"Experiments",{items:[],warnings:[]}),
      wrap(()=>runner.listRuns(root),"Run ledger",{items:[],warnings:[]}),
      wrap(()=>research.dependencyFiles(root,inv),"Dependency files",[])
    ]);
    snapshot={experiments:ex.items,runs:rr.items,dependencies:deps,warnings:[...warnings,...ex.warnings,...rr.warnings].slice(0,16)};
    return snapshot;
  }
  async function publishState(){const inv=inventory();if(inv)await send({type:"lab",lab:await load(inv)});if(onChange)await onChange();}
  async function open(file){return vscode.commands.executeCommand("vscode.open",vscode.Uri.file(file));}
  function selectedExperiment(id){
    if(id===null||id===undefined||id==="")return null;
    if(typeof id!=="string"||!snapshot.experiments.some(e=>e.id===id))throw Error("Select an indexed experiment.");
    return indexed(id);
  }
  function selectedRun(id){
    if(id===null||id===undefined||id==="")return null;
    if(typeof id!=="string"||!snapshot.runs.some(r=>r.id===id))throw Error("Select an indexed run.");
    return id;
  }
  function chooseFiles(predicate,placeholder){
    const options=(inventory()?.files||[]).filter(predicate).map(f=>({label:f.id,description:f.kind,id:f.id}));
    if(!options.length)return Promise.resolve([]);
    return vscode.window.showQuickPick(options,{canPickMany:true,placeHolder:placeholder,matchOnDescription:true,ignoreFocusOut:true});
  }
  const handlers={
    async trackedRun(m){
      const script=indexed(m.id),experiment=selectedExperiment(m.experiment),program=runner.commandFor(script);
      const file=await resolveFile(root,script);
      if(vscode.workspace.textDocuments.some(d=>d.uri.scheme==="file"&&d.uri.fsPath===file&&d.isDirty))throw Error("Save the script or manuscript before a tracked run.");
      const chosen=await chooseFiles(f=>f.id!==script&&f.id!==experiment&&["data","script","metadata","bibliography","note","manuscript"].includes(f.kind),"Optional: select input datasets, scripts and lockfiles to hash (up to 20). Confirm with Enter.");
      if(chosen===undefined)return;
      if(chosen.length>20)throw Error("Select no more than 20 input files.");
      const ids=chosen.map(f=>indexed(f.id));
      const confirmation=await vscode.window.showWarningMessage("Run "+script+" using "+program.command+"? Potr records local stdout/stderr and selected hashes in .potr/runs. This is not a sandbox: code/rendering may modify files, execute additional code or access the network. Existing repositories should ignore .potr/ if logs must remain private.",{modal:true},"Start tracked run");
      if(confirmation!=="Start tracked run")return;
      await send({type:"notice",message:"Preparing tracked run: hashing selected inputs and checking interpreter…"});
      const result=await runner.startRun(root,{script,experiment,inputs:ids},{onFinish:async finish=>{
        await send({type:"notice",message:"Run "+finish.id+" · "+finish.status+(finish.persisted?"":" · finish record could not be saved")+(finish.lockReleased?"":" · lock release failed; inspect before retrying")});
        await refresh();await publishState();
      }});
      await send({type:"notice",message:"Tracked run started: "+result.id});
      await publishState();
    },
    async inspectRun(m){const id=selectedRun(m.id);if(!id)throw Error("Select a run.");await send({type:"runDetails",record:await runner.getRun(root,id)});},
    async openRunArtifact(m){const id=selectedRun(m.id);if(!id)throw Error("Select a run.");await open(await runner.runArtifact(root,id,m.name));},
    async cancelRun(m){
      const id=selectedRun(m.id);if(!id)throw Error("Select a running run.");
      if(await vscode.window.showWarningMessage("Signal the direct process for "+id+"? Descendant processes may continue and output files will not be rolled back.",{modal:true},"Signal process")!=="Signal process")return;
      await runner.cancelRun(root,id);await send({type:"notice",message:"Cancellation signal sent; awaiting process exit."});
    },
    async compareEstimates(){
      const picked=await chooseFiles(f=>/\.csv$/i.test(f.id),"Select one to four CSV files with term, estimate and std_error columns.");
      if(!picked||!picked.length)return;
      await send({type:"estimateComparison",comparison:await research.compareEstimates(root,picked.map(f=>indexed(f.id)))});
    },
    async newHandoff(m){
      const experiment=selectedExperiment(m.experiment),runId=selectedRun(m.runId);
      const goal=await vscode.window.showInputBox({prompt:"Objective for the next researcher or AI agent",placeHolder:"Review the specification and propose falsification tests",ignoreFocusOut:true,validateInput:v=>v.trim().length===0?"Enter an objective.":v.length>4000?"Maximum 4000 characters.":undefined});
      if(!goal)return;
      const file=await research.handoff(root,{experiment,runId,goal});
      await open(file);await refresh();
    },
    async readBibliography(m){
      bib=await library.bibliography(root,indexed(m.id));
      await send({type:"bibliography",bibliography:bib});
    },
    async importBibliography(){
      const chosen=await vscode.window.showOpenDialog({canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{BibTeX:["bib"]},openLabel:"Import local BibTeX export"});
      if(!chosen?.length)return;
      if(chosen[0].scheme!=="file")throw Error("Choose a local file.");
      const file=await library.importBibtex(root,chosen[0].fsPath);
      await refresh();
      const id=path.relative(await require("node:fs/promises").realpath(root),file).split(path.sep).join("/");
      bib=await library.bibliography(root,id);await send({type:"bibliography",bibliography:bib});
      await send({type:"notice",message:"Imported original BibTeX bytes without overwriting existing bibliographies."});
    },
    async copyCitation(m){
      if(typeof m.key!=="string"||!bib?.items.some(item=>item.key===m.key&&!item.duplicate))throw Error("Select a unique citation key from the current bibliography.");
      await vscode.env.clipboard.writeText("@"+m.key);
      await send({type:"notice",message:"Copied the existing citation key."});
    },
    async readZotero(m){
      if(!consented){
        if(await vscode.window.showInformationMessage("Read bibliographic metadata from the Zotero desktop app on this computer? Potr sends a read-only loopback request. Nothing is imported or sent to an AI provider automatically.",{modal:true},"Read Zotero")!=="Read Zotero")return;
        consented=true;
      }
      zotero=await library.localZotero({query:m.query??"",start:m.start??0});
      await send({type:"zotero",zotero});
    },
    async saveZotero(){
      if(!zotero?.items.length)throw Error("Load a Zotero page first.");
      const picked=await vscode.window.showQuickPick(zotero.items.map(i=>({label:i.title||"(Untitled)",description:i.authors,detail:i.key,item:i})),{canPickMany:true,placeHolder:"Select metadata to save as a local snapshot (not a BibTeX export)."});
      if(!picked?.length)return;
      const file=await library.snapshotZotero(root,picked.map(p=>p.item));
      await open(file);await refresh();
      await send({type:"notice",message:"Saved selected Zotero metadata locally. No Zotero records were modified."});
    },
    async probeEnvironment(){await send({type:"notice",message:"Checking installed command-line tools…"});await send({type:"environment",versions:await runner.toolVersions(root)});}
  };
  return {load,handlers,snapshot:()=>snapshot};
}
module.exports={createLab};
