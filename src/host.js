"use strict";
const vscode=require("vscode"),path=require("node:path");
const {resolveFile}=require("./workspace");
// Positron 2026.11.1-4 command IDs; feature-detected before use.
const commands=Object.freeze({
  explorer:"workbench.view.explorer",terminal:"workbench.action.terminal.focus",
  console:"workbench.action.positronConsole.focusConsole",plots:"workbench.panel.positronPlots.focus",
  variables:"positronVariables.focus",execute:"workbench.action.positronConsole.executeCode",
  git:"workbench.view.scm",search:"workbench.view.search"
});
async function availability(){const ids=new Set(await vscode.commands.getCommands(true));return Object.fromEntries(Object.entries(commands).map(([k,id])=>[k,ids.has(id)]));}
async function focus(key){
  if(!Object.hasOwn(commands,key))throw Error("Unknown IDE panel.");
  if(!(await availability())[key])throw Error("This host does not expose "+key+". Use a compatible Positron build for scientific views.");
  return vscode.commands.executeCommand(commands[key]);
}
function language(file){const ext=path.extname(file).toLowerCase();if(ext===".r")return "r";if(ext===".py")return "python";throw Error("Choose an R (.R) or Python (.py) script.");}
async function runNative(root,id,wholeFile=false){
  if(!(await availability()).execute)throw Error("Native scientific execution requires Positron. Use Run as project task instead.");
  let editor;
  if(id){
    const file=await resolveFile(root,id);language(file);
    editor=await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(file)));
    if(!wholeFile)throw Error("Dashboard script execution must explicitly request the full script.");
  }else{
    editor=vscode.window.activeTextEditor;
    if(!editor||editor.document.uri.scheme!=="file")throw Error("Open an R or Python script first.");
    const rel=path.relative(root,editor.document.uri.fsPath).split(path.sep).join("/");
    await resolveFile(root,rel);language(editor.document.fileName);
  }
  if(wholeFile){
    const confirm=await vscode.window.showWarningMessage("Run the entire script in Positron's active scientific session? The session's current working directory and variables are unchanged.",{modal:true},"Run script");
    if(confirm!=="Run script")return;
    if(vscode.window.activeTextEditor!==editor)throw Error("The active editor changed; run the script again.");
    const doc=editor.document;
    editor.selection=new vscode.Selection(new vscode.Position(0,0),doc.lineAt(doc.lineCount-1).range.end);
  }
  return focus("execute");
}
async function runProjectTask(root,id){
  const file=await resolveFile(root,id),lang=language(file);
  if(vscode.workspace.textDocuments.some(d=>d.uri.scheme==="file"&&d.uri.fsPath===file&&d.isDirty))throw Error("Save the script before running a project task.");
  if(await vscode.window.showWarningMessage("Run "+id+" in a separate process with the project root as working directory?",{modal:true},"Run task")!=="Run task")return;
  const program=lang==="r"?"Rscript":process.platform==="win32"?"python":"python3";
  const workspace=vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root));
  if(!workspace)throw Error("Project is not open in the current workspace.");
  const task=new vscode.Task({type:"potr-script",script:id},workspace,"Run "+id,"Potr",new vscode.ProcessExecution(program,[file],{cwd:root}));
  task.presentationOptions={reveal:vscode.TaskRevealKind.Always,panel:vscode.TaskPanelKind.Dedicated,clear:false};
  return vscode.tasks.executeTask(task);
}
function terminal(root){const t=vscode.window.createTerminal({name:"Potr: project shell",cwd:vscode.Uri.file(root)});t.show();return t;}
module.exports={availability,focus,runNative,runProjectTask,terminal,language};
