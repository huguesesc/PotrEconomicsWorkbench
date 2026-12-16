"use strict";
const vscode=require("vscode"),crypto=require("node:crypto");
const {scanWorkspace,resolveFile,previewTable,previewFigure}=require("./workspace");
const runner=require("./runner"),{listRuns}=runner,{listTasks}=require("./tasks");
const {verifyRun}=require("./audit"),{prepareRun}=require("./run-dialog");
const agentLedger=require("./agent-ledger"),missions=require("./missions"),taskLedger=require("./tasks"),workers=require("./workers");
const {listExperiments,compareEstimates}=require("./research");
const {profileDataset,installScientificKit}=require("./science");
const toolkit=require("./toolkit");
const {tabs}=require("../media/resources-model");
const {linkedAssets,markdownLink}=require("./asset-links");
const path=require("node:path");
function localRoot(uri){
  if(vscode.env.remoteName||!vscode.workspace.isTrusted)throw Error("Potr requires a trusted local workspace.");
  if(!uri||uri.scheme!=="file"||!(vscode.workspace.workspaceFolders||[]).some(f=>f.uri.fsPath===uri.fsPath))throw Error("Select an open local project folder.");
  return uri;
}
function html(webview,context){
  const testing=context.extensionMode===vscode.ExtensionMode.Test;
  const nonce=crypto.randomBytes(24).toString("hex");
  const asset=(...parts)=>webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri,...parts));
  const csp=["default-src 'none'","img-src data:","style-src "+webview.cspSource,"script-src 'nonce-"+nonce+"'"].join("; ");
  return [
    "<!doctype html><html lang='en'"+(testing?" data-potr-test='true'":"")+"><head><meta charset='utf-8'>",
    "<meta name='viewport' content='width=device-width,initial-scale=1'>",
    '<meta http-equiv="Content-Security-Policy" content="'+csp+'">',
    '<link rel="stylesheet" href="'+asset("media","resources.css")+'"><title>Potr Resources</title></head>',
    '<body><header><div class="brand"><strong>Potr</strong><span id="project">Choose a project</span></div><div class="header-actions"><button id="choose" type="button" title="Choose project">Project</button><button id="refresh" type="button" title="Refresh project files">Refresh</button></div></header>',
    '<nav id="tabs" aria-label="Resources"></nav><main id="main"><p class="empty">Reading the project inventory…</p></main><footer><span id="status" role="status">Local research workspace</span></footer>',
    '<script nonce="'+nonce+'" src="'+asset("media","resources-model.js")+'"></script>',
    '<script nonce="'+nonce+'" src="'+asset("media","coefficients.js")+'"></script>',
    '<script nonce="'+nonce+'" src="'+asset("media","resources.js")+'"></script>',
    testing?'<script nonce="'+nonce+'" src="'+asset("test","gui-driver.js")+'"></script>':"",
    '</body></html>'
  ].join("");
}
class ResourceProvider{
  constructor(context,sessions){
    this.sessions=sessions;this.agentOperation=null;
    this.context=context;this.root=null;this.view=null;this.inventory=null;this.epoch=0;this.job=null;this.dirty=true;this.timer=null;this.listeners=[];this.watchers=[];this.tab=null;
    this.listeners.push(vscode.workspace.onDidChangeWorkspaceFolders(()=>{
      if(this.root&&!(vscode.workspace.workspaceFolders||[]).some(f=>f.uri.fsPath===this.root.fsPath)){
        this.agentOperation?.controller.abort();this.root=null;this.epoch++;this.inventory=null;this.job=null;this.clearWatchers();this.send({type:"reset"});
      }
    }));
    const notify=()=>{if(this.view?.visible&&this.root)void this.publishContext();};
    this.listeners.push(vscode.window.onDidChangeActiveTextEditor(notify),vscode.window.onDidOpenTerminal(notify),vscode.window.onDidCloseTerminal(notify),vscode.window.onDidChangeActiveTerminal(notify));
    const related=uri=>this.root&&vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath===this.root.fsPath;
    this.listeners.push(vscode.workspace.onDidSaveTextDocument(d=>{if(related(d.uri))this.invalidate();}));
    this.listeners.push(vscode.workspace.onDidCreateFiles(e=>{if(e.files.some(related))this.invalidate();}));
    this.listeners.push(vscode.workspace.onDidDeleteFiles(e=>{if(e.files.some(related))this.invalidate();}));
    this.listeners.push(vscode.workspace.onDidRenameFiles(e=>{if(e.files.some(f=>related(f.oldUri)||related(f.newUri)))this.invalidate();}));
  }
  activeFile(){
    const uri=vscode.window.activeTextEditor?.document.uri;
    if(!this.root||uri?.scheme!=="file"||vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath!==this.root.fsPath)return null;
    const id=path.relative(this.root.fsPath,uri.fsPath).split(path.sep).join("/");
    return this.inventory?.files.some(f=>f.id===id)?id:null;
  }
  async publishContext(){if(!this.root)return;await this.send({type:"context",activeFile:this.activeFile(),sessions:this.sessions.list(this.root.fsPath)});}
  clearWatchers(){for(const w of this.watchers)w.dispose();this.watchers=[];}
  setRoot(uri){
    uri=localRoot(uri);
    if(this.root?.fsPath===uri.fsPath)return;
    this.agentOperation?.controller.abort();this.root=uri;this.epoch++;this.inventory=null;this.job=null;this.dirty=true;this.clearWatchers();
    this.send({type:"reset"});
    // Watch common research outputs and Markdown notes, not an unrestricted whole filesystem.
    for(const pattern of ["notes/**/*.md","outputs/**/*"]){
      const w=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(uri,pattern));
      this.watchers.push(w,w.onDidCreate(()=>this.invalidate()),w.onDidChange(()=>this.invalidate()),w.onDidDelete(()=>this.invalidate()));
    }
    if(this.view?.visible)void this.refresh();
  }
  send(message){return this.view?.webview.postMessage(message);}
  invalidate(){
    this.dirty=true;clearTimeout(this.timer);
    this.timer=setTimeout(()=>{if(this.view?.visible)void this.refresh();},650);
  }
  async refresh(){
    if(!this.root){await this.send({type:"noProject"});return;}
    if(this.job){this.dirty=true;return this.job;}
    const uri=this.root,epoch=this.epoch,rootKey=crypto.createHash("sha256").update(uri.toString()).digest("hex").slice(0,24);
    const job=(async()=>{
      this.dirty=false;await this.send({type:"busy"});
      try{
        localRoot(uri);const inventory=await scanWorkspace(uri.fsPath);
        if(this.epoch!==epoch||this.root!==uri)return;
        this.inventory=inventory;
        await this.send({type:"state",inventory,rootKey,preferredTab:this.tab});
        this.tab=null;
        await this.publishContext();
      }catch(e){if(this.epoch===epoch)await this.send({type:"error",message:e.message});}
    })();
    this.job=job;
    try{await job;}finally{
      if(this.job===job){this.job=null;if(this.dirty&&this.view?.visible){clearTimeout(this.timer);this.timer=setTimeout(()=>void this.refresh(),650);}}
    }
  }
  selectTab(tab){
    if(!tabs.includes(tab))throw Error("Unknown resource tab.");
    this.tab=tab;if(this.view?.visible){this.send({type:"selectTab",tab});}
  }
  indexed(id){
    if(typeof id!=="string"||!this.inventory?.files.some(f=>f.id===id))throw Error("File is outside the current indexed project; refresh first.");
    return id;
  }
  async resolveWebviewView(view){
    this.view=view;
    if(!this.root){
      const folders=vscode.workspace.workspaceFolders||[];
      if(folders.length===1&&folders[0].uri.scheme==="file"&&vscode.workspace.isTrusted&&!vscode.env.remoteName)this.setRoot(folders[0].uri);
    }
    const testing=this.context.extensionMode===vscode.ExtensionMode.Test;
    const roots=[vscode.Uri.joinPath(this.context.extensionUri,"media")];
    if(testing)roots.push(vscode.Uri.joinPath(this.context.extensionUri,"test"));
    view.webview.options={enableScripts:true,localResourceRoots:roots};
    const disposables=[];
    disposables.push(view.webview.onDidReceiveMessage(async m=>{
      if(!m||typeof m.type!=="string"||this.view!==view)return;
      if(testing&&m.type==="potrGuiTestResult")return;
      const messageEpoch=this.epoch;
      try{
        if(m.type==="choose"){await vscode.commands.executeCommand("potr.chooseResourceProject");return;}
        if(m.type==="ready"||m.type==="refresh"){await this.refresh();return;}
        const uri=localRoot(this.root),root=uri.fsPath,epoch=this.epoch;
        const valid=()=>this.view===view&&this.epoch===epoch;
        const commands={newNote:"potr.newNote",newExperiment:"potr.newExperiment",agent:"potr.launchAgent",shell:"potr.newTerminal",dashboard:"potr.openDashboard",livePlots:"potr.showNativePlots",variables:"potr.openVariables",console:"potr.openConsole",restore:"potr.restoreNativeLayout",explorer:"workbench.view.explorer",runSelection:"potr.runSelection"};
        if(Object.hasOwn(commands,m.type)){
          await vscode.commands.executeCommand(commands[m.type],uri);
          if(["newNote","newExperiment"].includes(m.type)&&valid())this.invalidate();
          return;
        }
        if(m.type==="open"){
          const file=await resolveFile(root,this.indexed(m.id));
          if(valid())await vscode.commands.executeCommand("vscode.open",vscode.Uri.file(file));
        }else if(m.type==="preview"){
          const id=this.indexed(m.id),request=m.request;
          if(!Number.isSafeInteger(request)||request<1)throw Error("Invalid preview request.");
          let preview,kind;
          if(/\.(csv|tsv)$/i.test(id)){preview=await previewTable(root,id);kind="table";}
          else if(/\.(png|jpe?g|gif|webp)$/i.test(id)){preview=await previewFigure(root,id);kind="figure";}
          else throw Error("Use the native editor for this file type.");
          if(valid())await this.send({type:"preview",kind,preview,request});
        }else if(m.type==="profileDataset"){
          const id=this.indexed(m.id),request=m.request;
          if(!Number.isSafeInteger(request)||request<1)throw Error("Invalid profile request.");
          if(this.profileJob)throw Error("A dataset profile is already running.");
          const job=profileDataset(root,id);this.profileJob=job;
          try{const profile=await job;if(valid())await this.send({type:"profileResult",profile,request});}
          finally{if(this.profileJob===job)this.profileJob=null;}
        }else if(m.type==="compareAssets"){
          if(!Array.isArray(m.ids)||m.ids.length<1||m.ids.length>4)throw Error("Select one to four estimate CSV files.");
          if(!Number.isSafeInteger(m.request)||m.request<1)throw Error("Invalid comparison request.");
          const result=await compareEstimates(root,m.ids.map(id=>this.indexed(id)));
          if(valid())await this.send({type:"coefficientResults",comparison:result,request:m.request});
        }else if(m.type==="toolkit"){
          if(valid())await this.send({type:"toolkit",catalog:toolkit.catalog()});
        }else if(m.type==="previewSkill"){
          const skill=toolkit.skillByName(m.name);
          if(valid())await this.send({type:"skillPreview",skill});
        }else if(m.type==="installSkills"){
          const chosen=await vscode.window.showQuickPick(toolkit.skills.map(s=>({label:s.name,description:s.description,name:s.name})),{canPickMany:true,placeHolder:"Choose original Potr research skills (text only)"});
          if(!chosen?.length||!valid())return;
          const destination=await vscode.window.showQuickPick([{label:"Shared .agents/skills (Codex / OpenCode)",id:"agents"},{label:"Claude Code .claude/skills",id:"claude"},{label:"OpenCode .opencode/skills",id:"opencode"}],{placeHolder:"Choose ONE project discovery root; avoid duplicate skill IDs"});
          if(!destination||!valid())return;
          if(await vscode.window.showWarningMessage("Create "+chosen.length+" reviewed text-only skills under the selected project discovery root? Existing skill directories are preserved. Agents may load these instructions in future sessions.",{modal:true},"Install selected skills")!=="Install selected skills"||!valid())return;
          const installed=await toolkit.installSkills(root,destination.id,chosen.map(s=>s.name));
          if(valid())await this.send({type:"toolkitInstall",installed});
        }else if(m.type==="installKit"){
          if(await vscode.window.showWarningMessage("Copy two local R/Python result-export helper files into scripts/potr-tools? Existing files are preserved. No package is installed or script executed.",{modal:true},"Copy exporters")!=="Copy exporters"||!valid())return;
          const installed=await installScientificKit(root);
          if(valid()){await this.send({type:"toolkitInstall",installed});this.invalidate();}
        }else if(m.type==="openToolkitSource"){
          const source=toolkit.sources.find(s=>s.repo===m.repo);
          if(!source)throw Error("Unknown catalog source.");
          if(valid())await vscode.env.openExternal(vscode.Uri.parse(source.url));
        }else if(m.type==="linkedAssets"){
          const id=this.indexed(m.id),request=m.request;
          if(!Number.isSafeInteger(request)||request<1)throw Error("Invalid link request.");
          const result=linkedAssets(this.inventory,id);
          if(valid())await this.send({type:"linkedAssets",result,request});
        }else if(m.type==="copyLink"){
          const target=this.indexed(m.id);
          const notes=this.inventory.files.filter(f=>f.kind==="note"&&f.id!==target);
          const picked=await vscode.window.showQuickPick(notes.map(f=>({label:f.name,description:f.id,id:f.id})),{placeHolder:"Choose the note where you will paste the relative Markdown link"});
          if(!picked||!valid())return;
          await resolveFile(root,this.indexed(picked.id));await resolveFile(root,target);
          if(valid()){await vscode.env.clipboard.writeText(markdownLink(picked.id,target));await this.send({type:"notice",message:"Relative Markdown link copied; paste it into "+picked.id});}
        }else if(m.type==="sessions"){
          if(valid())await this.publishContext();
        }else if(m.type==="focusSession"){
          if(typeof m.id!=="string")throw Error("Invalid terminal ID.");
          if(valid())this.sessions.focus(root,m.id);
        }else if(m.type==="workerState"||m.type==="workerDiff"){
          if(!Number.isSafeInteger(m.request)||m.request<1)throw Error("Invalid worker request.");
          if(m.type==="workerState"){
            const list=await workers.listWorkers(root),detail=m.id?await workers.inspectWorker(root,m.id):null;
            if(valid())await this.send({type:"workerState",list,detail,request:m.request});
          }else{
            const diff=await workers.diffWorker(root,m.id);
            if(valid())await this.send({type:"workerDiff",diff,request:m.request});
          }
        }else if(m.type==="workerCreate"){
          const name=await vscode.window.showInputBox({prompt:"Independent worker label",validateInput:v=>v.trim()&&Buffer.byteLength(v)<=200?undefined:"Enter a label up to 200 bytes."});
          if(!name||!valid())return;
          const all=await taskLedger.listTasks(root);
          const task=await vscode.window.showQuickPick([{label:"(No linked task)",id:null},...all.items.filter(t=>!["done","cancelled"].includes(t.status)).map(t=>({label:t.title,description:t.assignee+" · "+t.status,id:t.id}))],{placeHolder:"Optional research task"});
          if(!task||!valid())return;
          const action="Create worker checkout";
          if(await vscode.window.showWarningMessage("Create a separate local Git branch and checkout from committed HEAD? Uncommitted and ignored data are not copied. The repository must be trusted: checkout filters and Git configuration may execute local programs. No merge, push or agent launch will be performed.",{modal:true},action)!==action||!valid())return;
          localRoot(uri);
          const worker=await workers.createWorker(root,{label:name,taskId:task.id},{authorized:true});
          if(valid())await this.send({type:"workerChanged",id:worker.id});
        }else if(m.type==="workerOpen"||m.type==="workerBrief"){
          if(m.type==="workerOpen"){
            const w=await workers.inspectWorker(root,m.id);
            if(w.status!=="ready")throw Error("Worker is not verified and available.");
            if(valid())await vscode.commands.executeCommand("vscode.openFolder",vscode.Uri.file(w.folder),true);
          }else{
            const result=await workers.workerBrief(root,m.id);
            if(valid()){await vscode.env.clipboard.writeText(result.brief);await this.send({type:"notice",message:"Task brief copied for "+result.provider+"; review before sending in the worker."});}
          }
        }else if(["missionState","missionPreview","missionResponse"].includes(m.type)){
          if(!Number.isSafeInteger(m.request)||m.request<1)throw Error("Invalid mission request.");
          if(m.type==="missionState"){
            const list=await missions.listMissions(root),detail=m.id?await missions.inspectMission(root,m.id):null;
            if(detail)for(const step of detail.steps){
              try{const task=await taskLedger.getTask(root,step.taskId),session=await agentLedger.getSession(root,step.sessionId);step.title=task.title;step.provider=session.provider;step.taskStatus=task.status;}catch{step.title="Task or session unavailable";}
            }
            if(valid())await this.send({type:"missionState",list,detail,request:m.request});
          }else if(m.type==="missionPreview"){
            const preview=await missions.prepareStep(root,m.id);
            if(valid())await this.send({type:"missionPreview",preview,request:m.request});
          }else{
            const mission=await missions.inspectMission(root,m.id),step=mission.steps.find(s=>s.step===m.step);
            if(!step?.finish?.turnId)throw Error("No saved agent response for that step.");
            const response=await agentLedger.getTurn(root,step.sessionId,step.finish.turnId);
            if(valid())await this.send({type:"missionResponse",id:m.id,step:m.step,response,request:m.request});
          }
        }else if(m.type==="missionCreate"){
          const title=await vscode.window.showInputBox({prompt:"Mission title",validateInput:v=>v.trim()&&Buffer.byteLength(v)<=200?undefined:"Enter a title up to 200 bytes."});
          if(!title||!valid())return;
          const objective=await vscode.window.showInputBox({prompt:"Research objective",validateInput:v=>v.trim()&&Buffer.byteLength(v)<=4000?undefined:"Enter an objective up to 4000 bytes."});
          if(!objective||!valid())return;
          const [all,sessions]=await Promise.all([taskLedger.listTasks(root),agentLedger.listSessions(root)]);
          const steps=[];
          while(steps.length<12&&valid()){
            const candidates=all.items.filter(t=>!["done","cancelled"].includes(t.status)&&!steps.some(s=>s.taskId===t.id)&&sessions.items.some(a=>a.provider===t.assignee&&a.loadSupported&&!a.locked));
            const finish={label:"Finish plan",id:null};
            const picked=await vscode.window.showQuickPick([...(steps.length?[finish]:[]),...candidates.map(t=>({label:t.title,description:t.assignee+" · "+t.status,id:t.id,provider:t.assignee}))],{placeHolder:"Choose step "+(steps.length+1)+" in execution order"});
            if(!picked||!valid())return;if(!picked.id)break;
            const session=await vscode.window.showQuickPick(sessions.items.filter(a=>a.provider===picked.provider&&a.loadSupported&&!a.locked).map(a=>({label:a.provider+" · "+a.id,description:a.turns+" turns",id:a.id})),{placeHolder:"Choose a saved session for this task"});
            if(!session||!valid())return;
            steps.push({taskId:picked.id,sessionId:session.id});
            if(!candidates.some(t=>t.id!==picked.id))break;
          }
          if(!steps.length||!valid())return;
          const result=await missions.createMission(root,{title,objective,steps});
          if(valid())await this.send({type:"missionChanged",id:result.id});
        }else if(m.type==="missionReview"){
          const current=await missions.inspectMission(root,m.id);
          if(current.status!=="awaiting-review"||current.nextStep!==m.step)throw Error("Refresh the mission before reviewing.");
          const step=current.steps[m.step-1];
          const options=[...(step.finish.reviewable?[{label:"Accept response / continue mission",id:"accept"}]:[]),{label:"Reject response / stop mission",id:"reject"}];
          const decision=await vscode.window.showQuickPick(options,{placeHolder:"Record a human review decision; task status remains unchanged"});
          if(!decision||!valid())return;
          const note=await vscode.window.showInputBox({prompt:decision.id==="accept"?"Write the reviewed handoff for the next agent (or final review note)":"Record why this mission is rejected",validateInput:v=>v.trim()&&Buffer.byteLength(v)<=8000?undefined:"Enter a review note up to 8000 bytes."});
          if(!note||!valid())return;
          const result=await missions.reviewStep(root,m.id,{step:m.step,decision:decision.id,handoff:note});
          if(valid())await this.send({type:"missionChanged",id:result.id});
        }else if(m.type==="missionDispatch"){
          if(this.agentOperation)throw Error("Another managed agent operation is active in this window.");
          const controller=new AbortController(),job={controller,root};this.agentOperation=job;
          try{
            const preview=await missions.prepareStep(root,m.id);
            if(preview.step!==m.step||preview.promptSha256!==m.hash)throw Error("Reviewed mission prompt changed. Prepare it again.");
            const action="Send reviewed mission step";
            if(await vscode.window.showWarningMessage("Send the exact reviewed step to "+preview.provider+"? The configured provider may contact external services, read or modify project files and incur charges. This is not a sandbox. Only the operator-written handoff is included by Potr.",{modal:true,detail:"Review the prompt in the Sessions pane. The next step requires a separate review and explicit dispatch."},action)!==action||!valid()||controller.signal.aborted)return;
            localRoot(uri);await this.send({type:"agentBusy",busy:true});
            const result=await missions.dispatchStep(root,m.id,{step:m.step,promptSha256:m.hash},{authorized:true,signal:controller.signal});
            if(valid()){await this.send({type:"missionChanged",id:result.id});this.invalidate();}
          }finally{
            if(this.agentOperation===job)this.agentOperation=null;
            if(this.view===view&&this.root?.fsPath===root)await this.send({type:"agentBusy",busy:false});
          }
        }else if(m.type==="agentList"||m.type==="agentHistory"||m.type==="agentRead"){
          const request=m.request;
          if(!Number.isSafeInteger(request)||request<1)throw Error("Invalid agent record request.");
          if(m.type==="agentList"){
            const result=await agentLedger.listSessions(root);
            if(valid())await this.send({type:"agentList",result,request});
          }else if(m.type==="agentHistory"){
            const result=await agentLedger.listTurns(root,m.id);
            if(valid())await this.send({type:"agentHistory",id:m.id,result,request});
          }else{
            const result=await agentLedger.getTurn(root,m.id,m.turn);
            if(valid())await this.send({type:"agentRead",id:m.id,result,request});
          }
        }else if(m.type==="agentTaskDraft"){
          if(!Number.isSafeInteger(m.request)||m.request<1)throw Error("Invalid task request.");
          const session=await agentLedger.getSession(root,m.id);
          const list=await listTasks(root);
          const picked=await vscode.window.showQuickPick(list.items.filter(t=>t.assignee===session.provider&&["ready","in-progress","review"].includes(t.status)).map(t=>({label:t.title,description:"Revision "+t.revision+" · "+t.status,id:t.id,revision:t.revision})),{placeHolder:"Choose a ready/in-progress/review task assigned to "+session.provider});
          if(!picked||!valid())return;
          const text=await agentLedger.taskPrompt(root,picked.id,picked.revision,session.provider);
          if(valid())await this.send({type:"agentTaskDraft",task:{id:picked.id,revision:picked.revision,text,hash:crypto.createHash("sha256").update(text).digest("hex")},request:m.request});
        }else if(m.type==="agentCancel"){
          const job=this.agentOperation;
          if(job&&job.root===root)job.controller.abort();
        }else if(m.type==="agentNew"||m.type==="agentSend"){
          if(this.agentOperation)throw Error("Another managed agent operation is active in this window.");
          const controller=new AbortController(),job={controller,root};
          this.agentOperation=job;
          try{
            let request=null,provider;
            if(m.type==="agentNew"){
              const selected=await vscode.window.showQuickPick(Object.entries(agentLedger.providers).map(([id,s])=>({id,label:s.label,description:s.binary})),{placeHolder:"Choose installed ACP provider"});
              if(!selected||!valid())return;provider=selected.id;
            }else{
              provider=(await agentLedger.getSession(root,m.id)).provider;
              if(m.task){
                const text=await agentLedger.taskPrompt(root,m.task.id,m.task.revision,provider);
                const hash=crypto.createHash("sha256").update(text).digest("hex");
                if(hash!==m.task.hash)throw Error("Reviewed task changed; load it again.");
                request={taskId:m.task.id,revision:m.task.revision,expectedHash:hash};
              }else{
                if(typeof m.message!=="string"||!m.message.trim()||Buffer.byteLength(m.message)>128*1024)throw Error("Enter a nonempty prompt, at most 128 KiB.");
                request={message:m.message};
              }
            }
            const action=m.type==="agentNew"?"Create agent session":"Send approved prompt";
            if(await vscode.window.showWarningMessage("Launch installed "+agentLedger.providers[provider].label+" ACP in this project? Its configured providers, tools, plugins and permissions apply. It may read or change local files and contact external services. Potr rejects permission requests routed through its client; this is not a sandbox. Responses are saved in .potr/agent-sessions. Never submit restricted data without authorization.",{modal:true,detail:m.type==="agentSend"?"Review the exact prompt in the Sessions pane before confirming. Provider usage may incur charges.":"No prompt is sent by Potr during session creation."},action)!==action||!valid()||controller.signal.aborted)return;
            localRoot(uri);
            await this.send({type:"agentBusy",busy:true});
            const opts={authorized:true,signal:controller.signal};
            if(m.type==="agentNew"){
              const session=await agentLedger.createSession(root,provider,opts);
              if(valid())await this.send({type:"agentChanged",id:session.id});
            }else{
              const result=await agentLedger.sendTurn(root,m.id,request,opts);
              if(valid())await this.send({type:"agentChanged",id:m.id,turn:result.start.id});
              this.invalidate();
            }
          }finally{
            if(this.agentOperation===job)this.agentOperation=null;
            if(this.view===view&&this.root?.fsPath===root)await this.send({type:"agentBusy",busy:false});
          }
        }else if(m.type==="runLedger"){
          const request=m.request;
          if(!Number.isSafeInteger(request)||request<1)throw Error("Invalid run request.");
          const [ledger,lock]=await Promise.all([runner.listRuns(root),runner.inspectLock(root)]);
          if(valid())await this.send({type:"runLedger",ledger,lock,request});
        }else if(m.type==="runRecord"||m.type==="verifyRunRecord"){
          const request=m.request;if(!Number.isSafeInteger(request)||request<1)throw Error("Invalid run request.");
          const id=m.id;if(typeof id!=="string")throw Error("Invalid run ID.");
          if(m.type==="runRecord"){
            const record=await runner.getRun(root,id);
            if(valid())await this.send({type:"runRecord",record,request});
          }else{
            const inputs=await verifyRun(root,id),outputs=await runner.verifyRunOutputs(root,id);
            if(valid())await this.send({type:"runAudit",inputs,outputs,request});
          }
        }else if(m.type==="openRunLog"){
          if(typeof m.id!=="string")throw Error("Invalid run ID.");
          const file=await runner.runArtifact(root,m.id,m.name);
          if(valid())await vscode.commands.executeCommand("vscode.open",vscode.Uri.file(file));
        }else if(m.type==="prepareDockedRun"){
          const inv=this.inventory;if(!inv)throw Error("Refresh the workspace first.");
          const script=this.indexed(m.id);
          const experiments=await listExperiments(root,inv);
          if(!valid())return;
          const exp=experiments.items.length?await vscode.window.showQuickPick([{label:"(No experiment)",id:null},...experiments.items.map(e=>({label:e.title,description:e.id,id:e.id}))],{placeHolder:"Link an experiment (optional)"}):{id:null};
          if(!exp||!valid())return;
          const prepared=await prepareRun({root,script,experiment:exp.id,inventory:inv,isCurrent:valid});
          if(!prepared||!valid())return;
          await this.send({type:"notice",message:"Preparing tracked execution…"});
          const result=await runner.startRun(root,prepared,{onFinish:async finish=>{
            if(valid()){
              await this.send({type:"notice",message:"Run "+finish.status+(finish.persisted?"":" · record not saved")+(finish.lockReleased?"":" · lock not released")});
              this.invalidate();
              await this.send({type:"runChanged",id:finish.id});
            }
          }});
          if(valid())await this.send({type:"runChanged",id:result.id});
        }else if(m.type==="summary"){
          const inv=this.inventory;if(!inv)throw Error("Refresh the workspace first.");
          const [tasks,runs,experiments]=await Promise.all([listTasks(root),listRuns(root),listExperiments(root,inv)]);
          if(valid())await this.send({type:"summary",summary:{tasks:tasks.items.length,runs:runs.items.length,experiments:experiments.items.length,warnings:[...tasks.warnings,...runs.warnings,...experiments.warnings].slice(0,5)}});
        }
      }catch(e){if(this.view===view&&this.epoch===messageEpoch)await this.send({type:"error",message:e.message});}
    }));
    disposables.push(view.onDidChangeVisibility(()=>{if(view.visible&&this.view===view)void this.refresh();}));
    disposables.push(view.onDidDispose(()=>{disposables.forEach(d=>d.dispose());if(this.view===view)this.view=null;}));
    view.webview.html=html(view.webview,this.context);
  }
  dispose(){
    this.agentOperation?.controller.abort();clearTimeout(this.timer);this.epoch++;this.clearWatchers();
    for(const listener of this.listeners)listener.dispose();
    this.view=null;
  }
}
module.exports={ResourceProvider};
