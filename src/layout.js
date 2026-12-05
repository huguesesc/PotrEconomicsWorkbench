"use strict";
// The native editor, console/terminal, variables and plots remain the source of truth.
// Verified commands and container IDs from Positron 2026.11.1-4 source.
const ids=Object.freeze({
  stacked:"workbench.action.positronFourPaneDataScienceLayout",
  bottom:"workbench.action.positionPanelBottom",
  center:"workbench.action.alignPanelCenter",
  hideSidebar:"workbench.action.closeSidebar",
  move:"vscode.moveViews",
  session:"workbench.panel.positronSession",
  parking:"workbench.view.extension.potr-outputs",
  resources:"potr.resources",
  plots:"workbench.panel.positronPlots",
  variables:"workbench.panel.positronVariables"
});
function plan(mode){
  if(mode==="four-pane")return [
    [ids.stacked],[ids.bottom],[ids.center],[ids.hideSidebar],
    [ids.move,{viewIds:[ids.plots],destinationId:ids.parking}],
    [ids.move,{viewIds:[ids.resources],destinationId:ids.session}],
    [ids.resources+".focus"]
  ];
  if(mode==="resources")return [
    [ids.move,{viewIds:[ids.plots],destinationId:ids.parking}],
    [ids.move,{viewIds:[ids.resources],destinationId:ids.session}],
    [ids.resources+".focus"]
  ];
  if(mode==="plots")return [
    [ids.move,{viewIds:[ids.resources],destinationId:ids.parking}],
    [ids.move,{viewIds:[ids.plots],destinationId:ids.session}],
    [ids.plots+".focus"]
  ];
  if(mode==="restore")return [[ids.stacked]];
  throw Error("Unknown layout mode.");
}
function createLayoutController(commands,appName){
  let pending=null;
  async function apply(mode){
    if(!/positron/i.test(appName))throw Error("The four-pane scientific layout requires Positron Desktop.");
    if(pending)throw Error("A layout change is already in progress.");
    const sequence=plan(mode);
    pending=(async()=>{
      const available=new Set(await commands.getCommands(true));
      const missing=[...new Set(sequence.map(([id])=>id).filter(id=>!available.has(id)))];
      if(missing.length)throw Error("This host does not expose the required layout commands: "+missing.join(", ")+". Use a compatible Positron build.");
      let completed=0;
      try{
        for(const [command,...args] of sequence){await commands.executeCommand(command,...args);completed++;}
      }catch(error){throw Error("Layout change stopped after "+completed+" of "+sequence.length+" steps. Use Potr: Restore Native Layout to recover. "+String(error.message||error));}
      return {mode,completed};
    })();
    try{return await pending;}finally{pending=null;}
  }
  return {apply};
}
module.exports={ids,plan,createLayoutController};
