"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),{projectDir}=require("./research");
const sources=Object.freeze([
  ["DuckDB","duckdb/duckdb","Data","Adapter","Bounded local CSV/TSV/Parquet profiling through Python"],
  ["fixest","lrberge/fixest","Econometrics","Adapter","Explicit covariance, coefficient and confidence interval export"],
  ["PyFixest","py-econometrics/pyfixest","Econometrics","Adapter","Single fitted model tidy table export"],
  ["statsmodels","statsmodels/statsmodels","Econometrics","Adapter","Export actual linear-regression results and covariance"],
  ["modelsummary","vincentarelbundock/modelsummary","Publishing","Reference","Publication tables; run through normal R workflow"],
  ["broom","tidymodels/broom","Econometrics","Reference","Tidy model results"],
  ["maketables","py-econometrics/maketables","Publishing","Reference","Python regression tables"],
  ["targets","ropensci/targets","Reproducibility","Workflow","Declarative R pipeline guidance"],
  ["renv","rstudio/renv","Reproducibility","Workflow","R environment guidance"],
  ["uv","astral-sh/uv","Reproducibility","Workflow","Python environment guidance"],
  ["Quarto","quarto-dev/quarto-cli","Publishing","Existing adapter","Tracked local rendering"],
  ["Agent Skills","agentskills/agentskills","Agents","Format","Original Potr skills in the open SKILL.md format"],
  ["Anthropic skills","anthropics/skills","Agents","Reference","Procedural skill design; not imported"],
  ["Scientific Agent Skills","K-Dense-AI/scientific-agent-skills","Agents","Reference","Research workflow ideas; no third-party skill execution"],
  ["ACP","agentclientprotocol/agent-client-protocol","Agents","Candidate","Standardized agent communication; separate future adapter"],
  ["Codex ACP","agentclientprotocol/codex-acp","Agents","Candidate","Codex protocol adapter; not launched by Potr"],
  ["Claude ACP","agentclientprotocol/claude-agent-acp","Agents","Candidate","Claude protocol adapter; not launched by Potr"],
  ["OpenCode","anomalyco/opencode","Agents","Existing adapter","Native terminal launcher and compatible project skills"],
  ["Dataview","blacksmithgu/obsidian-dataview","Knowledge","Reference","Metadata-oriented note navigation"],
  ["Foam","foambubble/foam","Knowledge","Existing optional","Markdown knowledge management"],
  ["Better BibTeX","retorquere/zotero-better-bibtex","Literature","Existing workflow","Stable citation-key exports; no direct plugin calls"],
  ["did","bcallaway11/did","Econometrics","Workflow","Modern staggered DiD guidance"],
  ["EventStudyInteract","lsun20/EventStudyInteract","Econometrics","Reference","Methodology only; no Stata integration"],
  ["linearmodels","bashtage/linearmodels","Econometrics","Reference","Panel data and IV methods"]
].map(([name,repo,category,status,note])=>Object.freeze({name,repo,category,status,note,url:"https://github.com/"+repo})));
const scope=Object.freeze({"agents":".agents","claude":".claude","opencode":".opencode"});
const raw=[
 ["potr-data-audit","Audit a dataset before analysis, including keys, missingness, coverage, duplicates and data lineage.","Data",
  ["Establish the source, collection dates, unit of observation, population, access restrictions and expected keys. Treat raw inputs as read-only.",
   "Inspect the schema and parse assumptions; use Potr Data Profile or DuckDB to assess a bounded scan. Never interpret a prefix as a random or representative sample. For full-data checks, write a separate reviewed script with explicit scope.",
   "Check key uniqueness, missing values versus sentinel codes, join cardinalities, duplicate rows and category/measurement drift. Report denominators and missingness by relevant groups.",
   "Record dataset path, version/hash, filters, checks, unresolved issues and any transformations. Do not repair or discard observations silently."]],
 ["potr-identification","Plan or review a causal identification strategy before estimating a model.","Econometrics",
  ["State the causal question, estimand, target population, exposure, timing, outcome and counterfactual. Separate descriptive associations from causal claims.",
   "Explain assignment and identification assumptions, including confounding, interference, measurement, selection and external validity as relevant. Specify a credible design and alternatives.",
   "Pre-specify the sample, treatment definition, comparison groups, estimators, weighting and inference; justify the clustering level. Do not let significance determine the design.",
   "Write falsification and sensitivity checks, limitations and a decision log. Ask for review before changing the estimand or raw data."]],
 ["potr-panel-models","Fit and compare fixed-effects and panel specifications with fixest, PyFixest or statsmodels where appropriate.","Econometrics",
  ["Verify entity/time keys and duplicates, panel balance, within-unit variation, sample restrictions, and how missing data changes the sample.",
   "Use the user's agreed formula, fixed effects, weights and covariance specification. In R consider fixest::feols; in Python consider pyfixest.feols. Do not assume package defaults match or silently switch model.",
   "Document omitted/reference terms, collinearity, singleton handling, covariance and degrees-of-freedom corrections, cluster counts and convergence. Compare actual estimation samples.",
   "Use the optional scripts/potr-tools exporters to save estimates, standard errors and package-supplied intervals with explicit estimand/sample/inference labels. Record dependencies, code and hashes. Do not infer causality from fixed effects alone."]],
 ["potr-did-event-study","Review staggered adoption difference-in-differences and event-study design and outputs.","Econometrics",
  ["Identify adoption cohorts, never/not-yet-treated groups, treatment reversals, anticipation and event-time support. Establish the exact estimand and comparison groups.",
   "Do not default to conventional TWFE when heterogeneous treatment effects or staggered timing make comparisons problematic. Consider R did group-time ATT, fixest sunab or a validated Python counterpart only if its assumptions suit the design.",
   "Check support by cohort and horizon, reference period, aggregation weights, pre-treatment estimates, clustering, pointwise versus simultaneous intervals, and sensitivity to alternative assumptions.",
   "Use simulated data or a published replication to validate implementation; distinguish absence of evidence against pretrends from evidence of parallel trends. Export the actual event-study estimates and intervals, not invented ones."]],
 ["potr-inference-review","Review econometric uncertainty, robustness, diagnostics and specification comparisons.","Econometrics",
  ["Identify the estimand, model, observed sample and outcome units for every specification. Do not compare coefficients as though samples or scales are identical.",
   "Check covariance estimator, clustering, cluster count, small-sample corrections and model assumptions. Use package-provided intervals and label confidence levels. Never substitute normal intervals for supplied finite-sample inference.",
   "Choose diagnostics relevant to the estimator and study design, e.g. residual plots, leverage, serial correlation or weak instruments. Explain diagnostic limitations; do not mechanically apply all tests.",
   "Compare prespecified sensitivity analyses, negative controls and alternative samples. Distinguish specification changes from inference changes. Record null results and failures."]],
 ["potr-reproducible-run","Prepare a reviewable R/Python replication with dependency locks, hashes and recorded execution.","Reproducibility",
  ["Inspect renv.lock, uv.lock, requirements and existing project instructions before modifying the environment. Never auto-install or restore packages without approval.",
   "Separate raw inputs, transformation code and outputs. Make the entry point deterministic where feasible, including explicit seeds and working directory. Consider targets for an established R pipeline.",
   "Use Potr tracked execution with the script and declared inputs. Verify input hashes before replication; remember declared hashes are not a full dependency trace or isolated environment.",
   "Capture logs, package versions, produced files and numerical tolerances. Compare results with reference outputs. Report failures, unknown dependencies and remaining reproduction gaps."]],
 ["potr-literature-review","Conduct a source-grounded economics literature review and maintain verified Zotero/BibTeX records.","Literature",
  ["Define question, scope, eligibility and search strategy before screening. Record search dates, source identifiers and selection criteria.",
   "Prefer original papers, working-paper versions and official datasets. Record DOI or stable URL and verify author, title, year and version before citing. Do not fabricate citations.",
   "Extract research question, data, identification design, sample, outcomes, estimates, limitations and external validity with page or section references. Keep competing findings distinct.",
   "Use Zotero/BibTeX citation keys from the actual bibliography. Preserve source evidence and separate author claims from your interpretation. Document missing full text and search limitations."]],
 ["potr-publication","Prepare reproducible academic tables, figures and Quarto or LaTeX manuscripts.","Publishing",
  ["Use the project's existing manuscript format, bibliography and verified citations. Do not invent results or citation keys.",
   "Generate tables from fitted model objects or standardized estimate CSVs using approved tools such as modelsummary or maketables. Include sample, units, N, covariance/inference and interval levels where relevant.",
   "Keep figure generation in source code; label axes and uncertainty, export accessible figures and check that displayed numbers match the recorded run.",
   "Render locally with a tracked command only after consent. Inspect the resulting document, verify cross-references and record build versions. Do not publish remotely without authorization."]],
 ["potr-agent-review","Coordinate an independent agent review of empirical code and evidence without losing provenance.","Agents",
  ["Read AGENTS.md, the experiment note and selected task brief. Respect confidentiality and workspace permissions; do not send restricted data to providers without approval.",
   "Review the agreed specification and local references independently. Identify failures, competing explanations and evidence needed; do not silently rewrite the research question.",
   "Separate proposed patches from observed results and avoid claiming execution unless it actually occurred. Include reproducible steps and the exact code/data versions.",
   "Return evidence, disagreements and unresolved issues for human review. Keep task state transitions explicit. Do not approve your own work as independent review."]]
];
const skills=Object.freeze(raw.map(([name,description,category,steps])=>Object.freeze({name,description,category,text:["---","name: "+name,"description: "+JSON.stringify(description),"---","","# "+name,"","Follow local project instructions and obtain explicit authorization before external calls, code execution or changes to restricted material.","","## Procedure","",...steps.map((step,i)=>(i+1)+". "+step),"","## Deliverable","","A concise record of decisions, actual evidence, methods, limitations, and the next review action. Do not present an unexecuted plan as a completed result.",""].join("\n")})));
function skillByName(name){const skill=skills.find(s=>s.name===name);if(!skill)throw Error("Unknown bundled research skill.");return skill;}
function destination(target){
  if(!Object.hasOwn(scope,target))throw Error("Select agents, claude or opencode project skills.");
  return scope[target];
}
async function installSkills(root,target,names){
  const prefix=destination(target);
  if(!Array.isArray(names)||!names.length||names.length>skills.length||new Set(names).size!==names.length)throw Error("Choose distinct bundled skills.");
  const selected=names.map(skillByName),parent=await projectDir(root,[prefix,"skills"],{create:true}),result=[];
  for(const skill of selected){
    const dir=path.join(parent,skill.name),relative=prefix+"/skills/"+skill.name+"/SKILL.md";
    try{await fs.mkdir(dir,{mode:0o700});}
    catch(e){if(e.code!=="EEXIST")throw e;result.push({name:skill.name,path:relative,status:"preserved-existing"});continue;}
    await fs.writeFile(path.join(dir,"SKILL.md"),skill.text,{encoding:"utf8",flag:"wx",mode:0o600});
    result.push({name:skill.name,path:relative,status:"created"});
  }
  return result;
}
function catalog(){return {sources,skills:skills.map(({text,...skill})=>skill),targets:Object.keys(scope),notice:"Adapters are optional local interfaces; workflow/reference entries are not installed packages. Bundled skills are original text only, not imported third-party scripts."};}
module.exports={sources,skills,skillByName,installSkills,catalog};
