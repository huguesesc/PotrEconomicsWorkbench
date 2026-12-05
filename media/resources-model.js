"use strict";
// Shared, dependency-free resource model: browser and Node test consumers.
((factory)=>{
  const model=factory();
  if(typeof module==="object"&&module.exports)module.exports=model;
  else window.PotrResourceModel=model;
})(()=>{
  const collator=new Intl.Collator("en",{numeric:true,sensitivity:"base"});
  const compare=(a,b)=>collator.compare(a,b)||a.localeCompare(b);
  const tabs=Object.freeze(["files","notes","graph","figures","data","links","sessions","tools"]);
  function folderOf(id){const i=id.lastIndexOf("/");return i<0?"":id.slice(0,i);}
  function basename(id){return id.slice(id.lastIndexOf("/")+1);}
  function validFolder(id){return typeof id==="string"&&id.length<=4096&&(!id||id.split("/").every(p=>p&&p!=="."&&p!==".."&&!p.startsWith(".")&&!p.includes("\\")&&!p.includes(":")&&!p.includes("\0")));}
  function folderExists(files,folder){return folder===""||validFolder(folder)&&files.some(f=>f.id.startsWith(folder+"/"));}
  function normalizeFolder(files,folder){
    if(!validFolder(folder))return "";
    while(folder&&!folderExists(files,folder))folder=folderOf(folder);
    return folder;
  }
  function browse(files,folder="",query="",limit=200){
    folder=normalizeFolder(files,folder);
    const q=String(query||"").trim().toLowerCase().slice(0,200);
    let entries;
    if(q){
      entries=files.filter(f=>f.id.toLowerCase().includes(q)).map(f=>({...f,type:"file"}));
    }else{
      const prefix=folder?folder+"/":"",dirs=new Map(),leaves=[];
      for(const f of files){
        if(!f.id.startsWith(prefix))continue;
        const rest=f.id.slice(prefix.length),slash=rest.indexOf("/");
        if(slash<0){leaves.push({...f,type:"file"});continue;}
        const name=rest.slice(0,slash),id=prefix+name;
        const dir=dirs.get(id)||{id,name,type:"folder",count:0};
        dir.count++;dirs.set(id,dir);
      }
      entries=[...dirs.values(),...leaves];
    }
    entries.sort((a,b)=>Number(a.type!=="folder")-Number(b.type!=="folder")||compare(a.name,b.name)||compare(a.id,b.id));
    return {folder,parent:folderOf(folder),total:entries.length,entries:entries.slice(0,limit),searching:!!q};
  }
  function backlinks(graph,id){
    const map=new Map(graph.nodes.map(n=>[n.id,n]));
    const incoming=[],outgoing=[];
    for(const edge of graph.edges){
      if(edge.to===id&&map.has(edge.from))incoming.push(map.get(edge.from));
      if(edge.from===id&&map.has(edge.to))outgoing.push(map.get(edge.to));
    }
    const sorted=list=>list.sort((a,b)=>compare(a.title,b.title)||compare(a.id,b.id));
    return {incoming:sorted(incoming),outgoing:sorted(outgoing),unresolved:map.get(id)?.unresolved||[]};
  }
  function graphSlice(graph,{query="",selected="",local=false,limit=100}={}){
    const q=String(query||"").trim().toLowerCase().slice(0,200),all=graph.nodes;
    const ids=new Set([selected]);
    if(local&&selected)for(const e of graph.edges){if(e.from===selected)ids.add(e.to);if(e.to===selected)ids.add(e.from);}
    let nodes=all.filter(n=>(!local||!selected||ids.has(n.id))&&(!q||(n.title+" "+n.id).toLowerCase().includes(q)||local&&n.id===selected));
    const total=nodes.length;
    nodes.sort((a,b)=>b.degree-a.degree||compare(a.title,b.title)||compare(a.id,b.id));
    const selectedNode=nodes.find(n=>n.id===selected);
    nodes=nodes.slice(0,limit);
    if(selectedNode&&!nodes.includes(selectedNode)&&limit>0){nodes.pop();nodes.push(selectedNode);}
    const included=new Set(nodes.map(n=>n.id));
    return {nodes,edges:graph.edges.filter(e=>included.has(e.from)&&included.has(e.to)),total};
  }
  function layout(nodes,edges,width=420,height=240){
    const cx=width/2,cy=height/2,radius=Math.min(width,height)*.40,n=nodes.length;
    const points=nodes.map((node,i)=>({id:node.id,node,x:cx+Math.cos(i*2.39996323)*radius*Math.sqrt((i+.3)/Math.max(n,1)),y:cy+Math.sin(i*2.39996323)*radius*Math.sqrt((i+.3)/Math.max(n,1)),vx:0,vy:0}));
    const map=new Map(points.map(p=>[p.id,p]));
    for(let i=0;i<40;i++){
      for(let a=0;a<n;a++)for(let b=a+1;b<n;b++){
        const p=points[a],q=points[b],dx=p.x-q.x,dy=p.y-q.y,d=Math.max(5,Math.hypot(dx,dy)),force=2500/(d*d);
        p.vx+=dx/d*force;p.vy+=dy/d*force;q.vx-=dx/d*force;q.vy-=dy/d*force;
      }
      for(const e of edges){const p=map.get(e.from),q=map.get(e.to);if(!p||!q)continue;const dx=q.x-p.x,dy=q.y-p.y,d=Math.max(1,Math.hypot(dx,dy)),f=(d-72)*.021;p.vx+=dx/d*f;p.vy+=dy/d*f;q.vx-=dx/d*f;q.vy-=dy/d*f;}
      for(const p of points){p.vx=(p.vx+(cx-p.x)*.003)*.6;p.vy=(p.vy+(cy-p.y)*.003)*.6;p.x=Math.max(30,Math.min(width-30,p.x+p.vx));p.y=Math.max(22,Math.min(height-26,p.y+p.vy));}
    }
    return points;
  }
  function restoreState(saved,rootKey,files){
    const s=saved&&saved.rootKey===rootKey?saved:{};
    const selectedNote=typeof s.selectedNote==="string"&&files.some(f=>f.id===s.selectedNote&&f.kind==="note")?s.selectedNote:"";
    return {rootKey,tab:tabs.includes(s.tab)?s.tab:"files",folder:normalizeFolder(files,s.folder||""),selectedNote,localGraph:!!selectedNote&&s.localGraph===true};
  }
  return {tabs,folderOf,basename,validFolder,normalizeFolder,browse,backlinks,graphSlice,layout,restoreState};
});
