"use strict";
(()=>{
  const vscode=acquireVsCodeApi(),M=window.PotrResourceModel,$=id=>document.getElementById(id);
  const main=$("main"),nav=$("tabs");
  const names={files:"Files",notes:"Notes",graph:"Graph",figures:"Figures",data:"Data",links:"Links",sessions:"Sessions",tools:"Tools"};
  let inventory=null,state=null,stored=vscode.getState(),query="",noteQuery="",figureQuery="",dataQuery="",preview=null,sequence=0,expected=0,summary=null,selectedFigure="",selectedData="";
  let zoom={x:0,y:0,k:1},preferred=null;
  let profile=null,profileSequence=0,profileExpected=0,profileId="",figureMode="saved",estimateFiles=[],estimateChoice="",estimateResult=null,estimateTerm="",estimateSequence=0,estimateExpected=0,toolkitView=false,toolCatalog=null,skillPreview=null,installResults=[];
  let activeFile=null,linkTarget="",linkReport=null,linkRequest=0,linkExpected=0,followEditor=true,sessionList=[];
  let runsView=false,runLedger=null,runLock=null,runRecord=null,runAudit=null,runSelected="",runScript="",runSeq=0,ledgerExpected=0,recordExpected=0,auditExpected=0;
  let managedView=false,agentList=null,agentHistory=null,agentRecord=null,agentSelected="",agentDraft="",agentTask=null,agentBusy=false,agentSeq=0,agentListReq=0,agentHistoryReq=0,agentReadReq=0,agentDraftReq=0;
  let missionView=false,missionList=null,missionDetail=null,missionSelected="",missionPreview=null,missionResponse=null,missionSeq=0,missionStateReq=0,missionPreviewReq=0,missionResponseReq=0;
  let workerView=false,workerList=null,workerDetail=null,workerPatch=null,workerSelected="",workerSeq=0,workerStateReq=0,workerDiffReq=0;
  const post=(type,props={})=>vscode.postMessage({type,...props});
  function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;}
  function add(parent,...children){parent.append(...children);return parent;}
  function button(label,fn,cls=""){const b=el("button",cls,label);b.type="button";b.addEventListener("click",fn);return b;}
  function status(text,error=false){$("status").textContent=text;$("status").classList.toggle("error",error);}
  function search(label,value,change){const i=el("input","search");i.type="search";i.placeholder=label;i.setAttribute("aria-label",label);i.value=value;i.addEventListener("input",()=>change(i.value));return i;}
  function persist(){if(state){stored={...state};vscode.setState(stored);}}
  function changeTab(tab){if(!M.tabs.includes(tab))return;preferred=tab;if(!state)return;state.tab=tab;persist();render();if(tab==="tools"){post("summary");if(runsView)loadRuns();}if(tab==="sessions"){post("sessions");if(workerView)refreshWorkers();else if(missionView)refreshMissions();else if(managedView)refreshAgents();}if(tab==="links")loadLinks();}
  function selectNote(id,tab){
    state.selectedNote=id;zoom={x:0,y:0,k:1};if(tab)state.tab=tab;persist();render();
  }
  function open(id){post("open",{id});}
  function inspectLinks(id){linkTarget=id;followEditor=false;linkReport=null;changeTab("links");}
  function loadLinks(){if(!state||!inventory)return;const id=followEditor?activeFile:linkTarget;if(!id||!inventory.files.some(f=>f.id===id)){linkExpected=++linkRequest;linkReport=null;render();return;}linkExpected=++linkRequest;post("linkedAssets",{id,request:linkExpected});}
  function request(id){
    expected=++sequence;preview=null;status("Reading local preview…");
    post("preview",{id,request:expected});
  }
  function size(bytes){return bytes<1024?bytes+" B":bytes<1048576?(bytes/1024).toFixed(1)+" KB":(bytes/1048576).toFixed(1)+" MB";}
  function kindLabel(f){const ext=f.id.includes(".")?f.id.split(".").pop().toUpperCase():f.kind;return ext.length<8?ext:f.kind;}
  function blank(text){return el("p","empty",text);}
  function detail(label,text){return add(el("div","detail"),el("span","muted",label),el("strong","",text));}
  function row(file,actions=[]){
    const r=el("div","file-row");r.dataset.file=file.id;
    const label=button(file.name,()=>open(file.id),"file-name");
    const content=el("div","file-content");
    add(content,label,el("small","muted path",file.id));
    const badge=el("span","file-type",kindLabel(file));
    const right=el("div","actions");actions.forEach(a=>right.append(a));
    const link=button("Links",()=>inspectLinks(file.id),"link-action");link.title="Inspect explicit references";right.append(link);
    return add(r,badge,content,right);
  }
  function section(title,detailText){
    const s=el("section","section");if(title)s.append(el("h3","",title));if(detailText)s.append(el("p","muted",detailText));return s;
  }
  function tabs(){
    nav.replaceChildren();
    for(const id of M.tabs){
      const b=button(names[id],()=>changeTab(id),state?.tab===id?"active":"");
      b.dataset.tab=id;b.setAttribute("aria-current",state?.tab===id?"page":"false");nav.append(b);
    }
  }
  function browse(){
    const filter=search("Find a file…",query,v=>{query=v;draw();});
    main.append(filter);
    const crumbs=el("div","breadcrumbs"),list=el("div","list");main.append(crumbs,list);
    function folder(id){state.folder=M.normalizeFolder(inventory.files,id);query="";filter.value="";persist();draw();}
    function draw(){
      const result=M.browse(inventory.files,state.folder,query);
      state.folder=result.folder;crumbs.replaceChildren();list.replaceChildren();
      if(result.searching)crumbs.append(el("span","muted",result.total+" matching files across project"));
      else{
        crumbs.append(button("Project",()=>folder(""),"crumb"));
        let current="";
        for(const part of state.folder.split("/").filter(Boolean)){current=current?current+"/"+part:part;const dest=current;crumbs.append(el("span","muted","/"),button(part,()=>folder(dest),"crumb"));}
        if(state.folder)list.append(button("↰  Parent folder",()=>folder(result.parent),"parent"));
      }
      for(const entry of result.entries){
        if(entry.type==="folder"){
          const r=el("div","file-row folder-row");r.dataset.folder=entry.id;
          add(r,el("span","folder-icon","▸"),button(entry.name,()=>folder(entry.id),"file-name"),el("span","muted",""+entry.count));list.append(r);
        }else{
          const actions=[];
          if(/\.(csv|tsv)$/i.test(entry.id))actions.push(button("Preview",()=>{selectedData=entry.id;changeTab("data");request(entry.id);}));
          if(/\.(png|jpe?g|gif|webp)$/i.test(entry.id))actions.push(button("View",()=>{selectedFigure=entry.id;figureMode="saved";changeTab("figures");request(entry.id);}));
          if(entry.kind==="note")actions.push(button("Note",()=>selectNote(entry.id,"notes")));
          list.append(row(entry,actions));
        }
      }
      if(!result.entries.length)list.append(blank("No matching indexed files."));
      if(result.total>result.entries.length)list.append(el("p","notice","Showing "+result.entries.length+" / "+result.total+". Search to narrow."));
    }
    draw();
  }
  function noteDetails(id){
    const node=inventory.graph.nodes.find(n=>n.id===id);
    if(!node)return blank("Select a note to inspect its connections.");
    const s=section(node.title,node.id);s.classList.add("note-details");
    const controls=el("div","actions");add(controls,button("Open note",()=>open(id),"primary"),button("Local graph",()=>{state.localGraph=true;selectNote(id,"graph");}),button("Assets",()=>inspectLinks(id)));
    s.append(controls);
    const links=M.backlinks(inventory.graph,id);
    for(const [label,items] of [["Backlinks",links.incoming],["Outgoing links",links.outgoing]]){
      s.append(el("h4","",label+" ("+items.length+")"));
      if(!items.length)s.append(el("p","muted","None"));
      for(const n of items.slice(0,25))s.append(button(n.title,()=>selectNote(n.id),"link"));
      if(items.length>25)s.append(el("p","muted","25 of "+items.length+" links; use the full dashboard."));
    }
    if(links.unresolved.length){
      s.append(el("h4","","Unresolved wikilinks ("+links.unresolved.length+")"));
      links.unresolved.slice(0,25).forEach(l=>s.append(el("p","notice",l.target+" · "+l.reason)));
    }
    return s;
  }
  function notes(){
    const controls=el("div","toolbar");add(controls,search("Find a note…",noteQuery,v=>{noteQuery=v;draw();}),button("+ Note",()=>post("newNote"),"primary"));main.append(controls);
    const list=el("div","list note-list");main.append(list);
    function draw(){
      list.replaceChildren();const q=noteQuery.toLowerCase(),nodes=inventory.graph.nodes.filter(n=>(n.title+" "+n.id).toLowerCase().includes(q)).sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
      for(const n of nodes.slice(0,150)){
        const r=el("div","file-row");r.dataset.note=n.id;
        const text=el("div","file-content");
        add(text,button(n.title,()=>selectNote(n.id),"file-name"+(n.id===state.selectedNote?" selected":"")),el("small","muted path",n.id));
        add(r,text,el("span","muted",n.backlinks+" back"),button("Open",()=>open(n.id)));list.append(r);
      }
      if(!nodes.length)list.append(blank("No matching indexed notes."));
      if(nodes.length>150)list.append(el("p","notice","Showing 150 of "+nodes.length+" notes."));
    }
    draw();main.append(noteDetails(state.selectedNote));
  }
  function svg(tag,attrs={},text){
    const n=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [key,value] of Object.entries(attrs))n.setAttribute(key,String(value));
    if(text!==undefined)n.textContent=String(text);return n;
  }
  function graph(){
    const controls=el("div","toolbar");
    const filter=search("Filter graph…",noteQuery,v=>{noteQuery=v;draw();});
    const toggle=button(state.localGraph?"Global":"Local",()=>{if(!state.selectedNote&&!state.localGraph){status("Select a note first.",true);return;}state.localGraph=!state.localGraph;zoom={x:0,y:0,k:1};persist();draw();});
    add(controls,filter,toggle,button("Reset",()=>{zoom={x:0,y:0,k:1};draw();}));main.append(controls);
    const canvas=el("section","graph-canvas"),details=el("div","graph-details");main.append(canvas,details);
    function draw(){
      canvas.replaceChildren();details.replaceChildren();toggle.textContent=state.localGraph?"Global":"Local";
      const graph=inventory.graph,cut=M.graphSlice(graph,{query:noteQuery,selected:state.selectedNote,local:state.localGraph,limit:80});
      const width=460,height=270,s=svg("svg",{viewBox:"0 0 "+width+" "+height,class:"graph-svg",role:"img","aria-label":"Interactive Markdown knowledge graph"}),layer=svg("g");
      s.append(layer);const points=M.layout(cut.nodes,cut.edges,width,height),map=new Map(points.map(p=>[p.id,p]));
      function update(){layer.setAttribute("transform","translate("+zoom.x+" "+zoom.y+") scale("+zoom.k+")");}
      update();
      for(const e of cut.edges){const a=map.get(e.from),b=map.get(e.to);layer.append(svg("line",{x1:a.x,y1:a.y,x2:b.x,y2:b.y,class:"edge"+(e.from===state.selectedNote||e.to===state.selectedNote?" linked":"")}));}
      for(const p of points){
        const n=p.node,r=Math.min(11,4.7+Math.sqrt(n.degree)*1.6),g=svg("g",{transform:"translate("+p.x+" "+p.y+")",class:"node"+(n.id===state.selectedNote?" selected":""),tabindex:0,role:"button","aria-label":"Select "+n.title});
        g.append(svg("circle",{r,class:n.unresolved.length?"unresolved":""}),svg("title",{},n.id));
        if(cut.nodes.length<=18||n.id===state.selectedNote)g.append(svg("text",{y:r+11,"text-anchor":"middle"},n.title.length>24?n.title.slice(0,22)+"…":n.title));
        const choose=()=>{state.selectedNote=n.id;persist();draw();};
        g.addEventListener("click",choose);g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}});
        layer.append(g);
      }
      if(!points.length)layer.append(svg("text",{x:width/2,y:height/2,"text-anchor":"middle",class:"graph-empty"},"No matching notes"));
      let drag=null;
      function point(e){const p=s.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(s.getScreenCTM().inverse());}
      s.addEventListener("wheel",e=>{e.preventDefault();const p=point(e),k=Math.max(.5,Math.min(4,zoom.k*Math.exp(-e.deltaY*.001)));zoom.x=p.x-(p.x-zoom.x)*k/zoom.k;zoom.y=p.y-(p.y-zoom.y)*k/zoom.k;zoom.k=k;update();},{passive:false});
      s.addEventListener("pointerdown",e=>{if(e.target.closest?.(".node"))return;drag=point(e);s.setPointerCapture(e.pointerId);});
      s.addEventListener("pointermove",e=>{if(!drag)return;const p=point(e);zoom.x+=p.x-drag.x;zoom.y+=p.y-drag.y;drag=p;update();});
      s.addEventListener("pointerup",()=>drag=null);s.addEventListener("pointercancel",()=>drag=null);
      add(canvas,el("p","graph-count",cut.nodes.length+" / "+cut.total+" notes · "+cut.edges.length+" links"),s);
      if(cut.total>cut.nodes.length)canvas.append(el("p","notice","Showing 80 connected matching nodes. Filter or use local mode."));
      const picker=el("select","select");picker.setAttribute("aria-label","Select graph note");
      const empty=el("option","","Select a note…");empty.value="";picker.append(empty);
      for(const n of cut.nodes){const o=el("option","",n.title);o.value=n.id;picker.append(o);}
      picker.value=cut.nodes.some(n=>n.id===state.selectedNote)?state.selectedNote:"";
      picker.addEventListener("change",()=>{state.selectedNote=picker.value;persist();draw();});
      add(details,picker,noteDetails(state.selectedNote));
    }
    draw();
  }

  function profileNumber(v){return v===null||v===undefined?"—":Number(v).toLocaleString("en-US",{maximumSignificantDigits:6});}
  function dataProfile(){
    if(!profile||profile.id!==profileId)return null;
    const box=section("Dataset profile · DuckDB",profile.id+" · "+profile.version);
    box.classList.add("dataset-profile");
    const counts=el("div","metrics");add(counts,detail("Rows read",profile.rows),detail("Columns",profile.columnCount),detail("Shown",profile.columns.length));
    box.append(counts);
    box.append(el("p","notice",profile.moreRows?"Prefix limited to 10,000 rows — not representative.":"Engine returned no further row in this bounded query; not a validation of data quality."));
    const wrap=el("div","table-scroll profile-scroll"),table=el("table"),body=el("tbody"),header=el("tr");
    ["Column / type","Null","Distinct","Numeric n","Mean","SD","Min","Max"].forEach(x=>header.append(el("th","",x)));body.append(header);
    for(const c of profile.columns){
      const tr=el("tr");
      [c.name+" · "+c.type,c.missing+(c.nonfinite?" + "+c.nonfinite+" nonfinite":""),(c.distinctCapped?"≥":"")+c.distinct,c.numericN,profileNumber(c.mean),profileNumber(c.sd),profileNumber(c.min),profileNumber(c.max)].forEach(x=>tr.append(el("td","",x)));body.append(tr);
    }
    table.append(body);wrap.append(table);box.append(wrap);box.append(el("p","muted",profile.notice));return box;
  }
  function estimates(){
    const box=section("Compare fitted model results","Select up to four standardized estimate CSVs. No model is fitted by this viewer.");
    const select=el("select","select");select.setAttribute("aria-label","Estimate CSV");
    const empty=el("option","","Choose an estimate CSV…");empty.value="";select.append(empty);
    for(const f of inventory.files.filter(f=>/\.csv$/i.test(f.id))){const o=el("option","",f.id);o.value=f.id;select.append(o);}
    select.value=estimateChoice;select.addEventListener("change",()=>estimateChoice=select.value);
    const controls=el("div","toolbar");
    add(controls,button("Add file",()=>{if(!estimateChoice||estimateFiles.includes(estimateChoice)||estimateFiles.length>=4)return;estimateFiles.push(estimateChoice);estimateResult=null;estimateExpected=++estimateSequence;render();}),button("Compare",()=>{if(!estimateFiles.length){status("Choose estimate CSVs first.",true);return;}estimateExpected=++estimateSequence;estimateResult=null;post("compareAssets",{ids:estimateFiles,request:estimateExpected});status("Reading supplied coefficient tables…");},"primary"));
    add(box,select,controls);
    for(const id of estimateFiles){const r=el("div","file-row");add(r,el("span","path",id),button("Remove",()=>{estimateFiles=estimateFiles.filter(f=>f!==id);estimateResult=null;estimateExpected=++estimateSequence;render();}));box.append(r);}
    main.append(box);
    if(!estimateResult)return;
    const v=window.PotrCoefficients.coefficientView(estimateResult,estimateTerm);estimateTerm=v.selected;
    const result=section("Coefficient comparison",v.selectedLabel);
    result.classList.add("coefficient-results");
    const term=el("select","select");term.setAttribute("aria-label","Coefficient term");
    for(const g of v.groups)term.append(el("option","",g.label));
    term.selectedIndex=v.selectedIndex;term.addEventListener("change",()=>{estimateTerm=v.groups[term.selectedIndex]?.selector??"";render();});result.append(term);
    const width=330,left=22,right=312,h=Math.max(95,v.rows.length*30+44),y=i=>18+i*30,xx=f=>left+(right-left)*f;
    const plot=svg("svg",{viewBox:"0 0 "+width+" "+h,class:"coefficient-plot",role:"img","aria-label":"Coefficient estimates with supplied confidence intervals"});
    plot.append(svg("line",{x1:xx(v.zero),x2:xx(v.zero),y1:5,y2:h-24,class:"zero-line"}));
    v.rows.forEach((r,i)=>{
      const yy=y(i);if(r.interval){plot.append(svg("line",{x1:xx(r.interval[0]),x2:xx(r.interval[1]),y1:yy,y2:yy,class:"coef-interval"}));for(const p of r.interval)plot.append(svg("line",{x1:xx(p),x2:xx(p),y1:yy-4,y2:yy+4,class:"coef-interval"}));}
      const dot=svg("circle",{cx:xx(r.point),cy:yy,r:4.5,class:"coef-point"});dot.append(svg("title",{},r.model+" · "+r.estimate));plot.append(dot,svg("text",{x:3,y:yy+3,class:"coef-index"},String(i+1)));
    });
    plot.append(svg("line",{x1:left,x2:right,y1:h-22,y2:h-22,class:"axis"}),svg("text",{x:left,y:h-7,"text-anchor":"start",class:"axis-label"},profileNumber(v.min)),svg("text",{x:right,y:h-7,"text-anchor":"end",class:"axis-label"},profileNumber(v.max)));
    result.append(plot);
    v.rows.forEach((r,i)=>{const a=el("div","estimate-row");add(a,el("strong","",String(i+1)+". "+r.model+" · "+profileNumber(r.estimate)),el("small","path",r.source+" · "+r.term),el("small","muted","SE "+profileNumber(r.stdError)+(r.interval?" · CI ["+profileNumber(r.ciLower)+", "+profileNumber(r.ciUpper)+"]"+(r.ci_level?" ("+r.ci_level+")":""):" · No supplied CI")+(r.nobs?" · N="+r.nobs:"")),el("small","muted",[r.sample,r.estimand,r.inference,r.specification].filter(Boolean).join(" · ")||"Metadata not recorded"));result.append(a);});
    if(v.total>v.rows.length)result.append(el("p","notice","Showing "+v.rows.length+" / "+v.total+" matching estimates."));
    result.append(el("p","notice",v.notice));main.append(result);
  }
  function toolkit(){
    const box=section("Scientific toolkit","Reviewed GitHub references and original research skills. Optional external packages are never installed automatically.");
    const controls=el("div","toolbar");add(controls,button("Install skills",()=>post("installSkills"),"primary"),button("Copy R/Python exporters",()=>post("installKit")),button("Back to workspace",()=>{toolkitView=false;render();}));
    box.append(controls);main.append(box);
    if(installResults.length){const s=section("Last local installation");for(const item of installResults)s.append(el("p","path",(item.path||item.id)+" · "+item.status));main.append(s);}
    if(!toolCatalog){main.append(blank("Loading reviewed tool catalog…"));return;}
    const skillList=section("Research skills",toolCatalog.skills.length+" original, project-local instruction packs");
    for(const s of toolCatalog.skills){const r=el("div","file-row skill-row"),info=el("div","file-content");add(info,el("strong","",s.name),el("small","muted",s.description));add(r,info,button("Read",()=>post("previewSkill",{name:s.name})));skillList.append(r);}
    main.append(skillList);
    if(skillPreview){const s=section(skillPreview.name,"Text only; review before installing.");s.append(el("pre","skill-text",skillPreview.text));main.append(s);}
    const catalog=section("Upstream tools",toolCatalog.sources.length+" repositories evaluated · status describes actual integration scope");
    for(const s of toolCatalog.sources){const r=el("div","file-row catalog-row"),info=el("div","file-content");add(info,el("strong","",s.name+" · "+s.status),el("small","muted",s.note));add(r,info,button("GitHub",()=>post("openToolkitSource",{repo:s.repo})));catalog.append(r);}
    catalog.append(el("p","notice",toolCatalog.notice));main.append(catalog);
  }

  function figureTab(){
    const mode=el("div","toolbar");add(mode,button("Saved figures",()=>{figureMode="saved";render();},figureMode==="saved"?"primary":""),button("Compare models",()=>{figureMode="estimates";render();},figureMode==="estimates"?"primary":""));main.append(mode);
    if(figureMode==="estimates"){estimates();return;}
    const controls=el("div","toolbar");add(controls,button("Live plots",()=>post("livePlots"),"primary"),button("Refresh",()=>post("refresh")));
    main.append(controls);
    if(preview?.kind==="figure"&&preview.preview.id===selectedFigure){
      const box=el("section","figure-panel"),img=el("img","figure");img.alt="Saved scientific figure: "+selectedFigure;img.src=preview.preview.data;
      add(box,el("p","path",selectedFigure),img,button("Open original",()=>open(selectedFigure)));main.append(box);
    }
    const filter=search("Find saved figures…",figureQuery,v=>{figureQuery=v;draw();}),list=el("div","list");add(main,filter,list);
    function draw(){
      list.replaceChildren();const files=inventory.files.filter(f=>f.kind==="figure"&&f.id.toLowerCase().includes(figureQuery.toLowerCase())).sort((a,b)=>b.modified.localeCompare(a.modified)||a.id.localeCompare(b.id));
      for(const f of files.slice(0,150)){
        const b=button(/\.(png|jpe?g|gif|webp)$/i.test(f.id)?"View":"Open",()=>{if(/\.(png|jpe?g|gif|webp)$/i.test(f.id)){selectedFigure=f.id;request(f.id);}else open(f.id);});
        list.append(row(f,[b]));
      }
      if(!files.length)list.append(blank("No saved figures. Save a plot from R or Python and refresh."));
      if(files.length>150)list.append(el("p","notice","Showing 150 of "+files.length+"."));
    }
    draw();
  }
  function dataTab(){
    const report=dataProfile();if(report)main.append(report);
    if(preview?.kind==="table"&&preview.preview.id===selectedData){
      const p=preview.preview,box=el("section","preview-panel"),wrap=el("div","table-scroll"),table=el("table"),body=el("tbody");
      p.rows.forEach((r,i)=>{const tr=el("tr");r.forEach(cell=>tr.append(el(i===0?"th":"td","",cell.length>160?cell.slice(0,157)+"…":cell)));body.append(tr);});
      table.append(body);wrap.append(table);
      add(box,el("p","path",p.id),wrap,button("Open in IDE",()=>open(p.id),"primary"));
      if(p.rowsTruncated||p.colsTruncated||p.malformed)box.append(el("p","notice","Bounded or irregular preview; inspect the full dataset."));
      box.append(el("p","muted","At most 41 rows, 60 columns, 256 KiB."));main.append(box);
    }
    const filter=search("Find a dataset…",dataQuery,v=>{dataQuery=v;draw();}),list=el("div","list");add(main,filter,list);
    function draw(){
      list.replaceChildren();const files=inventory.files.filter(f=>f.kind==="data"&&f.id.toLowerCase().includes(dataQuery.toLowerCase()));
      for(const f of files.slice(0,150)){
        const a=[el("span","muted",size(f.bytes))];
        if(/\.(csv|tsv)$/i.test(f.id))a.push(button("Preview",()=>{selectedData=f.id;request(f.id);}));
        if(/\.(csv|tsv|parquet)$/i.test(f.id))a.push(button("Profile",()=>{profileId=f.id;profile=null;profileExpected=++profileSequence;post("profileDataset",{id:f.id,request:profileExpected});status("Running bounded local DuckDB profile…");}));
        list.append(row(f,a));
      }
      if(!files.length)list.append(blank("No indexed datasets."));
      if(files.length>150)list.append(el("p","notice","Showing 150 of "+files.length+"."));
    }
    draw();
  }

  function links(){
    const id=followEditor?activeFile:linkTarget;
    const toolbar=el("div","toolbar");
    const follow=el("label","follow-editor"),check=el("input");check.type="checkbox";check.checked=followEditor;
    check.addEventListener("change",()=>{followEditor=check.checked;if(!followEditor)linkTarget=activeFile||linkTarget;linkReport=null;render();loadLinks();});
    add(follow,check,el("span","","Follow active editor"));toolbar.append(follow);main.append(toolbar);
    const picker=el("select","select");picker.setAttribute("aria-label","Inspect linked asset");
    const empty=el("option","","Choose indexed file…");empty.value="";picker.append(empty);
    for(const f of inventory.files.slice(0,5000)){const o=el("option","",f.id);o.value=f.id;picker.append(o);}
    picker.value=id||"";picker.addEventListener("change",()=>{followEditor=false;linkTarget=picker.value;linkReport=null;render();loadLinks();});main.append(picker);
    if(!id){main.append(blank("Open an indexed file or choose an asset above."));return;}
    const file=inventory.files.find(f=>f.id===id);
    if(!file){main.append(blank("This asset is not indexed."));return;}
    const header=section(file.name,file.id);header.classList.add("asset-header");
    const actions=el("div","actions");add(actions,button("Open",()=>open(id)),button("Copy link to note",()=>post("copyLink",{id}),"primary"));header.append(actions);main.append(header);
    if(linkReport?.file.id!==id){main.append(blank("Loading saved references…"));return;}
    for(const [label,items] of [["Referenced by",linkReport.incoming],["References",linkReport.outgoing]]){
      const s=section(label+" ("+items.length+")");
      if(!items.length)s.append(el("p","muted","None in the indexed saved notes."));
      for(const f of items.slice(0,100)){const r=row(f);r.dataset.link=f.id;s.append(r);}
      if(items.length>100)s.append(el("p","notice","Showing 100 of "+items.length+"."));
      main.append(s);
    }
    if(linkReport.unresolved.length){
      const s=section("Unresolved references");
      for(const r of linkReport.unresolved.slice(0,50))s.append(el("p","notice",r.target+" · "+r.reason));
      main.append(s);
    }
    main.append(el("p","muted",linkReport.notice));
    if(inventory.assetLinks?.truncated)main.append(el("p","notice","Asset link index reached its bound."));
  }

  function refreshAgents(){agentListReq=++agentSeq;post("agentList",{request:agentListReq});if(agentSelected)loadAgent(agentSelected,false);}
  function loadAgent(id,clear=true){
    if(clear){agentHistory=null;agentRecord=null;agentDraft="";agentTask=null;agentReadReq=agentDraftReq=++agentSeq;}
    agentSelected=id;agentHistoryReq=++agentSeq;post("agentHistory",{id,request:agentHistoryReq});render();
  }
  function readAgentTurn(turn){agentRecord=null;agentReadReq=++agentSeq;post("agentRead",{id:agentSelected,turn,request:agentReadReq});}
  function managedSessions(){
    const s=section("Managed agent sessions","ACP v1 · OpenCode, Codex and Claude adapters. Uses your installed provider configuration.");
    const controls=el("div","toolbar"),create=button("+ Agent session",()=>post("agentNew"),"primary");
    create.disabled=agentBusy;add(controls,button("Back to terminals",()=>{managedView=false;render();}),create,button("Refresh",refreshAgents));
    if(agentBusy)controls.append(button("Cancel operation",()=>post("agentCancel")));
    s.append(controls);main.append(s);
    const list=section("Saved sessions");
    for(const a of agentList?.items||[]){
      const r=el("div","file-row managed-session");r.dataset.agent=a.id;
      const info=el("div","file-content");add(info,el("strong","",a.provider+" · "+a.turns+" turns"),el("small","path",a.id),el("small","muted",a.locked?"Locked · inspect before recovery":a.loadSupported?"Resume supported":"Resume not advertised"));
      add(r,info,button("Inspect",()=>loadAgent(a.id)));list.append(r);
    }
    if(!agentList?.items?.length)list.append(blank(agentList?"No managed sessions yet.":"Loading saved sessions…"));
    for(const w of agentList?.warnings||[])list.append(el("p","notice",w));main.append(list);
    const current=agentList?.items.find(a=>a.id===agentSelected);
    if(!current)return;
    const prompt=section("Continue session",current.id);
    const task=button("Load research task brief",()=>{agentDraftReq=++agentSeq;post("agentTaskDraft",{id:agentSelected,request:agentDraftReq});});task.disabled=agentBusy;
    prompt.append(task);
    const area=el("textarea","agent-prompt");area.setAttribute("aria-label","Agent prompt");area.rows=6;area.maxLength=131072;area.placeholder="Type a research instruction or load a task brief.";
    area.value=agentTask?agentTask.text:agentDraft;area.readOnly=!!agentTask||agentBusy;
    area.addEventListener("input",()=>{agentDraft=area.value;send.disabled=!agentDraft.trim()||agentBusy||current.locked||!current.loadSupported;});
    prompt.append(area);
    if(agentTask){prompt.append(el("p","muted","Task "+agentTask.id+" · revision "+agentTask.revision));prompt.append(button("Clear task brief",()=>{agentTask=null;agentDraft="";render();}));}
    const send=button("Review & send",()=>post("agentSend",{id:agentSelected,...(agentTask?{task:{id:agentTask.id,revision:agentTask.revision,hash:agentTask.hash}}:{message:agentDraft})}),"primary");
    send.disabled=agentBusy||current.locked||!current.loadSupported||!(agentTask?.text||agentDraft).trim();
    prompt.append(send);prompt.append(el("p","notice","Provider-side tools and network access remain possible. Potr denies client permission requests; not a sandbox. No automatic task completion."));main.append(prompt);
    const history=section("Turn history");
    for(const t of agentHistory?.items||[]){
      const r=el("div","file-row managed-turn");r.dataset.turn=t.id;
      const info=el("div","file-content");add(info,el("strong","",t.status),el("small","path",t.id),el("small","muted",t.taskId?"Task revision "+t.taskRevision:t.created));
      add(r,info,button("Read response",()=>readAgentTurn(t.id)));history.append(r);
    }
    for(const w of agentHistory?.warnings||[])history.append(el("p","notice",w));
    if(!agentHistory?.items?.length)history.append(blank("No recorded turns."));main.append(history);
    if(agentRecord){
      const f=agentRecord.finish,r=section("Recorded agent response",agentRecord.status);r.classList.add("managed-response");
      if(f){
        r.append(el("p","muted","Stop: "+(f.stopReason||f.errorCode||"unknown")+" · "+f.permissionRequestsDenied+" permission requests denied"));
        if(f.responseTruncated||!f.processExited)r.append(el("p","notice","Response truncated or agent process exit unconfirmed."));
        r.append(el("pre","agent-response",f.response||"(No response text captured)"));
      }else r.append(el("p","notice","Incomplete turn; outcome unknown."));
      main.append(r);
    }
  }


  function refreshMissions(clear=false){
    if(clear){missionPreview=missionResponse=null;missionPreviewReq=missionResponseReq=++missionSeq;}
    missionStateReq=++missionSeq;post("missionState",{id:missionSelected||null,request:missionStateReq});
  }
  function missionBoard(){
    const s=section("Research missions","Ordered agent tasks with explicit dispatch and review. No automatic forwarding or parallel editing.");
    const controls=el("div","toolbar"),create=button("+ Mission",()=>post("missionCreate"),"primary");
    create.disabled=agentBusy;add(controls,button("Back to terminals",()=>{missionView=false;render();}),create,button("Refresh",()=>refreshMissions(true)));
    if(agentBusy)controls.append(button("Cancel operation",()=>post("agentCancel")));
    s.append(controls);main.append(s);
    const list=section("Saved missions");
    for(const m of missionList?.items||[]){
      const row=el("div","file-row mission-row");row.dataset.mission=m.id;
      const info=el("div","file-content");add(info,el("strong","",m.title),el("small","muted",m.accepted+"/"+m.total+" accepted · "+m.status));
      add(row,info,button("Inspect",()=>{missionSelected=m.id;missionDetail=null;refreshMissions(true);render();}));list.append(row);
    }
    if(!missionList?.items?.length)list.append(blank(missionList?"Create a mission from existing tasks and saved provider sessions.":"Loading missions…"));
    for(const w of missionList?.warnings||[])list.append(el("p","notice",w));main.append(list);
    const m=missionDetail;if(!m||m.id!==missionSelected)return;
    const d=section(m.title,m.status+" · "+m.id);d.classList.add("mission-detail");d.append(el("p","",m.objective));
    for(const step of m.steps){
      const row=el("div","file-row mission-step");row.dataset.step=String(step.step);
      const info=el("div","file-content");add(info,el("strong","",step.step+". "+(step.title||step.taskId)),el("small","muted",(step.provider||"Provider unavailable")+" · "+step.status+" · task "+(step.taskStatus||"unknown")));
      if(step.finish)info.append(el("small","muted","Agent outcome: "+step.finish.status));
      if(step.review)info.append(el("p","path","Review: "+step.review.handoff));
      row.append(info);
      if(step.finish?.turnId)row.append(button("Response",()=>{missionResponseReq=++missionSeq;post("missionResponse",{id:m.id,step:step.step,request:missionResponseReq});}));
      d.append(row);
    }
    if(m.status==="ready-to-prepare"){
      const b=button("Prepare next step",()=>{missionPreviewReq=++missionSeq;post("missionPreview",{id:m.id,request:missionPreviewReq});},"primary");b.disabled=agentBusy;d.append(b);
    }else if(m.status==="awaiting-review"){
      const b=button("Record review",()=>post("missionReview",{id:m.id,step:m.nextStep}),"primary");b.disabled=agentBusy;d.append(b);
      d.append(el("p","notice","Inspect the saved response and evidence before accepting. A mission review does not change task status."));
    }else if(m.status==="incomplete")d.append(el("p","notice","Dispatch started without a finish record. Do not retry blindly; inspect the agent records and processes."));
    main.append(d);
    if(missionPreview?.missionId===m.id&&missionPreview.step===m.nextStep&&m.status==="ready-to-prepare"){
      const p=missionPreview,card=section("Review exact prompt",p.provider+" · task revision "+p.revision);card.classList.add("mission-preview");
      card.append(el("pre","agent-response",p.prompt),el("small","path","SHA-256: "+p.promptSha256));
      const b=button("Dispatch reviewed step",()=>post("missionDispatch",{id:m.id,step:p.step,hash:p.promptSha256}),"primary");b.disabled=agentBusy;card.append(b);main.append(card);
    }
    if(missionResponse?.id===m.id){
      const f=missionResponse.response.finish,card=section("Step "+missionResponse.step+" response",missionResponse.response.status);card.classList.add("mission-response");
      if(f){card.append(el("p","muted","Stop: "+(f.stopReason||f.errorCode||"unknown")+(f.responseTruncated?" · truncated":"")),el("pre","agent-response",f.response||"(No response text captured)"));}
      else card.append(el("p","notice","Incomplete turn."));main.append(card);
    }
  }


  function refreshWorkers(clear=false){
    if(clear){workerPatch=null;workerDiffReq=++workerSeq;}
    workerStateReq=++workerSeq;post("workerState",{id:workerSelected||null,request:workerStateReq});
  }
  function workerBoard(){
    const s=section("Worker worktrees","Independent local branches and working directories. Shared Git metadata; not security isolation.");
    const controls=el("div","toolbar");
    add(controls,button("Back to terminals",()=>{workerView=false;render();}),button("+ Worker",()=>post("workerCreate"),"primary"),button("Refresh",()=>refreshWorkers(true)));
    s.append(controls);main.append(s);
    const list=section("Research workers");
    for(const w of workerList?.items||[]){
      const row=el("div","file-row worker-row");row.dataset.worker=w.id;
      const info=el("div","file-content");add(info,el("strong","",w.label),el("small","muted",w.status+(w.status==="ready"?(w.dirty?" · modified":" · clean")+" · "+w.commitsAhead+" commits ahead":"")),el("small","path",w.branch));
      add(row,info,button("Inspect",()=>{workerSelected=w.id;workerDetail=null;refreshWorkers(true);render();}));list.append(row);
    }
    if(!workerList?.items?.length)list.append(blank(workerList?"No workers yet. Create one from a committed Git project.":"Loading worker registry…"));
    for(const warning of workerList?.warnings||[])list.append(el("p","notice",warning));main.append(list);
    const w=workerDetail;if(!w||w.id!==workerSelected)return;
    const d=section(w.label,w.status);d.classList.add("worker-detail");
    add(d,el("p","path","Branch: "+w.branch),el("p","path","Base: "+w.base));
    if(w.taskId)d.append(el("p","path","Linked task: "+w.taskId));
    if(w.status==="ready"){
      add(d,el("p","path",w.folder),el("p","muted",(w.dirty?"Working tree modified":"Working tree clean")+" · "+w.commitsAhead+" commits ahead of base"));
      const tools=el("div","toolbar");
      add(tools,button("Open worker window",()=>post("workerOpen",{id:w.id}),"primary"),button("Inspect tracked diff",()=>{workerDiffReq=++workerSeq;post("workerDiff",{id:w.id,request:workerDiffReq});}));
      if(w.taskId)tools.append(button("Copy task brief",()=>post("workerBrief",{id:w.id})));d.append(tools);
      d.append(el("h4","","Changed / untracked paths"));
      if(w.changes.length)w.changes.forEach(change=>d.append(el("p","path",change)));
      else d.append(el("p","muted","No uncommitted changes reported."));
      d.append(el("h4","","Diff from original commit"));
      d.append(el("pre","agent-response",w.diffStat||"No tracked differences."));
      d.append(el("p","notice",w.notice));
    }else d.append(el("p","notice",w.notice||"Worker unavailable or incomplete. Inspect Git and saved records manually. No automatic cleanup."));
    main.append(d);
    if(w.status==="ready"&&workerPatch?.id===w.id){
      const p=section("Tracked patch",workerPatch.base.slice(0,12)+" → "+workerPatch.head.slice(0,12));p.classList.add("worker-patch");
      p.append(el("pre","agent-response",workerPatch.patch||"(No tracked differences)"),el("p","notice",workerPatch.notice));main.append(p);
    }
    main.append(el("p","muted","Run agents inside separate worker windows. Ignored datasets and local runtime state are not copied. No automatic launch, integration, commit, push or removal."));
  }

  function sessions(){
    if(workerView){workerBoard();return;}
    if(missionView){missionBoard();return;}
    if(managedView){managedSessions();return;}
    const s=section("Execution sessions","Switch between actual integrated terminals; no provider messages are sent.");
    const controls=el("div","toolbar");
    add(controls,button("R / Python console",()=>post("console"),"primary"),button("+ Agent",()=>post("agent")),button("+ Shell",()=>post("shell")),button("Refresh",()=>post("sessions")),button("Managed sessions",()=>{managedView=true;render();refreshAgents();},"primary"),button("Research missions",()=>{missionView=true;render();refreshMissions();},"primary"),button("Worker worktrees",()=>{workerView=true;render();refreshWorkers();},"primary"));s.append(controls);main.append(s);
    for(const [scope,label] of [["project","Project terminals"],["unknown","Other / unknown launch directory"]]){
      const matches=sessionList.filter(t=>t.scope===scope),box=section(label+" ("+matches.length+")");
      for(const t of matches){
        const r=el("div","file-row session-row");r.dataset.session=t.id;
        const info=el("div","file-content");add(info,el("strong","",t.name),el("small","muted",[(t.provider?"Launched as "+t.provider:"Provider not recorded"),t.active?"active terminal":"",scope==="unknown"?"cwd not verified":""].filter(Boolean).join(" · ")));
        add(r,info,button("Focus",()=>post("focusSession",{id:t.id})));box.append(r);
      }
      if(!matches.length)box.append(el("p","muted","No open terminals in this category."));
      main.append(box);
    }
    main.append(el("p","muted","Launch directory is not the current shell directory. Native terminal restoration is managed by the host. A terminal's presence does not establish that an AI provider is running or authenticated."));
  }

  function loadRuns(refreshDetail=true){
    ledgerExpected=++runSeq;post("runLedger",{request:ledgerExpected});
    if(refreshDetail&&runSelected)loadRun(runSelected);
  }
  function loadRun(id){
    runSelected=id;runAudit=null;auditExpected=++runSeq;
    recordExpected=++runSeq;post("runRecord",{id,request:recordExpected});
  }
  function runRecords(){
    const s=section("Tracked runs","Local execution records, independent of the interactive console. Output observations are not proof of scientific validity.");
    const actions=el("div","toolbar");add(actions,button("Back to tools",()=>{runsView=false;render();}),button("Refresh runs",loadRuns));s.append(actions);
    const picker=el("select","select");picker.setAttribute("aria-label","Tracked script");
    const empty=el("option","","Choose a script or manuscript…");empty.value="";picker.append(empty);
    const scripts=inventory.files.filter(f=>/\.(r|py|qmd|tex)$/i.test(f.id));
    for(const f of scripts){const o=el("option","",f.id);o.value=f.id;picker.append(o);}
    if(!runScript&&scripts.some(f=>f.id===activeFile))runScript=activeFile;
    picker.value=scripts.some(f=>f.id===runScript)?runScript:"";
    const launch=button("Prepare tracked run",()=>post("prepareDockedRun",{id:runScript}),"primary");
    launch.disabled=!picker.value||!!runLock;picker.addEventListener("change",()=>{runScript=picker.value;launch.disabled=!runScript||!!runLock;});
    add(s,picker,launch);
    if(runLock)s.append(el("p","notice","Project run lock held: "+runLock.runId+". Refresh after completion."));
    main.append(s);
    const list=section("Recent runs");
    for(const r of (runLedger?.items||[]).slice(0,30)){
      const row=el("div","file-row dock-run-row");row.dataset.run=r.id;
      const info=el("div","file-content");add(info,el("strong","path",r.script),el("small","muted",r.status+" · "+r.inputs+" inputs · "+r.declaredOutputs+" outputs"),el("small","muted",r.started));
      add(row,info,button("Inspect",()=>{runRecord=null;loadRun(r.id);render();}));list.append(row);
    }
    if(!runLedger?.items?.length)list.append(blank(runLedger?"No tracked runs.":"Loading run ledger…"));
    if(runLedger?.items?.length>30)list.append(el("p","muted","Showing latest 30; the full dashboard has more."));
    for(const w of runLedger?.warnings||[])list.append(el("p","notice",w));main.append(list);
    if(!runRecord||runRecord.start.id!==runSelected)return;
    const r=runRecord,d=section("Run detail",r.start.id);d.classList.add("dock-run-detail");
    add(d,el("strong","path",r.start.script),el("p","muted",r.status+" · "+(r.start.runtimeVersion||"runtime unknown")));
    const buttons=el("div","toolbar");
    for(const [name,label] of [["stdout.log","Stdout"],["stderr.log","Stderr"],["start.json","Start"],...(r.finish?[["finish.json","Finish"]]:[])])buttons.append(button(label,()=>post("openRunLog",{id:runSelected,name})));
    const verify=button("Verify inputs & outputs",()=>{runAudit=null;auditExpected=++runSeq;post("verifyRunRecord",{id:runSelected,request:auditExpected});},"primary");
    buttons.append(verify);d.append(buttons);
    d.append(el("h4","","Declared inputs ("+r.start.inputs.length+")"));
    for(const f of r.start.inputs)d.append(el("p","path",f.id));
    d.append(el("h4","","Declared outputs ("+(r.start.outputs?.length||0)+")"));
    if(!r.start.outputs?.length)d.append(el("p","muted","No outputs were declared for this run."));
    for(const id of r.start.outputs||[]){
      const record=r.finish?.outputs?.find(x=>x.id===id),row=el("div","file-row output-observation");row.dataset.output=id;
      const info=el("div","file-content");add(info,el("strong","path",id),el("small","muted",record?record.change:"No completed capture"));
      row.append(info);
      if(inventory.files.some(f=>f.id===id))row.append(button("Open current",()=>open(id)));
      d.append(row);
    }
    if(r.finish?.outputCaptureError)d.append(el("p","notice","Output capture incomplete: "+r.finish.outputCaptureError));
    main.append(d);
    if(runAudit?.inputs.id===runSelected){
      const audit=section("Current verification");audit.classList.add("dock-run-audit");
      audit.append(el("p","",runAudit.inputs.allMatch?"All declared inputs match":"Input drift or unavailable files"));
      for(const f of runAudit.inputs.inputs)audit.append(el("p","path",f.status+" · "+f.id));
      audit.append(el("h4","","Outputs"));
      const o=runAudit.outputs;
      audit.append(el("p","",o.available?(o.allMatch?"All recorded outputs match":"Output mismatch or unavailable files"):o.reason));
      for(const f of o.items)audit.append(el("p","path",f.status+" · "+f.id));
      audit.append(el("p","notice",o.notice));main.append(audit);
    }
  }

  function tools(){
    if(runsView){runRecords();return;}
    if(toolkitView){toolkit();return;}
    const s=section("Research workspace","Open the larger lab only when you need it.");
    const grid=el("div","metrics"),counts=inventory.counts;
    add(grid,detail("Scripts",counts.script||0),detail("Notes",inventory.graph.nodes.length),detail("Data",counts.data||0),detail("Figures",counts.figure||0));
    if(summary)add(grid,detail("Experiments",summary.experiments),detail("Tracked runs",summary.runs),detail("Tasks",summary.tasks));s.append(grid);
    const controls=el("div","tool-grid");
    for(const [name,action,style] of [["Research dashboard","dashboard","primary"],["New experiment","newExperiment",""],["New note","newNote",""],["AI terminal","agent",""],["Project shell","shell",""],["Scientific console","console",""],["Live plots","livePlots",""],["Variables","variables",""],["Native Explorer","explorer",""],["Restore native layout","restore",""]])controls.append(button(name,()=>post(action),style));
    controls.append(button("Tracked runs",()=>{runsView=true;render();loadRuns();},"primary"));
    controls.append(button("Scientific toolkit",()=>{toolkitView=true;render();post("toolkit");},"primary"));
    s.append(controls);main.append(s);
    if(inventory.warnings.length||summary?.warnings?.length){const notices=section("Index notices");[...inventory.warnings,...(summary?.warnings||[])].slice(0,10).forEach(w=>notices.append(el("p","notice",w)));main.append(notices);}
  }
  function render(){
    tabs();main.replaceChildren();
    if(!inventory||!state){main.append(blank("Open or choose a trusted local project."));return;}
    $("project").textContent=inventory.name;
    switch(state.tab){case "notes":notes();break;case "graph":graph();break;case "figures":figureTab();break;case "data":dataTab();break;case "links":links();break;case "sessions":sessions();break;case "tools":tools();break;default:browse();}
  }
  $("choose").addEventListener("click",()=>post("choose"));
  $("refresh").addEventListener("click",()=>post("refresh"));
  window.addEventListener("message",e=>{
    const m=e.data;if(!m||typeof m.type!=="string")return;
    if(m.type==="busy")status("Indexing project…");
    else if(m.type==="error")status(m.message,true);
    else if(m.type==="notice")status(m.message);
    else if(m.type==="reset"||m.type==="noProject"){
      workerView=false;workerList=workerDetail=workerPatch=null;workerSelected="";workerStateReq=workerDiffReq=++workerSeq;missionView=false;missionList=missionDetail=missionPreview=missionResponse=null;missionSelected="";missionStateReq=missionPreviewReq=missionResponseReq=++missionSeq;managedView=false;agentList=agentHistory=agentRecord=null;agentSelected=agentDraft="";agentTask=null;agentBusy=false;agentListReq=agentHistoryReq=agentReadReq=agentDraftReq=++agentSeq;runsView=false;runLedger=null;runLock=null;runRecord=null;runAudit=null;runSelected=runScript="";ledgerExpected=recordExpected=auditExpected=++runSeq;inventory=null;state=null;preview=null;summary=null;profile=null;profileId="";profileExpected=++profileSequence;estimateFiles=[];estimateChoice="";estimateResult=null;estimateExpected=++estimateSequence;figureMode="saved";toolkitView=false;skillPreview=null;installResults=[];expected=++sequence;preferred=null;activeFile=null;linkTarget="";linkReport=null;linkExpected=++linkRequest;sessionList=[];followEditor=true;$("project").textContent="Choose a project";status("Choose an open project.");render();
    }else if(m.type==="state"){
      const changed=state?.rootKey!==m.rootKey;
      inventory=m.inventory;state=M.restoreState(state||stored,m.rootKey,inventory.files);
      if(changed){workerView=false;workerList=workerDetail=workerPatch=null;workerSelected="";workerStateReq=workerDiffReq=++workerSeq;missionView=false;missionList=missionDetail=missionPreview=missionResponse=null;missionSelected="";missionStateReq=missionPreviewReq=missionResponseReq=++missionSeq;managedView=false;agentList=agentHistory=agentRecord=null;agentSelected=agentDraft="";agentTask=null;agentBusy=false;agentListReq=agentHistoryReq=agentReadReq=agentDraftReq=++agentSeq;runsView=false;runLedger=null;runLock=null;runRecord=null;runAudit=null;runSelected=runScript="";ledgerExpected=recordExpected=auditExpected=++runSeq;profile=null;profileId="";profileExpected=++profileSequence;estimateFiles=[];estimateChoice="";estimateResult=null;estimateExpected=++estimateSequence;figureMode="saved";toolkitView=false;skillPreview=null;installResults=[];activeFile=null;linkTarget="";linkReport=null;linkExpected=++linkRequest;sessionList=[];followEditor=true;query=noteQuery=figureQuery=dataQuery="";preview=null;summary=null;selectedFigure=selectedData="";expected=++sequence;zoom={x:0,y:0,k:1};}
      if(M.tabs.includes(m.preferredTab))state.tab=m.preferredTab;
      else if(preferred&&M.tabs.includes(preferred))state.tab=preferred;
      preferred=null;persist();render();status(inventory.files.length+" files · "+inventory.graph.nodes.length+" notes"+(inventory.truncated?" · bounded index":""));
      if(state.tab==="tools"){post("summary");if(runsView)loadRuns(false);}if(state.tab==="links")loadLinks();if(state.tab==="sessions"){post("sessions");if(workerView)refreshWorkers();else if(missionView)refreshMissions();else if(managedView)refreshAgents();}
    }else if(m.type==="selectTab")changeTab(m.tab);
    else if(m.type==="preview"&&m.request===expected){preview={kind:m.kind,preview:m.preview};render();status("Local preview ready");}
    else if(m.type==="summary"){summary=m.summary;if(state?.tab==="tools")render();}
    else if(m.type==="context"){const changed=activeFile!==m.activeFile;activeFile=m.activeFile;sessionList=m.sessions||[];if(state?.tab==="sessions")render();if(state?.tab==="links"&&followEditor&&changed){linkReport=null;render();loadLinks();}}
    else if(m.type==="linkedAssets"&&m.request===linkExpected){linkReport=m.result;if(state?.tab==="links")render();}
    else if(m.type==="profileResult"&&m.request===profileExpected){profile=m.profile;if(state?.tab==="data")render();status("Local dataset profile ready");}
    else if(m.type==="coefficientResults"&&m.request===estimateExpected){estimateResult=m.comparison;if(state?.tab==="figures")render();status("Supplied coefficient tables loaded");}
    else if(m.type==="workerState"&&m.request===workerStateReq){workerList=m.list;workerDetail=m.detail;if(state?.tab==="sessions"&&workerView)render();}
    else if(m.type==="workerDiff"&&m.request===workerDiffReq){workerPatch=m.diff;if(state?.tab==="sessions"&&workerView)render();}
    else if(m.type==="workerChanged"){workerSelected=m.id;refreshWorkers(true);}
    else if(m.type==="missionState"&&m.request===missionStateReq){missionList=m.list;missionDetail=m.detail;if(state?.tab==="sessions"&&missionView)render();}
    else if(m.type==="missionPreview"&&m.request===missionPreviewReq){missionPreview=m.preview;if(state?.tab==="sessions"&&missionView)render();}
    else if(m.type==="missionResponse"&&m.request===missionResponseReq){missionResponse=m;if(state?.tab==="sessions"&&missionView)render();}
    else if(m.type==="missionChanged"){missionSelected=m.id;refreshMissions(true);}
    else if(m.type==="agentList"&&m.request===agentListReq){agentList=m.result;if(state?.tab==="sessions"&&managedView)render();}
    else if(m.type==="agentHistory"&&m.request===agentHistoryReq&&m.id===agentSelected){agentHistory=m.result;if(state?.tab==="sessions"&&managedView)render();}
    else if(m.type==="agentRead"&&m.request===agentReadReq&&m.id===agentSelected){agentRecord=m.result;if(state?.tab==="sessions"&&managedView)render();}
    else if(m.type==="agentTaskDraft"&&m.request===agentDraftReq){agentTask=m.task;agentDraft="";if(state?.tab==="sessions"&&managedView)render();}
    else if(m.type==="agentBusy"){agentBusy=m.busy;if(state?.tab==="sessions"&&(managedView||missionView))render();}
    else if(m.type==="agentChanged"){agentSelected=m.id;agentDraft="";agentTask=null;agentRecord=null;refreshAgents();if(m.turn)readAgentTurn(m.turn);}
    else if(m.type==="runLedger"&&m.request===ledgerExpected){runLedger=m.ledger;runLock=m.lock;if(state?.tab==="tools"&&runsView)render();}
    else if(m.type==="runRecord"&&m.request===recordExpected){runRecord=m.record;if(state?.tab==="tools"&&runsView)render();}
    else if(m.type==="runAudit"&&m.request===auditExpected){runAudit={inputs:m.inputs,outputs:m.outputs};if(state?.tab==="tools"&&runsView)render();}
    else if(m.type==="runChanged"&&runsView){runSelected=m.id;loadRuns();}
    else if(m.type==="toolkit"){toolCatalog=m.catalog;if(state?.tab==="tools"&&toolkitView)render();}
    else if(m.type==="skillPreview"){skillPreview=m.skill;if(state?.tab==="tools"&&toolkitView)render();}
    else if(m.type==="toolkitInstall"){installResults=m.installed;if(state?.tab==="tools"&&toolkitView)render();status("Local installation complete; existing files preserved.");}
  });
  if(document.documentElement.dataset.potrTest==="true")window.addEventListener("potrGuiTestResult",e=>post("potrGuiTestResult",{result:e.detail}));
  render();post("ready");
})();
