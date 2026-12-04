"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");

function slugError(name) {
  if (typeof name !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(name))
    return "Use 1–63 lowercase ASCII letters, digits or hyphens; start with a letter or digit.";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name))
    return "This name is reserved on Windows.";
  return undefined;
}

function assertSlug(name) {
  const error = slugError(name);
  if (error) throw new Error(error);
}

function experimentMarkdown(slug, created) {
  assertSlug(slug);
  if (typeof created !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(created)) throw new Error("Expected ISO date.");
  return [
    "---", "kind: experiment", `id: ${slug}`, `created: ${created}`, "status: proposed", "---", "",
    `# ${slug}`, "", "Related: [[Research question]] · [[Identification]]", "",
    "## Hypothesis and estimand", "", "## Data and sample restrictions", "",
    "## Identification assumptions and threats", "", "## Specification and inference", "",
    "## Planned robustness and falsification tests", "", "## Reproducibility record", "",
    "- Data source / version:", "- Code path / commit:", "- R or Python / dependency lockfile:",
    "- Execution date / run identifier:", "- Result artifact:", "",
    "## Results and limitations", "", "## Human review and decision", ""
  ].join("\n");
}

function projectFiles(slug) {
  assertSlug(slug);
  return {
    "research.json": JSON.stringify({schemaVersion:1,kind:"potr-research-project",slug,notes:"notes",experiments:"notes/experiments"},null,2)+"\n",
    "README.md": `# ${slug}\n\nOpen this folder in Positron and use the native R or Python console. Start at [notes/Start here.md](notes/Start%20here.md).\n\nUse the Potr sidebar to launch an installed AI CLI or create an experiment. The optional Foam extension enables wikilinks and backlinks; the directory can also be opened as an Obsidian vault. Do not copy restricted data into an agent session without authorization.\n\n## Smoke example\n\nFrom the project root, run scripts/analysis.R in an R session or scripts/analysis.py in a Python session. Both use a deliberately synthetic sample; the expected slope is 2. These examples illustrate execution, not evidence for a causal claim.\n`,
    "AGENTS.md": "# Research workspace rules\n\nRead research.json and notes/Start here.md first. Preserve raw inputs; never silently change sample definitions or specifications. Record assumptions, code paths, data versions, package versions and limitations. Do not fabricate sources, citations or results. Ask before sending confidential data to external services or modifying raw data. Save proposed changes in scripts, notes or outputs; do not overwrite reviewed artifacts without approval. Use the linked experiment notes for handoffs.\n",
    "CLAUDE.md": "# Project instructions\n\nRead AGENTS.md before working on this research project.\n",
    ".gitignore": ".potr/\n.env\n.env.*\n!.env.example\n.Rhistory\n.RData\n.Ruserdata/\n.Rproj.user/\n.venv/\n__pycache__/\n.ipynb_checkpoints/\n.obsidian/workspace*.json\n/data/raw/*\n!/data/raw/.gitkeep\n/data/processed/*\n!/data/processed/.gitkeep\n/outputs/*\n!/outputs/.gitkeep\n",
    ".vscode/extensions.json": JSON.stringify({recommendations:["foam.foam-vscode","quarto.quarto"]},null,2)+"\n",
    "notes/Start here.md": "# Research home\n\n- [[Research question]]\n- [[Identification]]\n- [[Literature review]]\n- [[Decision log]]\n- Experiments: create a note through Potr or under notes/experiments.\n\nAll notes are plain Markdown. Use links instead of copying context across agent conversations.\n",
    "notes/Research question.md": "# Research question\n\n## Motivation\n\n## Hypotheses\n\n## Target estimand and population\n\n## Related work\n\n[[Literature review]] · [[Identification]]\n",
    "notes/Identification.md": "# Identification\n\n## Design\n\n## Assumptions\n\n## Threats and falsification tests\n\n[[Research question]] · [[Decision log]]\n",
    "notes/Literature review.md": "# Literature review\n\nRecord verified citation keys, publication identifiers and relevant findings. Separate source claims from interpretation.\n\n[[Research question]]\n",
    "notes/Decision log.md": "# Decision log\n\nRecord the date, decision, alternatives, reasoning and reviewer.\n",
    "notes/experiments/.gitkeep":"",
    "literature/papers/.gitkeep":"",
    "literature/references.bib":"% Add verified bibliographic records here.\n",
    "data/raw/.gitkeep":"",
    "data/processed/.gitkeep":"",
    "data/example.csv":"x,y\n1,3\n2,5\n3,7\n4,9\n5,11\n",
    "scripts/analysis.R": "# Run from the project root. Synthetic teaching data only.\ndf <- read.csv('data/example.csv')\nmodel <- lm(y ~ x, data = df)\nprint(summary(model))\nstopifnot(abs(unname(coef(model)['x']) - 2) < 1e-10)\nplot(df$x, df$y, xlab = 'x', ylab = 'y')\nabline(model)\n",
    "scripts/analysis.py": "# Run from the project root. Synthetic teaching data only.\nimport csv\nfrom pathlib import Path\nfrom statistics import mean\n\nwith Path('data/example.csv').open(newline='', encoding='utf-8') as f:\n    rows = list(csv.DictReader(f))\nx = [float(row['x']) for row in rows]\ny = [float(row['y']) for row in rows]\nslope = sum((a-mean(x))*(b-mean(y)) for a,b in zip(x,y)) / sum((a-mean(x))**2 for a in x)\nintercept = mean(y) - slope * mean(x)\nprint(f'Intercept: {intercept:.6f}; slope: {slope:.6f}')\nassert abs(slope - 2) < 1e-10\n",
    "scripts/export_estimates.R": "# Synthetic example only. Produces two explicitly labelled model estimates for comparison.\nd <- read.csv('data/example.csv')\nrun_id <- Sys.getenv('POTR_RUN_ID')\ndest <- if (nzchar(run_id)) file.path('outputs', run_id) else tempfile('estimates-', tmpdir='outputs')\nstopifnot(dir.create(dest, recursive=TRUE, showWarnings=FALSE))\nexport <- function(model, label, sample) {\n  co <- coef(summary(model)); ci <- confint(model)\n  tab <- data.frame(model=label, term=rownames(co), estimate=co[,1], std_error=co[,2], ci_lower=ci[,1], ci_upper=ci[,2], nobs=nobs(model), sample=sample, inference='OLS model-based', ci_level='0.95')\n  write.csv(tab, file.path(dest, paste0(label,'.csv')), row.names=FALSE)\n}\nexport(lm(y ~ x, data=d), 'baseline', 'all synthetic rows')\nexport(lm(y ~ x, data=d[d$x>1,]), 'restricted', 'synthetic x > 1')\ncat('Estimate CSVs saved under', dest, '\\n')\n",
    "manuscript/report.qmd": "---\ntitle: \"Research report\"\nformat: html\nexecute:\n  enabled: false\n---\n\n## Research question\n\n## Data and methods\n\n## Results\n\n## Limitations\n",
    "outputs/.gitkeep":"",
    "manuscript/.gitkeep":""
  };
}

async function initializeProject(parent, slug) {
  assertSlug(slug);
  const parentRoot = await fs.realpath(parent);
  if (!(await fs.stat(parentRoot)).isDirectory()) throw new Error("Select an existing parent directory.");
  const root = path.join(parentRoot, slug);
  // Exclusive creation: existing projects, files or links are never overwritten.
  await fs.mkdir(root);
  try {
    for (const [relative, content] of Object.entries(projectFiles(slug))) {
      const file = path.join(root, ...relative.split("/"));
      await fs.mkdir(path.dirname(file), {recursive:true});
      await fs.writeFile(file, content, {encoding:"utf8", flag:"wx"});
    }
  } catch (error) {
    throw new Error("Project creation was incomplete; existing partial output preserved at " + root + ": " + error.message);
  }
  return root;
}

async function ensureRealDirectory(dir) {
  const st = await fs.lstat(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("Expected a regular directory: " + dir);
}

async function createExperiment(root, slug, created = new Date().toISOString().slice(0,10)) {
  assertSlug(slug);
  root = await fs.realpath(root);
  const marker = path.join(root, "research.json");
  const st = await fs.lstat(marker);
  if (!st.isFile() || st.isSymbolicLink() || st.size > 65536) throw new Error("Not a Potr research project.");
  const manifest = JSON.parse(await fs.readFile(marker,"utf8"));
  if (manifest.kind !== "potr-research-project" || manifest.schemaVersion !== 1)
    throw new Error("Unsupported Potr project manifest.");
  const notes = path.join(root,"notes");
  const experiments = path.join(notes,"experiments");
  await ensureRealDirectory(notes);
  await ensureRealDirectory(experiments);
  const file = path.join(experiments,slug+".md");
  await fs.writeFile(file,experimentMarkdown(slug,created),{encoding:"utf8",flag:"wx"});
  return file;
}

module.exports = {slugError, projectFiles, experimentMarkdown, initializeProject, createExperiment};
