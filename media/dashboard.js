"use strict";
(() => {
  const vscode=acquireVsCodeApi(),$=id=>document.getElementById(id),main=$("main"),nav=$("tabs");
  const tabs=[["home","Overview"],["graph","Knowledge graph"],["files","Files & data"],["figures","Figures"],["agents","Terminals & AI"],["tasks","Tasks & review"],["lab","Research lab"],["library","Library"],["environment","Environment"]];
  let inventory=null,features={},terms=[],host="",tab=vscode.getState()?.tab||"home",query="",kind="all",noteQuery="",selectedNote="",localGraph=false,selectedFigure="",table=null,figure=null;
  let lab={experiments:[],runs:[],dependencies:[],warnings:[]},labScript="",labExperiment="",labRun="",runDetails=null,comparison=null,bibSelection="",bibQuery="",bibliography=null,zoteroQuery="",zotero=null,versions=[];
  let operations={tasks:[],warnings:[],lock:null},selectedTask="",taskDetails=null,runVerification=null;
  let transform={x:0,y:0,k:1};
  const post=(type,props={})=>vscode.postMessage({type,...props});
  function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;}
  function add(parent,...nodes){for(const node of nodes)parent.append(node);return parent;}
  function button(label,fn,cls=""){const b=el("button",cls,label);b.type="button";b.addEventListener("click",fn);return b;}
  function section(title,detail){const box=el("section","card"),head=el("div","section-head");head.append(el("h2","",title));if(detail)head.append(el("p","muted",detail));return add(box,head);}
  function input(placeholder,value,onChange){const i=el("input","search");i.type="search";i.placeholder=placeholder;i.setAttribute("aria-label",placeholder);i.value=value;i.addEventListener("input",()=>onChange(i.value));return i;}
  function navigate(next){tab=next;vscode.setState({tab});render();}
  function hostButton(label,key){const b=button(label,()=>post("panel",{key}));b.disabled=features[key]===false;if(b.disabled)b.title="Unavailable in current IDE";return b;}
  function bytes(n){return n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KB":(n/1048576).toFixed(1)+" MB";}
  function status(text,bad=false){$("status").textContent=text;$("status").classList.toggle("error",bad);}
  function setTabs(){nav.replaceChildren();for(const [id,label] of tabs){const b=button(label,()=>navigate(id),id===tab?"active":"");b.setAttribute("aria-current",id===tab?"page":"false");b.dataset.tab=id;nav.append(b);}}
  function metric(label,n,detail,go){const b=button("",()=>navigate(go),"metric");return add(b,el("span","metric-label",label),el("strong","metric-value",n),el("span","muted",detail));}
  function fileRow(file,options={}){
    const row=el("div","file-row"),info=el("div","file-info");row.dataset.file=file.id;
    add(info,button(file.name,()=>post("open",{id:file.id}),"text-button"),el("small","muted",file.id));
    add(row,info,el("span","type",file.kind),el("span","muted size",bytes(file.bytes)));
    const actions=el("div","row-actions");
    if(options.run&&file.kind==="script"){const b=button("Console",()=>post("runNative",{id:file.id}));b.disabled=features.execute===false;add(actions,b,button("Task",()=>post("runTask",{id:file.id})));}
    if(options.preview&&/\.(csv|tsv)$/i.test(file.id))add(actions,button("Preview",()=>{post("table",{id:file.id});status("Reading local preview…");}));
    add(actions,button("Open",()=>post("open",{id:file.id})));
    return add(row,actions);
  }
  function overview(){
    const hero=el("div","welcome");
    add(hero,el("div","eyebrow","LOCAL RESEARCH WORKSPACE"),el("h2","",inventory.name),el("p","muted","A single home for your code, evidence, data, notes and scientific sessions."));
    const actions=el("div","quick-actions");
    add(actions,hostButton("File explorer","explorer"),hostButton("R / Python console","console"),hostButton("Variables","variables"),hostButton("Live plots","plots"),button("New terminal",()=>post("newShell")),hostButton("Git","git"),hostButton("Search project","search"));
    add(hero,actions);main.append(hero);
    const grid=el("div","metrics"),g=inventory.graph,c=inventory.counts;
    add(grid,metric("Notes",g.nodes.length,g.edges.length+" resolved links","graph"),metric("Data assets",c.data||0,"Files indexed","files"),metric("Scripts",c.script||0,"R / Python","files"),metric("Saved figures",c.figure||0,"Project outputs","figures"));
    main.append(grid);
    const columns=el("div","columns"),left=section("Research activity","Recently modified research files"),right=section("Knowledge connections","Open a note or explore the full graph.");
    const recent=inventory.files.filter(f=>["note","script","manuscript","bibliography"].includes(f.kind)).sort((a,b)=>b.modified.localeCompare(a.modified)).slice(0,7);
    recent.forEach(f=>left.append(fileRow(f)));
    if(!recent.length)left.append(el("p","empty","No indexed research files yet."));
    [...g.nodes].sort((a,b)=>b.degree-a.degree||a.title.localeCompare(b.title)).slice(0,6).forEach(n=>{
      const row=el("div","file-row");add(row,button(n.title,()=>{selectedNote=n.id;localGraph=true;navigate("graph");},"text-button"),el("span","type",n.degree+" links"));right.append(row);
    });
    if(!g.nodes.length)right.append(el("p","empty","Add Markdown notes to build a graph."));
    right.append(button("Open knowledge graph",()=>navigate("graph"),"primary"));
    add(columns,left,right);main.append(columns);
    const researchLinks=section("Research workflow","Move from evidence and hypotheses to documented empirical results.");
    const researchActions=el("div","quick-actions");add(researchActions,button("Research lab · "+lab.experiments.length+" experiments",()=>navigate("lab"),"primary"),button("Tasks & review · "+operations.tasks.length,()=>navigate("tasks")),button("Library & citations",()=>navigate("library")),button("Environment & publishing",()=>navigate("environment")));researchLinks.append(researchActions);main.append(researchLinks);
    if(inventory.warnings.length){const warn=section("Index notices");inventory.warnings.forEach(w=>warn.append(el("p","muted",w)));main.append(warn);}
  }
  function svgEl(tag,attrs={},text){const e=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!==undefined)e.textContent=String(text);return e;}
  function layout(nodes,edges,width,height){
    const n=nodes.length,cx=width/2,cy=height/2,rad=Math.min(width,height)*.36;
    const points=nodes.map((node,i)=>({node,x:cx+Math.cos(i*2.39996323)*rad*Math.sqrt((i+1)/Math.max(n,1)),y:cy+Math.sin(i*2.39996323)*rad*Math.sqrt((i+1)/Math.max(n,1)),vx:0,vy:0}));
    const byId=new Map(points.map(p=>[p.node.id,p]));
    for(let iter=0;iter<38;iter++){
      for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
        const a=points[i],b=points[j],dx=a.x-b.x,dy=a.y-b.y,d=Math.max(9,Math.hypot(dx,dy)),f=5000/(d*d);
        a.vx+=dx/d*f;a.vy+=dy/d*f;b.vx-=dx/d*f;b.vy-=dy/d*f;
      }
      for(const edge of edges){const a=byId.get(edge.from),b=byId.get(edge.to);if(!a||!b)continue;const dx=b.x-a.x,dy=b.y-a.y,d=Math.max(1,Math.hypot(dx,dy)),f=(d-100)*.018;a.vx+=dx/d*f;a.vy+=dy/d*f;b.vx-=dx/d*f;b.vy-=dy/d*f;}
      for(const p of points){p.vx=(p.vx+(cx-p.x)*.003)*.55;p.vy=(p.vy+(cy-p.y)*.003)*.55;p.x=Math.max(45,Math.min(width-45,p.x+p.vx));p.y=Math.max(38,Math.min(height-38,p.y+p.vy));}
    }
    return {points,byId};
  }
  function graph(){
    const g=inventory.graph,all=g.nodes;
    const toolbar=el("div","toolbar"),filter=input("Find a note…",noteQuery,v=>{noteQuery=v;draw();});
    const toggle=button(localGraph?"Show entire graph":"Focus selected note",()=>{if(!selectedNote&&!localGraph){status("Select a note first.",true);return;}localGraph=!localGraph;transform={x:0,y:0,k:1};draw();});
    add(toolbar,filter,toggle,button("Reset view",()=>{transform={x:0,y:0,k:1};draw();}));main.append(toolbar);
    const shell=el("div","graph-shell"),box=el("section","graph-box"),aside=el("aside","card graph-details");main.append(add(shell,box,aside));
    function draw(){
      box.replaceChildren();aside.replaceChildren();
      toggle.textContent=localGraph?"Show entire graph":"Focus selected note";
      const chosen=all.find(n=>n.id===selectedNote),matches=all.filter(n=>(n.title+" "+n.id).toLowerCase().includes(noteQuery.toLowerCase()));
      let nodes=matches;
      if(localGraph&&chosen){const ids=new Set([chosen.id]);g.edges.forEach(e=>{if(e.from===chosen.id)ids.add(e.to);if(e.to===chosen.id)ids.add(e.from);});nodes=all.filter(n=>ids.has(n.id)&&(!noteQuery||matches.includes(n)||n.id===chosen.id));}
      const count=nodes.length;
      nodes=[...nodes].sort((a,b)=>b.degree-a.degree||a.title.localeCompare(b.title)).slice(0,160);
      if(chosen&&!nodes.includes(chosen)&&(localGraph||matches.includes(chosen))){if(nodes.length>=160)nodes.pop();nodes.push(chosen);}
      const ids=new Set(nodes.map(n=>n.id)),edges=g.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));
      box.append(el("div","graph-caption",nodes.length+" / "+count+" notes · "+edges.length+" links · Scroll to zoom, drag background to pan"));
      const width=1000,height=620,svg=svgEl("svg",{viewBox:"0 0 "+width+" "+height,role:"img","aria-label":"Interactive Markdown note graph",class:"knowledge-svg"}),layer=svgEl("g");
      svg.append(layer);box.append(svg);
      const {points,byId}=layout(nodes,edges,width,height);
      function update(){layer.setAttribute("transform","translate("+transform.x+" "+transform.y+") scale("+transform.k+")");}
      update();
      for(const edge of edges){const a=byId.get(edge.from),b=byId.get(edge.to);layer.append(svgEl("line",{x1:a.x,y1:a.y,x2:b.x,y2:b.y,class:chosen&&(edge.from===chosen.id||edge.to===chosen.id)?"edge connected":"edge"}));}
      for(const p of points){
        const n=p.node,r=Math.min(17,7+Math.sqrt(n.degree)*2.5),group=svgEl("g",{transform:"translate("+p.x+" "+p.y+")",tabindex:0,role:"button","aria-label":"Select "+n.title,class:n.id===selectedNote?"node selected":"node"});
        group.append(svgEl("circle",{r,class:n.unresolved.length?"unresolved":""}),svgEl("title",{},n.id),svgEl("text",{y:r+13,"text-anchor":"middle"},n.title.length>32?n.title.slice(0,30)+"…":n.title));
        const select=()=>{selectedNote=n.id;draw();};
        group.addEventListener("click",select);
        group.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();select();}});
        layer.append(group);
      }
      if(!nodes.length)layer.append(svgEl("text",{x:width/2,y:height/2,"text-anchor":"middle",class:"graph-empty"},"No matching notes"));
      let drag=null;
      function point(e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());}
      svg.addEventListener("wheel",e=>{e.preventDefault();const q=point(e),k=Math.max(.35,Math.min(4,transform.k*Math.exp(-e.deltaY*.001)));transform.x=q.x-(q.x-transform.x)*k/transform.k;transform.y=q.y-(q.y-transform.y)*k/transform.k;transform.k=k;update();},{passive:false});
      svg.addEventListener("pointerdown",e=>{if(e.target.closest?.(".node"))return;drag=point(e);svg.setPointerCapture(e.pointerId);});
      svg.addEventListener("pointermove",e=>{if(!drag)return;const q=point(e);transform.x+=q.x-drag.x;transform.y+=q.y-drag.y;drag=q;update();});
      svg.addEventListener("pointerup",()=>drag=null);svg.addEventListener("pointercancel",()=>drag=null);
      if(count>160)box.append(el("p","notice","Showing the 160 most connected matching notes. Search or focus a note to narrow the view."));
      if(chosen){
        add(aside,el("div","eyebrow","SELECTED NOTE"),el("h2","",chosen.title),el("p","muted break",chosen.id),button("Open in editor",()=>post("open",{id:chosen.id}),"primary"));
        const backlinks=g.edges.filter(e=>e.to===chosen.id).map(e=>all.find(n=>n.id===e.from)).filter(Boolean);
        const outgoing=g.edges.filter(e=>e.from===chosen.id).map(e=>all.find(n=>n.id===e.to)).filter(Boolean);
        for(const [label,list] of [["Backlinks",backlinks],["Outgoing links",outgoing]]){
          aside.append(el("h3","",label+" ("+list.length+")"));
          if(!list.length)aside.append(el("p","muted","None"));
          list.forEach(n=>aside.append(button(n.title,()=>{selectedNote=n.id;draw();},"link-button")));
        }
        if(chosen.unresolved.length){aside.append(el("h3","","Unresolved wikilinks"));chosen.unresolved.forEach(u=>aside.append(el("p","notice",u.target+" · "+u.reason)));}
      }else add(aside,el("h2","","Knowledge graph"),el("p","muted","Select a node to inspect backlinks and open the note."),el("p","muted",g.unresolved+" unresolved wikilinks in indexed notes."));
      aside.append(el("h3","","Note directory"));
      const list=el("div","note-list");matches.slice(0,100).forEach(n=>list.append(button(n.title,()=>{selectedNote=n.id;draw();},"link-button")));
      if(matches.length>100)list.append(el("p","muted","Search to narrow the directory."));
      aside.append(list);
    }
    draw();
  }
  function files(){
    const toolbar=el("div","toolbar"),filter=input("Search file names and paths…",query,v=>{query=v;draw();});
    const select=el("select","filter");select.setAttribute("aria-label","File type");
    for(const k of ["all","note","script","data","figure","document","manuscript","notebook","bibliography","metadata","file"]){const o=el("option","",k==="all"?"All file types":k);o.value=k;o.selected=kind===k;select.append(o);}
    select.addEventListener("change",()=>{kind=select.value;draw();});
    add(toolbar,filter,select,hostButton("Native Explorer","explorer"),hostButton("Project search","search"));main.append(toolbar);
    const results=section("Project inventory"),preview=section("Data preview","CSV / TSV preview: at most 256 KiB and 41 rows, including header. Open the full file in the IDE.");
    main.append(preview,results);
    function draw(){
      while(results.children.length>1)results.lastChild.remove();
      const matches=inventory.files.filter(f=>(kind==="all"||f.kind===kind)&&f.id.toLowerCase().includes(query.toLowerCase()));
      results.append(el("p","muted",matches.length+" matching files · showing "+Math.min(200,matches.length)));
      matches.slice(0,200).forEach(f=>results.append(fileRow(f,{run:true,preview:true})));
      if(!matches.length)results.append(el("p","empty","No matching files."));
    }
    draw();
    if(table){
      preview.append(el("h3","break",table.id));
      const wrap=el("div","table-scroll"),tbl=el("table"),body=el("tbody");
      table.rows.forEach((row,i)=>{const tr=el("tr");row.forEach(cell=>tr.append(el(i===0?"th":"td","",cell.length>300?cell.slice(0,300)+"…":cell)));body.append(tr);});
      add(tbl,body);wrap.append(tbl);preview.append(wrap);
      if(table.rowsTruncated||table.colsTruncated||table.malformed)preview.append(el("p","notice","Preview is incomplete or contains irregular quoting. Verify in the full dataset."));
      preview.append(button("Open full dataset",()=>post("open",{id:table.id}),"primary"));
    }else preview.append(el("div","empty","Choose Preview next to a CSV or TSV file."));
  }
  function figures(){
    const columns=el("div","columns figure-columns"),left=section("Saved figures","Raster files in the project; live plots are handled by Positron."),right=section("Figure viewer");
    const list=inventory.files.filter(f=>f.kind==="figure").sort((a,b)=>b.modified.localeCompare(a.modified));
    left.append(hostButton("Open live plots pane","plots"));
    for(const f of list.slice(0,200)){
      const row=el("div","file-row"),info=el("div","file-info");row.dataset.file=f.id;add(info,el("strong","break",f.name),el("small","muted break",f.id+" · "+bytes(f.bytes)));
      const b=button(/\.(png|jpe?g|gif|webp)$/i.test(f.id)?"View":"Open",()=>{selectedFigure=f.id;figure=null;if(/\.(png|jpe?g|gif|webp)$/i.test(f.id)){post("figure",{id:f.id});status("Loading local figure…");}else post("open",{id:f.id});});
      add(row,info,b);left.append(row);
    }
    if(!list.length)left.append(el("p","empty","Save an R or Python plot to your project, then Refresh."));
    if(figure&&figure.id===selectedFigure){right.append(el("h3","break",figure.id));const img=el("img","figure");img.alt="Saved scientific figure: "+figure.id;img.src=figure.data;add(right,img,button("Open in editor",()=>post("open",{id:figure.id})));}
    else right.append(el("div","empty figure-empty","Choose a saved PNG, JPEG, GIF or WebP to inspect it here."));
    main.append(add(columns,left,right));
  }
  function agents(){
    const launch=section("AI and shell sessions","Agents run in real integrated terminals. They retain their own authentication, permission prompts and usage limits.");
    const quick=el("div","quick-actions");add(quick,button("Launch AI terminal",()=>post("launchAgent"),"primary"),button("New project shell",()=>post("newShell")),hostButton("Focus terminal","terminal"),hostButton("Scientific console","console"));launch.append(quick);
    const cards=el("div","provider-grid");
    for(const [name,desc] of [["Codex","OpenAI coding agent"],["Claude Code","Anthropic coding agent"],["OpenCode","Multi-provider agent"],["Grok Build","xAI coding agent"]]){const c=el("div","provider");add(c,el("strong","",name),el("small","muted",desc));cards.append(c);}
    launch.append(cards);main.append(launch);
    const sessions=section("IDE terminals",terms.length+" open terminal"+(terms.length===1?"":"s"));
    terms.forEach(t=>{const r=el("div","file-row");add(r,el("strong","break",t.name),el("span","muted",t.active?"Active":""),button("Focus",()=>post("focusTerminal",{id:t.id})));sessions.append(r);});
    if(!terms.length)sessions.append(el("p","empty","No terminals open. Launch a shell or select an installed agent."));
    main.append(sessions);
    const guide=section("Research reproducibility","Use project-local instructions and experiment notes for portable handoffs. Do not send confidential inputs to external model providers without authorization.");
    add(guide,button("Open research home",()=>post("openHome")),button("New experiment",()=>post("newExperiment")));main.append(guide);
  }

  function field(label,control){const wrap=el("label","lab-field");return add(wrap,el("span","muted",label),control);}
  function selectField(label,items,selected,onChange,emptyLabel="Choose…"){
    const s=el("select","filter lab-select");s.setAttribute("aria-label",label);
    const empty=el("option","",emptyLabel);empty.value="";s.append(empty);
    for(const item of items){const option=el("option","",item.label);option.value=item.id;s.append(option);}
    s.value=items.some(i=>i.id===selected)?selected:"";s.addEventListener("change",()=>onChange(s.value));return field(label,s);
  }
  function stateText(s){return String(s||"unknown").replace(/-/g," ");}
  function pill(s){const p=el("span","run-state "+(["succeeded","validated","done","unchanged"].includes(s)?"positive":["failed","launch-error","rejected","changed","missing","unreadable"].includes(s)?"negative":["running","in-progress","review","lock-held","blocked"].includes(s)?"active-state":""),stateText(s));return p;}

  function taskBoard(){
    const intro=section("Research tasks & review","A local, revisioned task ledger for people and installed AI agents. Statuses are operator decisions, not observed provider activity.");
    const controls=el("div","quick-actions");add(controls,button("+ Research task",()=>post("createTask"),"primary"),button("Refresh tasks",()=>post("refresh")),button("AI terminals",()=>navigate("agents")));intro.append(controls);main.append(intro);
    const items=operations.tasks||[],lanes=[["Prepare",["proposed","ready"]],["Work",["in-progress","blocked"]],["Review",["review"]],["Closed",["done","cancelled"]]];
    const board=el("div","task-board");
    for(const [name,states] of lanes){
      const lane=el("section","task-lane"),cards=items.filter(t=>states.includes(t.status));
      add(lane,el("h3","",name+" · "+cards.length));
      for(const task of cards){
        const card=el("article","task-card");card.dataset.task=task.id;
        const heading=el("div","task-card-heading");add(heading,pill(task.status),el("small","muted","r"+task.revision));
        add(card,heading,button(task.title,()=>{selectedTask=task.id;post("inspectTask",{id:task.id});},"text-button"),el("p","muted break",task.goal.length>180?task.goal.slice(0,177)+"…":task.goal),el("small","muted break","Assignee: "+task.assignee));
        if(task.blockedBy?.length)card.append(el("p","notice",task.blockedBy.length+" prerequisite"+(task.blockedBy.length===1?"":"s")+" not complete"));
        const actions=el("div","quick-actions");add(actions,button("Inspect",()=>{selectedTask=task.id;post("inspectTask",{id:task.id});}),button("Copy brief",()=>post("copyTaskBrief",{id:task.id})));card.append(actions);lane.append(card);
      }
      if(!cards.length)lane.append(el("p","empty","No tasks"));
      board.append(lane);
    }
    main.append(board);
    if(taskDetails){
      const t=taskDetails,summary=items.find(i=>i.id===t.id),detail=section(t.title,"Task "+t.id+" · revision "+t.revision);
      const state=el("div","quick-actions");add(state,pill(t.status),el("span","muted","Assignee: "+t.assignee));
      if(summary?.allowedTransitions?.length){
        state.append(button("Advance / record decision",()=>post("transitionTask",{id:t.id,revision:t.revision}),"primary"));
        state.append(button("Reassign",()=>post("assignTask",{id:t.id,revision:t.revision})));
      }
      state.append(button("Copy task brief",()=>post("copyTaskBrief",{id:t.id})));detail.append(state);
      if(summary&&summary.revision!==t.revision)detail.append(el("p","notice","A newer revision exists. Reopen this task before changing it."));
      add(detail,el("h3","","Objective"),el("p","task-text",t.goal),el("h3","","Acceptance criteria"),el("p","task-text",t.criteria));
      const refs=el("div","quick-actions");
      for(const file of [...new Set([...(t.experiment?[t.experiment]:[]),...(t.references||[])])]){
        const b=button(file,()=>post("open",{id:file}),"text-button");b.disabled=!inventory.files.some(f=>f.id===file);refs.append(b);
      }
      if(t.runId)refs.append(button("Inspect linked run",()=>{labRun=t.runId;runDetails=null;navigate("lab");post("inspectRun",{id:t.runId});}));
      add(detail,el("h3","","Local references"),refs);
      if(!t.experiment&&!t.runId&&!t.references?.length)detail.append(el("p","muted","No references declared."));
      if(t.dependencies?.length){
        detail.append(el("h3","","Prerequisites"));
        for(const id of t.dependencies){const dep=items.find(x=>x.id===id),blocked=summary?.blockedBy?.find(x=>x.id===id);const row=el("div","file-row");add(row,el("span","break",dep?.title||blocked?.title||id),pill(blocked?.status||dep?.status||(summary?"done":"unknown")));if(dep)row.append(button("Inspect",()=>post("inspectTask",{id})));detail.append(row);}
      }
      detail.append(el("h3","","Decision history"));
      const events=el("div","task-history");add(events,el("p","muted","Revision 0 · created "+t.created));
      for(const event of t.history||[]){
        const row=el("div","history-event");add(row,el("strong","","Revision "+event.revision+" · "+event.kind+" · "+stateText(event.from)+" → "+stateText(event.to)),el("small","muted",event.created),el("p","task-text",event.reason));
        for(const file of event.evidence||[])row.append(button(file,()=>post("open",{id:file}),"text-button"));
        events.append(row);
      }
      detail.append(events);main.append(detail);
    }
    if(operations.warnings?.length){const warn=section("Operations notices");operations.warnings.forEach(w=>warn.append(el("p","notice",w)));main.append(warn);}
  }
  function verificationPanel(report){
    const box=section("Declared input verification","Checked "+report.checkedAt+" · "+report.id);
    box.classList.add("run-verification");
    const counts=report.counts;
    add(box,pill(report.allMatch?"unchanged":"changed"),el("p","muted",counts.unchanged+" unchanged · "+counts.changed+" changed · "+counts.missing+" missing · "+counts.unreadable+" unreadable"));
    for(const item of report.inputs){
      const row=el("div","audit-row");add(row,el("strong","break",item.id),pill(item.status),el("small","muted","Recorded SHA-256"),el("code","break",item.expected),el("small","muted","Current SHA-256"),el("code","break",item.observed||"Unavailable"));if(item.reason)row.append(el("p","notice",item.reason));box.append(row);
    }
    box.append(el("p","notice",report.notice));return box;
  }

  let outputVerification=null;
  function researchLab(){
    const intro=section("Research laboratory","Experiments, executed specifications, reproducibility records and handoffs. Process success is not scientific validation.");
    const actions=el("div","quick-actions");add(actions,button("+ Experiment",()=>post("newExperiment"),"primary"),button("Compare estimate CSVs",()=>post("compareEstimates")),button("New agent handoff",()=>post("newHandoff",{experiment:labExperiment||null,runId:labRun||null})),button("Refresh ledger",()=>post("refresh")));intro.append(actions);main.append(intro);
    const cols=el("div","columns lab-columns"),experiments=section("Experiments",lab.experiments.length+" indexed notes · open Markdown to edit status and scientific design."),execute=section("Tracked execution","Run in the project root using an installed CLI. Select additional inputs to hash before confirming execution.");
    if(lab.experiments.length){
      for(const ex of lab.experiments.slice(0,100)){
        const row=el("div","file-row"),info=el("div","file-info");add(info,button(ex.title,()=>post("open",{id:ex.id}),"text-button"),el("small","muted break",ex.id));add(row,info,pill(ex.status),button(labExperiment===ex.id?"Selected":"Select",()=>{labExperiment=ex.id;render();}));experiments.append(row);
      }
    }else experiments.append(el("p","empty","Create an experiment note to organize hypotheses, specifications and review."));
    const scripts=inventory.files.filter(f=>/\.(r|py|qmd|tex)$/i.test(f.id));
    const forms=el("div","lab-form");
    add(forms,selectField("Script or manuscript",scripts.map(f=>({id:f.id,label:f.id})),labScript,v=>{labScript=v;}),selectField("Link experiment (optional)",lab.experiments.map(e=>({id:e.id,label:e.title})),labExperiment,v=>{labExperiment=v;},"No experiment"));
    execute.append(forms);
    const start=button("Prepare tracked run",()=>{if(!labScript){status("Select a script or manuscript.",true);return;}post("trackedRun",{id:labScript,experiment:labExperiment||null});},"primary");
    if(operations.lock){start.disabled=true;const lock=operations.lock;execute.append(el("p","notice break","Project run lock held: "+lock.runId+" · PID "+lock.pid+" · "+lock.ownerProcess+". Refresh after completion. Never remove a lock while a process may still be active."));}
    execute.append(start);execute.append(el("p","muted small-space","Records selected input hashes, executable version, Git state, local logs and actual process exit. Never installs packages or auto-runs an agent."));
    add(cols,experiments,execute);main.append(cols);
    const ledger=section("Run history","Latest local run records · incomplete records are not assumed successful.");
    for(const r of lab.runs){
      const row=el("div","file-row run-row"),info=el("div","file-info");
      add(info,button(r.script,()=>{labRun=r.id;post("inspectRun",{id:r.id});},"text-button"),el("small","muted break",r.id+" · "+r.tool+" · "+r.inputs+" input hashes"),el("small","muted",r.started||""));
      add(row,info,pill(r.status));
      const actions=el("div","row-actions");add(actions,button("Inspect",()=>{labRun=r.id;post("inspectRun",{id:r.id});}));
      if(r.status==="running")actions.append(button("Cancel",()=>post("cancelRun",{id:r.id})));row.append(actions);ledger.append(row);
    }
    if(!lab.runs.length)ledger.append(el("p","empty","No tracked runs. Native interactive console use is separate."));
    main.append(ledger);
    if(runDetails){
      const s=runDetails.start,f=runDetails.finish,d=section("Run detail",s.id);
      add(d,el("h3","",s.script),pill(runDetails.status),el("p","muted break",s.runtimeVersion||"Runtime version unavailable"),el("p","muted break","Git: "+(s.git?.commit||"not available")+" · "+(s.git?.dirty===true?"dirty working tree":s.git?.dirty===false?"clean at start":"working-tree state unknown")));
      if(f)add(d,el("p","muted","Exit: "+String(f.exitCode??"none")+" · "+(f.finished||"")+" · "+(f.stdoutTruncated||f.stderrTruncated?"logs truncated":"logs within capture bound")));
      const files=el("div","quick-actions");for(const [name,label] of [["start.json","Start record"],["stdout.log","Stdout"],["stderr.log","Stderr"],...(f?[["finish.json","Finish record"]]:[])])files.append(button(label,()=>post("openRunArtifact",{id:s.id,name})));files.append(button("Verify declared inputs",()=>post("verifyRun",{id:s.id}),"primary"));files.append(button("Verify declared outputs",()=>post("verifyRunOutputs",{id:s.id})));d.append(files);
      d.append(el("h3","","Declared inputs · SHA-256"));
      for(const input of s.inputs){const row=el("div","hash-row");add(row,el("span","break",input.id),el("code","break",input.sha256));d.append(row);}
      d.append(el("h3","","Declared outputs ("+(s.outputs?.length||0)+")"));
      for(const id of s.outputs||[]){const result=f?.outputs?.find(x=>x.id===id);d.append(el("p","break",id+" · "+(result?.change||"No completed capture")));}
      if(f?.outputCaptureError)d.append(el("p","notice",f.outputCaptureError));
      if(outputVerification?.id===s.id){d.append(el("p","muted",outputVerification.available?(outputVerification.allMatch?"All recorded outputs match":"Output mismatch or unavailable files"):outputVerification.reason));for(const item of outputVerification.items)d.append(el("p","break",item.status+" · "+item.id));d.append(el("p","notice",outputVerification.notice));}
      d.append(el("p","notice",s.provenanceScope||"Recorded inputs only."));main.append(d);
      if(runVerification?.id===s.id)main.append(verificationPanel(runVerification));
    }
    if(comparison){
      const cmp=section("Estimate comparison",comparison.notice);
      const wrap=el("div","table-scroll"),table=el("table"),body=el("tbody");
      const labels=["Source / model","Term","Estimate","Std. error","CI (supplied)","N","Sample / estimand / inference"];
      const header=el("tr");labels.forEach(x=>header.append(el("th","",x)));body.append(header);
      for(const source of comparison.files)for(const r of source.rows){
        const tr=el("tr"),values=[source.id+" · "+r.model,r.term,String(r.estimate),String(r.stdError),r.ciLower===undefined?"—":"["+r.ciLower+", "+r.ciUpper+"]"+(r.ci_level?" ("+r.ci_level+")":""),r.nobs??"—",[r.sample,r.estimand,r.inference,r.specification].filter(Boolean).join(" · ")||"Not recorded"];
        values.forEach((v,i)=>tr.append(el("td",i===2||i===3?"numeric":"",v)));body.append(tr);
      }
      add(table,body);wrap.append(table);cmp.append(wrap);main.append(cmp);
    }
    if(lab.warnings.length){const warn=section("Lab notices");lab.warnings.forEach(w=>warn.append(el("p","notice",w)));main.append(warn);}
  }
  function literature(){
    const cols=el("div","columns library-columns"),refs=section("Project bibliography","Open the original BibTeX file, inspect basic metadata, or import an export from Zotero without changing its bytes."),local=section("Zotero desktop","Read-only local API. Enable access in Zotero Settings → Advanced; no cloud credentials or writes.");
    const bibs=inventory.files.filter(f=>f.kind==="bibliography");
    refs.append(selectField("Bibliography",bibs.map(f=>({id:f.id,label:f.id})),bibSelection,v=>{bibSelection=v;}, "Choose a .bib file"));
    const actions=el("div","quick-actions");
    add(actions,button("Read bibliography",()=>{if(!bibSelection){status("Choose a bibliography.",true);return;}post("readBibliography",{id:bibSelection});},"primary"),button("Import .bib",()=>post("importBibliography")));refs.append(actions);
    if(bibliography){
      refs.append(el("h3","break",bibliography.id));refs.append(button("Open original",()=>post("open",{id:bibliography.id})));
      const search=input("Filter citation metadata…",bibQuery,v=>{bibQuery=v;drawBib();});refs.append(search);
      const list=el("div","bibliography-list");refs.append(list);
      function drawBib(){
        list.replaceChildren();const q=bibQuery.toLowerCase(),items=bibliography.items.filter(i=>[i.title,i.authors,i.key,i.date,i.doi].join(" ").toLowerCase().includes(q));
        list.append(el("p","muted",items.length+" matching preview entries"));
        for(const i of items.slice(0,100)){
          const card=el("article","reference-row"),head=el("div","reference-head");
          add(head,el("strong","break",i.title||"(Title not supplied)"),el("small","muted break",[i.authors,i.date,i.venue].filter(Boolean).join(" · ")),el("code","break",i.key),el("small","muted break",i.doi?"DOI: "+i.doi:""));
          add(card,head);
          if(i.duplicate)card.append(el("p","notice","Duplicate key — resolve in the source bibliography."));
          else card.append(button("Copy @key",()=>post("copyCitation",{key:i.key})));
          list.append(card);
        }
        if(!items.length)list.append(el("p","empty","No matching bibliography entries."));
      }
      drawBib();
      bibliography.warnings.forEach(w=>refs.append(el("p","notice",w)));
      refs.append(el("p","muted",bibliography.notice));
    }
    const queryBox=input("Search Zotero title / creator…",zoteroQuery,v=>zoteroQuery=v);local.append(queryBox);
    const controls=el("div","quick-actions");add(controls,button("Read Zotero",()=>post("readZotero",{query:zoteroQuery,start:0}),"primary"));
    if(zotero){if(zotero.start>0)controls.append(button("Previous page",()=>post("readZotero",{query:zotero.query,start:Math.max(0,zotero.start-100)})));if(zotero.hasNext)controls.append(button("Next page",()=>post("readZotero",{query:zotero.query,start:zotero.start+100})));controls.append(button("Save selected metadata",()=>post("saveZotero")));}
    local.append(controls);
    if(zotero){
      local.append(el("p","muted",zotero.items.length+" displayed items · offset "+zotero.start+(zotero.total!==null?" · "+zotero.total+" reported results":"")));
      const list=el("div","bibliography-list");for(const i of zotero.items){
        const row=el("article","reference-row");add(row,el("strong","break",i.title||"(Untitled)"),el("p","muted break",[i.authors,i.date,i.venue].filter(Boolean).join(" · ")),el("small","muted break","Zotero key: "+i.key+(i.doi?" · DOI: "+i.doi:"")));list.append(row);
      }local.append(list);
    }else local.append(el("p","empty","Nothing is read from your library until you choose Read Zotero."));
    main.append(add(cols,refs,local));
    const papers=section("Project documents","Open project-local PDFs and other documents with the IDE's registered viewer.");
    const docs=inventory.files.filter(f=>f.kind==="document"||f.id.startsWith("literature/imports/")&&f.kind==="metadata");
    docs.slice(0,100).forEach(f=>papers.append(fileRow(f)));if(!docs.length)papers.append(el("p","empty","No local documents indexed."));main.append(papers);
  }
  function environment(){
    const cols=el("div","columns"),env=section("Runtime environment","Explicit version checks of local executables. No installation, dependency restore or model calls."),deps=section("Dependency declarations","Open lockfiles and environment specifications in the native editor.");
    env.append(button("Check installed tools",()=>post("probeEnvironment"),"primary"));
    if(versions.length)for(const v of versions){const row=el("div","file-row"),info=el("div","file-info");add(info,el("strong","",v.name+" · "+v.command),el("small","muted break",v.value||"Version not reported"));add(row,info,pill(v.available?"available":"unavailable"));env.append(row);}
    else env.append(el("p","empty","Version probes run only on request."));
    for(const d of lab.dependencies){const f=inventory.files.find(x=>x.id===d.id);if(f)deps.append(fileRow(f));}
    if(!lab.dependencies.length)deps.append(el("p","empty","No recognized renv, uv, Python or Quarto dependency declarations indexed."));
    main.append(add(cols,env,deps));
    const pub=section("Manuscripts and publishing","Explicit local Quarto/LaTeX render jobs, recorded in the research lab. Rendering may execute code; no files are published remotely.");
    const manuscripts=inventory.files.filter(f=>/\.(qmd|tex)$/i.test(f.id));
    for(const f of manuscripts){const row=el("div","file-row"),info=el("div","file-info");add(info,button(f.name,()=>post("open",{id:f.id}),"text-button"),el("small","muted break",f.id));add(row,info,button("Render tracked",()=>post("trackedRun",{id:f.id,experiment:labExperiment||null})));pub.append(row);}
    if(!manuscripts.length)pub.append(el("p","empty","Add a Quarto .qmd or LaTeX .tex manuscript."));
    main.append(pub);
  }

  function render(){setTabs();main.replaceChildren();if(!inventory){main.append(el("div","empty","Loading project inventory…"));return;}
    $("project").textContent=inventory.name+" · Research workbench";$("host").textContent=host+" · Local";
    if(tab==="graph")graph();else if(tab==="files")files();else if(tab==="figures")figures();else if(tab==="agents")agents();else if(tab==="tasks")taskBoard();else if(tab==="lab")researchLab();else if(tab==="library")literature();else if(tab==="environment")environment();else overview();
  }
  $("focus-view").addEventListener("click",()=>post("focusView"));
  $("refresh").addEventListener("click",()=>post("refresh"));
  $("new-note").addEventListener("click",()=>post("newNote"));
  $("new-experiment").addEventListener("click",()=>post("newExperiment"));
  window.addEventListener("message",e=>{
    const m=e.data;if(!m||typeof m.type!=="string")return;
    if(m.type==="busy")status("Indexing local project…");
    else if(m.type==="state"){inventory=m.inventory;features=m.features;terms=m.terminals;host=m.host;if(m.lab)lab=m.lab;if(m.operations)operations=m.operations;status(inventory.files.length+" files indexed · "+inventory.graph.nodes.length+" notes · local only");render();}
    else if(m.type==="error")status(m.message,true);
    else if(m.type==="notice")status(m.message);
    else if(m.type==="lab"){lab=m.lab;if(tab==="lab"||tab==="home"||tab==="environment")render();}
    else if(m.type==="runDetails"){runDetails=m.record;runVerification=null;outputVerification=null;if(tab==="lab")render();}
    else if(m.type==="operations"){operations=m.operations;if(["tasks","lab","home"].includes(tab))render();}
    else if(m.type==="taskDetails"){taskDetails=m.task;selectedTask=m.task.id;if(tab==="tasks")render();}
    else if(m.type==="outputVerification"){outputVerification=m.report;if(tab==="lab")render();}
    else if(m.type==="runVerification"){runVerification=m.verification;if(tab==="lab")render();}
    else if(m.type==="estimateComparison"){comparison=m.comparison;status("Estimate comparison loaded");if(tab==="lab")render();}
    else if(m.type==="bibliography"){bibliography=m.bibliography;bibSelection=bibliography.id;status("Bibliography metadata loaded");if(tab==="library")render();}
    else if(m.type==="zotero"){zotero=m.zotero;status("Local Zotero metadata loaded");if(tab==="library")render();}
    else if(m.type==="environment"){versions=m.versions;status("Local environment check complete");if(tab==="environment")render();}
    else if(m.type==="terminals"){terms=m.terminals;if(tab==="agents")render();}
    else if(m.type==="table"){table=m.preview;status("Local data preview ready");if(tab==="files")render();}
    else if(m.type==="figure"){figure=m.preview;status("Local figure ready");if(tab==="figures")render();}
  });
  // Test driver is loaded only by an Extension Development Host in Test mode.
  if(document.documentElement.dataset.potrTest==="true"){
    window.addEventListener("potrGuiTestResult",e=>post("potrGuiTestResult",{result:e.detail}));
  }
  render();post("ready");
})();
