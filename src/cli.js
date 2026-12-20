#!/usr/bin/env node
"use strict";
const path=require("node:path"),fs=require("node:fs/promises"),{parseArgs}=require("node:util");
const {scanWorkspace}=require("./workspace"),{initializeProject,createExperiment}=require("./project");
const research=require("./research"),runner=require("./runner"),tasks=require("./tasks"),{verifyRun}=require("./audit");
const {profileDataset,installScientificKit}=require("./science"),toolkit=require("./toolkit");
const agents=require("./agent-ledger"),missions=require("./missions"),workers=require("./workers");
const string={type:"string"},boolean={type:"boolean"},multi={type:"string",multiple:true};
const common={root:string};
const spec={
  init:{parent:string,name:string},
  status:common,graph:common,doctor:common,lock:common,runs:common,tasks:common,
  toolkit:common,profile:{...common,file:string},"skill-preview":{...common,name:string},"install-skills":{...common,target:string,name:multi,yes:boolean},"install-kit":{...common,yes:boolean,"sample-preview":boolean},
  "experiment-create":{...common,name:string},
  run:{...common,script:string,input:multi,output:multi,experiment:string,yes:boolean},
  "verify-run":{...common,id:string},"verify-outputs":{...common,id:string},
  "task-create":{...common,title:string,goal:string,criteria:string,assignee:string,dependency:multi,reference:multi,experiment:string,run:string},
  "task-inspect":{...common,id:string},
  "task-transition":{...common,id:string,revision:string,to:string,reason:string,evidence:multi},
  "task-assign":{...common,id:string,revision:string,to:string,reason:string},
  "task-brief":{...common,id:string},
  "agent-new":{...common,provider:string,yes:boolean},"agent-list":common,
  "agent-history":{...common,id:string},"agent-read":{...common,id:string,turn:string},
  "agent-turn":{...common,id:string,message:string,task:string,revision:string,yes:boolean},
  "mission-new":{...common,title:string,objective:string,step:multi},"mission-list":common,
  "mission-inspect":{...common,id:string},"mission-prepare":{...common,id:string},
  "mission-dispatch":{...common,id:string,step:string,hash:string,yes:boolean},
  "mission-review":{...common,id:string,step:string,decision:string,note:string},
  "worker-new":{...common,label:string,task:string,yes:boolean},"worker-list":common,
  "worker-inspect":{...common,id:string},"worker-diff":{...common,id:string},"worker-brief":{...common,id:string}
};
const HELP=[
  "Potr research operations — local command line",
  "Usage: node src/cli.js COMMAND [--root PROJECT] [options]",
  "",
  "  init --parent DIR --name SLUG        create a new project",
  "  status | graph | doctor | lock      project inventory, graph, tools or lock",
  "  experiment-create --name SLUG        create experiment note",
  "  run --script FILE [--input FILE ...] [--output outputs/FILE ...] [--experiment NOTE] --yes",
  "  runs | verify-run --id RUN           list records or check declared input hashes",
  "  verify-outputs --id RUN              compare recorded output fingerprints",
  "  toolkit | profile --file DATASET     list reviewed tools or profile local data",
  "  skill-preview --name SKILL           show bundled text instructions",
  "  install-skills --target agents|claude|opencode --name SKILL ... --yes",
  "  install-kit --yes [--sample-preview] copy exporters; optionally add local OLS provenance helper",
  "  tasks | task-inspect --id TASK",
  "  task-create --title TITLE --goal GOAL --criteria CRITERIA [--assignee PROVIDER]",
  "              [--dependency TASK ...] [--reference FILE ...] [--experiment NOTE] [--run RUN]",
  "  task-transition --id TASK --revision N --to STATE --reason TEXT [--evidence FILE ...]",
  "  task-assign --id TASK --revision N --to PROVIDER --reason TEXT",
  "  task-brief --id TASK                  output a Markdown brief, never send it",
  "  agent-new --provider opencode|codex|claude --yes  create a saved ACP session",
  "  agent-list | agent-history --id AGENT | agent-read --id AGENT --turn TURN",
  "  agent-turn --id AGENT --message TEXT --yes",
  "  agent-turn --id AGENT --task TASK --revision N --yes (review task-brief first)",
  "  mission-new --title TITLE --objective TEXT --step TASK_ID:AGENT_ID [--step ...]",
  "  mission-list | mission-inspect --id MISSION | mission-prepare --id MISSION",
  "  mission-dispatch --id MISSION --step N --hash SHA256 --yes",
  "  mission-review --id MISSION --step N --decision accept|reject --note TEXT",
  "  worker-new --label LABEL [--task TASK] --yes",
  "  worker-list | worker-inspect --id WORKER | worker-diff --id WORKER | worker-brief --id WORKER",
  "",
  "Paths inside projects use forward-slash relative paths. --root defaults to cwd.",
  "All successful commands except task-brief output JSON. verify-run exits 2 on mismatch.",
  "run requires --yes: code executes with your own permissions, not inside a sandbox.",
  "Task states are human-managed records, not automatic agent execution.",
  "Use only trusted projects. Agent commands can contact configured providers and use local tools.",
  "Agent commands require --yes. Potr denies client-side tool requests; this is not a sandbox.",
  "Responses are saved locally; avoid secrets in prompts, shell history and Git."
].join("\n");
function required(v,name){if(typeof v!=="string"||!v.trim())throw Error("Missing --"+name);return v;}
function revision(v){if(typeof v!=="string"||!/^(0|[1-9]\d*)$/.test(v)||!Number.isSafeInteger(Number(v)))throw Error("Provide a nonnegative integer --revision.");return Number(v);}
function out(value){process.stdout.write(JSON.stringify(value,null,2)+"\n");}
async function main(argv){
  const [command,...args]=argv;
  if(!command||command==="--help"||command==="help"){process.stdout.write(HELP+"\n");return;}
  if(!Object.hasOwn(spec,command))throw Error("Unknown command: "+command);
  const {values:v}=parseArgs({args,options:spec[command],strict:true,allowPositionals:false});
  if(command==="init"){out({root:await initializeProject(path.resolve(required(v.parent,"parent")),required(v.name,"name"))});return;}
  const root=await fs.realpath(path.resolve(v.root||process.cwd()));
  if(!(await fs.stat(root)).isDirectory())throw Error("Project root must be a directory.");
  switch(command){
    case "status":{
      const inv=await scanWorkspace(root);
      const [ex,rr,tt,lock]=await Promise.all([research.listExperiments(root,inv),runner.listRuns(root),tasks.listTasks(root),runner.inspectLock(root)]);
      out({project:inv.name,files:inv.files.length,counts:inv.counts,graph:{nodes:inv.graph.nodes.length,edges:inv.graph.edges.length,unresolved:inv.graph.unresolved},experiments:ex.items,runs:rr.items,tasks:tt.items.map(({goal,criteria,references,...t})=>t),lock,warnings:[...inv.warnings,...ex.warnings,...rr.warnings,...tt.warnings]});break;
    }
    case "graph":{const inv=await scanWorkspace(root);out({graph:inv.graph,warnings:inv.warnings});break;}
    case "doctor":out({tools:await runner.toolVersions(root),note:"Version probes only. No packages installed."});break;
    case "lock":out({lock:await runner.inspectLock(root)});break;
    case "experiment-create":out({file:await createExperiment(root,required(v.name,"name"))});break;
    case "runs":out(await runner.listRuns(root));break;
    case "verify-run":{
      const result=await verifyRun(root,required(v.id,"id"));out(result);if(!result.allMatch)process.exitCode=2;break;
    }
    case "verify-outputs":{const report=await runner.verifyRunOutputs(root,required(v.id,"id"));out(report);if(!report.allMatch)process.exitCode=2;break;}
    case "run":{
      if(!v.yes)throw Error("Explicit --yes is required to execute local code.");
      let running=null,interrupted=false;
      const signal=()=>{interrupted=true;if(running)void runner.cancelRun(root,running.id).catch(()=>{});};
      process.on("SIGINT",signal);process.on("SIGTERM",signal);
      try{
        running=await runner.startRun(root,{script:required(v.script,"script"),inputs:v.input||[],outputs:v.output||[],experiment:v.experiment||null});
        if(interrupted)await runner.cancelRun(root,running.id).catch(()=>{});
        const finish=await running.done;out({id:running.id,start:running.start,finish});
        if(finish.status!=="succeeded"||!finish.persisted||!finish.lockReleased)process.exitCode=1;
      }finally{process.removeListener("SIGINT",signal);process.removeListener("SIGTERM",signal);}
      break;
    }
    case "toolkit":out(toolkit.catalog());break;
    case "profile":out(await profileDataset(root,required(v.file,"file")));break;
    case "skill-preview":out(toolkit.skillByName(required(v.name,"name")));break;
    case "install-skills":
      if(!v.yes)throw Error("Explicit --yes is required to create project skills.");
      out(await toolkit.installSkills(root,required(v.target,"target"),v.name||[]));break;
    case "install-kit":
      if(!v.yes)throw Error("Explicit --yes is required to copy exporter files.");
      out(await installScientificKit(root,{samplePreview:v["sample-preview"]===true}));break;
    case "worker-new":if(!v.yes)throw Error("Explicit --yes is required to create a Git worktree.");out(await workers.createWorker(root,{label:required(v.label,"label"),taskId:v.task},{authorized:true}));break;
    case "worker-list":out(await workers.listWorkers(root));break;
    case "worker-inspect":out(await workers.inspectWorker(root,required(v.id,"id")));break;
    case "worker-diff":out(await workers.diffWorker(root,required(v.id,"id")));break;
    case "worker-brief":out(await workers.workerBrief(root,required(v.id,"id")));break;
    case "mission-new":out(await missions.createMission(root,{title:required(v.title,"title"),objective:required(v.objective,"objective"),steps:(v.step||[]).map(x=>{const [taskId,sessionId,...extra]=x.split(":");if(extra.length||!sessionId)throw Error("Use TASK_ID:AGENT_ID for --step.");return {taskId,sessionId};})}));break;
    case "mission-list":out(await missions.listMissions(root));break;
    case "mission-inspect":out(await missions.inspectMission(root,required(v.id,"id")));break;
    case "mission-prepare":out(await missions.prepareStep(root,required(v.id,"id")));break;
    case "mission-review":out(await missions.reviewStep(root,required(v.id,"id"),{step:revision(v.step),decision:required(v.decision,"decision"),handoff:required(v.note,"note")}));break;
    case "mission-dispatch":{
      if(!v.yes)throw Error("Explicit --yes is required to dispatch a mission step.");
      const controller=new AbortController(),cancel=()=>controller.abort();
      process.on("SIGINT",cancel);process.on("SIGTERM",cancel);
      try{const m=await missions.dispatchStep(root,required(v.id,"id"),{step:revision(v.step),promptSha256:required(v.hash,"hash")},{authorized:true,signal:controller.signal});out(m);if(!m.steps[revision(v.step)-1]?.finish?.reviewable)process.exitCode=2;}
      finally{process.removeListener("SIGINT",cancel);process.removeListener("SIGTERM",cancel);}break;
    }
    case "agent-list":out(await agents.listSessions(root));break;
    case "agent-history":out(await agents.listTurns(root,required(v.id,"id")));break;
    case "agent-read":out(await agents.getTurn(root,required(v.id,"id"),required(v.turn,"turn")));break;
    case "agent-new":case "agent-turn":{
      if(!v.yes)throw Error("Explicit --yes is required to launch an agent or send a prompt.");
      const controller=new AbortController(),cancel=()=>controller.abort();
      process.on("SIGINT",cancel);process.on("SIGTERM",cancel);
      try{
        const opts={authorized:true,signal:controller.signal};
        if(command==="agent-new")out(await agents.createSession(root,required(v.provider,"provider"),opts));
        else{
          if((v.task!==undefined)===(v.message!==undefined))throw Error("Choose exactly one --task or --message.");
          if(v.message!==undefined&&v.revision!==undefined)throw Error("--revision is for task prompts only.");
          const request=v.task!==undefined?{taskId:v.task,revision:revision(v.revision)}:{message:v.message};
          const result=await agents.sendTurn(root,required(v.id,"id"),request,opts);
          out(result);if(result.status!=="completed"||!result.finish.processExited||result.finish.responseTruncated)process.exitCode=2;
        }
      }finally{process.removeListener("SIGINT",cancel);process.removeListener("SIGTERM",cancel);}
      break;
    }
    case "tasks":out(await tasks.listTasks(root));break;
    case "task-inspect":out(await tasks.getTask(root,required(v.id,"id")));break;
    case "task-create":out(await tasks.createTask(root,{title:required(v.title,"title"),goal:required(v.goal,"goal"),criteria:required(v.criteria,"criteria"),assignee:v.assignee,dependencies:v.dependency||[],references:v.reference||[],experiment:v.experiment,runId:v.run}));break;
    case "task-transition":case "task-assign":out(await tasks.changeTask(root,required(v.id,"id"),{kind:command==="task-transition"?"transition":"assign",revision:revision(v.revision),to:required(v.to,"to"),reason:required(v.reason,"reason"),evidence:v.evidence||[]}));break;
    case "task-brief":process.stdout.write(await tasks.taskBrief(root,required(v.id,"id")));break;
  }
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{process.stderr.write("Potr: "+e.message+"\n");process.exitCode=1;});
module.exports={main};
