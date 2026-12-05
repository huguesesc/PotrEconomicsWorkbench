"use strict";
const vscode = require("vscode");
const {slugError, initializeProject, createExperiment} = require("./project");
const {agents, agentById} = require("./agents");
const {createNote}=require("./workspace");
const host=require("./host");
const dashboard=require("./dashboard");
const {ResourceProvider}=require("./resources");
const {createLayoutController}=require("./layout");
const {createSessionRegistry}=require("./sessions");
const sessions=createSessionRegistry(vscode.window);

const actions = [
  ["potr.openFourPane","Open Four-pane Research Workspace","layout"],
  ["potr.focusResources","Show Research Resources","folder-library"],
  ["potr.showNativePlots","Show Live Plots in Output Pane","graph"],
  ["potr.focusFiles","Show Project Files","files"],
  ["potr.focusGraph","Show Knowledge Graph","type-hierarchy"],
  ["potr.focusFigures","Show Saved Figures","file-media"],
  ["potr.restoreNativeLayout","Restore Native Layout","layout"],
  ["potr.openDashboard","Open Research Workbench","dashboard"],
  ["potr.newNote","New Research Note","note"],
  ["potr.newTerminal","New Project Terminal","terminal"],
  ["potr.runSelection","Run R/Python Selection in Console","play"],
  ["potr.openConsole","Focus Scientific Console","terminal"],
  ["potr.openPlots","Focus Live Plots","graph"],
  ["potr.openVariables","Focus Variables","symbol-variable"],
  [
    "potr.newProject",
    "New Research Project",
    "folder-opened"
  ],
  [
    "potr.openHome",
    "Open Research Home",
    "book"
  ],
  [
    "potr.newExperiment",
    "New Experiment Note",
    "beaker"
  ],
  [
    "potr.launchAgent",
    "Launch AI Terminal",
    "terminal"
  ],
  [
    "potr.openVault",
    "Open Existing Vault",
    "folder-library"
  ]
];

function guardLocal() {
  if (vscode.env.remoteName) throw new Error("This prototype supports local desktop workspaces only.");
  if (!vscode.workspace.isTrusted) throw new Error("Trust the workspace before using Potr actions.");
}
async function pickFolder(requested) {
  guardLocal();
  const folders = vscode.workspace.workspaceFolders || [];
  if(requested?.scheme==="file"){
    const selected=folders.find(f=>f.uri.fsPath===requested.fsPath);
    if(selected)return selected.uri;
  }
  const folder = folders.length === 1 ? folders[0] :
    folders.length > 1 ? await vscode.window.showWorkspaceFolderPick() : undefined;
  if (!folders.length) throw new Error("Open a local research project folder first.");
  if (!folder) return undefined;
  if (folder.uri.scheme !== "file") throw new Error("Choose a local filesystem folder.");
  return folder.uri;
}
async function chooseDirectory(label) {
  guardLocal();
  const result = await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:label});
  const uri = result && result[0];
  if (uri && uri.scheme !== "file") throw new Error("Choose a local filesystem directory.");
  return uri;
}
async function askSlug(prompt) {
  return vscode.window.showInputBox({prompt,placeHolder:"climate-finance",validateInput:slugError,ignoreFocusOut:true});
}
async function openNote(uri) {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
}
async function newProject() {
  const parent = await chooseDirectory("Select parent directory");
  if (!parent) return;
  const slug = await askSlug("Name of the new research project (a new folder will be created)");
  if (!slug) return;
  const root = await initializeProject(parent.fsPath,slug);
  const choice = await vscode.window.showInformationMessage("Created research project at " + root, "Open in new window");
  if (choice === "Open in new window")
    await vscode.commands.executeCommand("vscode.openFolder",vscode.Uri.file(root),true);
}
async function openHome(requested) {
  const root = await pickFolder(requested);
  if (root) await openNote(vscode.Uri.joinPath(root,"notes","Start here.md"));
}
async function newExperiment(requested) {
  const root = await pickFolder(requested);
  if (!root) return;
  const slug = await askSlug("Unique experiment ID");
  if (!slug) return;
  await openNote(vscode.Uri.file(await createExperiment(root.fsPath,slug)));
}
async function launchAgent(requested) {
  const root = await pickFolder(requested);
  if (!root) return;
  const choice = await vscode.window.showQuickPick(agents.map(a=>({label:a.label,description:a.command,id:a.id})),
    {placeHolder:"Choose an installed AI CLI. Its own authentication and permissions apply."});
  if (!choice) return;
  const agent = agentById(choice.id);
  if (!agent) throw new Error("Unknown agent.");
  // A fixed command only, with a cwd passed as a separate URI.
  // Never run a command from a project file, prompt or model response.
  const terminal = vscode.window.createTerminal({name:"Potr: " + agent.label,cwd:root});
  sessions.register(terminal,agent.id);
  terminal.show();
  terminal.sendText(agent.command,true);
}
async function openVault() {
  const uri = await chooseDirectory("Open vault in new window");
  if (uri) await vscode.commands.executeCommand("vscode.openFolder",uri,true);
}
async function newNote(requested){
  const root=await pickFolder(requested);if(!root)return;
  const slug=await askSlug("Name of new Markdown note");if(!slug)return;
  await openNote(vscode.Uri.file(await createNote(root.fsPath,slug)));
}
function activate(context) {
  const resources=new ResourceProvider(context,sessions),layout=createLayoutController(vscode.commands,vscode.env.appName);
  context.subscriptions.push(resources,vscode.window.registerWebviewViewProvider('potr.resources',resources,{webviewOptions:{retainContextWhenHidden:true}}));
  async function showResources(tab,full=false,requested){
    const root=await pickFolder(requested?.scheme==='file'?requested:resources.root);
    if(!root)return;
    resources.setRoot(root);
    if(tab)resources.selectTab(tab);
    return layout.apply(full?'four-pane':'resources');
  }
  if(context.extensionMode===vscode.ExtensionMode.Test)context.subscriptions.push(vscode.commands.registerCommand('potr._testResourcesView',()=>resources.view));
  const handlers = {"potr.newProject":newProject,"potr.openHome":openHome,
    "potr.newExperiment":newExperiment,"potr.launchAgent":launchAgent,"potr.openVault":openVault,
    "potr.openFourPane":async requested=>showResources(null,true,requested),
    "potr.focusResources":async()=>showResources(null),
    "potr.focusFiles":async()=>showResources("files"),
    "potr.focusGraph":async()=>showResources("graph"),
    "potr.focusFigures":async()=>showResources("figures"),
    "potr.focusLinks":async()=>showResources("links"),
    "potr.focusSessions":async()=>showResources("sessions"),
    "potr.showNativePlots":async()=>{guardLocal();return layout.apply("plots");},
    "potr.restoreNativeLayout":async()=>{guardLocal();return layout.apply("restore");},
    "potr.chooseResourceProject":async()=>{const root=await pickFolder();if(root){resources.setRoot(root);await resources.refresh();}},
    "potr.openDashboard":async requested=>{const root=await pickFolder(requested);if(root)return dashboard.openDashboard(context,root);},
    "potr.newNote":newNote,
    "potr.newTerminal":async requested=>{const root=await pickFolder(requested);if(root)sessions.register(host.terminal(root.fsPath),"shell");},
    "potr.runSelection":async()=>{const editor=vscode.window.activeTextEditor;const root=await pickFolder(editor&&vscode.workspace.getWorkspaceFolder(editor.document.uri)?.uri);if(root)await host.runNative(root.fsPath);},
    "potr.openConsole":()=>{guardLocal();return host.focus("console");},
    "potr.openPlots":async()=>{guardLocal();return host.focus("plots");},
    "potr.openVariables":()=>{guardLocal();return host.focus("variables");}};
  for (const [id, handler] of Object.entries(handlers)) {
    context.subscriptions.push(vscode.commands.registerCommand(id,async(...args)=>{
      try { return await handler(...args); }
      catch (error) { vscode.window.showErrorMessage("Potr: " + error.message); }
    }));
  }
  const provider = {
    getTreeItem(item) { return item; },
    getChildren() {
      return actions.map(([command,title,icon])=>{
        const item = new vscode.TreeItem(title,vscode.TreeItemCollapsibleState.None);
        item.iconPath = new vscode.ThemeIcon(icon);
        item.command = {command,title};
        return item;
      });
    }
  };
  context.subscriptions.push(vscode.window.registerTreeDataProvider("potr.actions",provider));
}
function deactivate() { require("./runner").cancelAll(); }
module.exports = {activate,deactivate};
