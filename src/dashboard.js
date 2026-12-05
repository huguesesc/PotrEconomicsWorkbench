"use strict";
const vscode=require("vscode"),crypto=require("node:crypto");
const {scanWorkspace,resolveFile,previewTable,previewFigure}=require("./workspace"),host=require("./host");
const {createLab}=require("./lab-host"),{createOperations}=require("./operations-host");
let current;
function html(webview,extensionUri,testing=false){
  const nonce=crypto.randomBytes(24).toString("hex");
  const css=webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,"media","dashboard.css"));
  const js=webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,"media","dashboard.js"));
  const testScript=testing?webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,"test","gui-driver.js")):null;
  const csp=["default-src 'none'","img-src data:","style-src "+webview.cspSource,"script-src 'nonce-"+nonce+"'"].join("; ");
  return [
    "<!doctype html><html lang='en'"+(testing?" data-potr-test='true'":"")+"><head><meta charset='utf-8'>",
    "<meta name='viewport' content='width=device-width,initial-scale=1'>",
    '<meta http-equiv="Content-Security-Policy" content="'+csp+'">',
    '<link rel="stylesheet" href="'+css+'"><title>Potr Workbench</title></head>',
    '<body><header class="topbar"><div class="brand"><div class="brand-mark">P</div><div><h1>Potr Economics</h1><p id="project">Opening workspace…</p></div></div><div class="top-actions"><button id="focus-view" type="button">Focus view</button><button id="refresh" type="button">Refresh</button><button id="new-note" type="button">+ Note</button><button id="new-experiment" type="button" class="primary">+ Experiment</button></div></header>',
    '<nav id="tabs" aria-label="Research workspace"></nav><main id="main"><div class="empty">Reading the local project inventory…</div></main>',
    '<footer><span id="status" role="status">Local workspace · no model calls</span><span id="host">Connecting to IDE</span></footer>',
    '<script nonce="'+nonce+'" src="'+js+'"></script>',
    testScript?'<script nonce="'+nonce+'" src="'+testScript+'"></script>':'',
    '</body></html>'
  ].join("");
}
async function openDashboard(context,rootUri){
  if(current&&current.root===rootUri.fsPath){current.panel.reveal(vscode.ViewColumn.One);return current.panel;}
  if(current)current.panel.dispose();
  const testing=context.extensionMode===vscode.ExtensionMode.Test;
  const localResourceRoots=[vscode.Uri.joinPath(context.extensionUri,"media")];
  if(testing)localResourceRoots.push(vscode.Uri.joinPath(context.extensionUri,"test"));
  const panel=vscode.window.createWebviewPanel("potr.dashboard","Potr · Research Workbench",vscode.ViewColumn.One,{
    enableScripts:true,retainContextWhenHidden:false,localResourceRoots
  });
  const root=rootUri.fsPath,disposables=[];
  const state={root,panel,inventory:null,terminals:new Map(),counter:0,disposed:false};
  current=state;
  function send(message){if(!state.disposed)return panel.webview.postMessage(message);}
  function terminals(){
    const visible=vscode.window.terminals;
    for(const [id,t] of state.terminals)if(!visible.includes(t))state.terminals.delete(id);
    for(const t of visible)if(![...state.terminals.values()].includes(t))state.terminals.set(String(++state.counter),t);
    return [...state.terminals].map(([id,t])=>({id,name:t.name,active:t===vscode.window.activeTerminal}));
  }
  let pending=null;
  async function refresh(){
    if(pending)return pending;
    pending=(async()=>{
      await send({type:"busy"});
      state.inventory=await scanWorkspace(root);
      const features=await host.availability();
      const [labState,operations]=await Promise.all([lab.load(state.inventory),ops.load()]);
      await send({type:"state",inventory:state.inventory,features,terminals:terminals(),host:vscode.env.appName,lab:labState,operations});
    })().catch(error=>send({type:"error",message:error.message})).finally(()=>{pending=null;});
    return pending;
  }
  function indexed(id){if(typeof id!=="string"||!state.inventory?.files.some(f=>f.id===id))throw Error("Refresh the project index before opening that file.");return id;}
  const lab=createLab({root,send,refresh,inventory:()=>state.inventory,indexed,onChange:()=>ops.publish()});
  const ops=createOperations({root,send,refresh,inventory:()=>state.inventory,indexed,labSnapshot:lab.snapshot});
  const handlers={
    ...lab.handlers,...ops.handlers,
    ready:refresh,refresh,
    async open(m){const file=await resolveFile(root,indexed(m.id));await vscode.commands.executeCommand("vscode.open",vscode.Uri.file(file));},
    async table(m){await send({type:"table",preview:await previewTable(root,indexed(m.id))});},
    async figure(m){await send({type:"figure",preview:await previewFigure(root,indexed(m.id))});},
    async runNative(m){await host.runNative(root,indexed(m.id),true);},
    async runTask(m){await host.runProjectTask(root,indexed(m.id));},
    async focusView(){const ids=await vscode.commands.getCommands(true);for(const command of ["workbench.action.closePanel","workbench.action.closeAuxiliaryBar","workbench.action.closeSidebar"])if(ids.includes(command))await vscode.commands.executeCommand(command);panel.reveal(vscode.ViewColumn.One);},
    async panel(m){if(!["explorer","terminal","console","plots","variables","git","search"].includes(m.key))throw Error("Unknown IDE panel.");await host.focus(m.key);},
    async newShell(){host.terminal(root);await send({type:"terminals",terminals:terminals()});},
    async focusTerminal(m){const t=state.terminals.get(m.id);if(!t||!vscode.window.terminals.includes(t))throw Error("Terminal no longer exists.");t.show();},
    async launchAgent(){await vscode.commands.executeCommand("potr.launchAgent",rootUri);await send({type:"terminals",terminals:terminals()});},
    async newNote(){await vscode.commands.executeCommand("potr.newNote",rootUri);await refresh();},
    async newExperiment(){await vscode.commands.executeCommand("potr.newExperiment",rootUri);await refresh();},
    async openHome(){await vscode.commands.executeCommand("potr.openHome",rootUri);}
  };
  disposables.push(panel.webview.onDidReceiveMessage(async m=>{
    if(!m||typeof m.type!=="string"||!Object.hasOwn(handlers,m.type))return;
    if(!vscode.workspace.isTrusted||vscode.env.remoteName){await send({type:"error",message:"A trusted local workspace is required."});return;}
    try{await handlers[m.type](m);}catch(error){await send({type:"error",message:error.message});}
  }));
  function related(uri){return vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath===root;}
  let timer;
  function schedule(){clearTimeout(timer);timer=setTimeout(()=>{if(!state.disposed&&panel.visible)void refresh();},450);}
  disposables.push(vscode.workspace.onDidSaveTextDocument(d=>{if(related(d.uri)&&d.languageId==="markdown")schedule();}));
  disposables.push(vscode.workspace.onDidCreateFiles(e=>{if(e.files.some(related))schedule();}));
  disposables.push(vscode.workspace.onDidDeleteFiles(e=>{if(e.files.some(related))schedule();}));
  disposables.push(vscode.workspace.onDidRenameFiles(e=>{if(e.files.some(f=>related(f.oldUri)||related(f.newUri)))schedule();}));
  const terminalChange=()=>void send({type:"terminals",terminals:terminals()});
  disposables.push(vscode.window.onDidOpenTerminal(terminalChange),vscode.window.onDidCloseTerminal(terminalChange),vscode.window.onDidChangeActiveTerminal(terminalChange));
  disposables.push(panel.onDidChangeViewState(()=>{if(panel.visible)void refresh();}));
  panel.onDidDispose(()=>{state.disposed=true;clearTimeout(timer);disposables.forEach(d=>d.dispose());if(current===state)current=undefined;});
  panel.webview.html=html(panel.webview,context.extensionUri,testing);
  return panel;
}
module.exports={openDashboard};
