# Scientific toolkit v0.7

## Setup and boundaries

Potr is still the native four-pane Positron extension; the existing R/Python consoles, variable explorer and terminal sessions are unchanged. The new Data, Figures and Tools controls use optional adapters. Nothing installs packages, launches providers, downloads community skills or changes environments automatically. See [survey](research/2026-12-16-integration-survey.md) for all 24 reviewed repositories and decisions.

### Data profiling

Use Data → Profile on a CSV, TSV or Parquet file, or `node src/cli.js profile --file data/example.csv`. The interpreter is python3 on POSIX or python on Windows, resolved on PATH. Install DuckDB yourself in the selected environment (the tested CI package is duckdb 2.0.1). The old bounded CSV preview still works without it. The adapter runs an original fixed Python helper with -I -B, a validated local path, 30-second timeout, 2 GiB file cap, 256 MB DuckDB memory setting, no temporary spill and no automatic extension installation/loading. It reads a prefix in the engine's scan order, at most 10,000 rows and 40 displayed columns. DuckDB may read additional data to infer CSV types. The memory setting is not a hard OS process memory cap. It is not a sandbox against malformed native input or malicious processes. Use trusted datasets and current packages.

Nulls use DuckDB parsing semantics; numeric counts exclude nonfinite values, SD is sample SD, and means/min/max are floating-point summaries. Distinct estimates count distinct hashed representations up to 2,048 and indicate a lower bound beyond that. No raw text categories are returned. This is exploratory data quality profiling, not random sampling, full-population descriptive statistics, or automatic data cleaning.

### Regression exporters

Open Tools → Scientific toolkit → Copy R/Python exporters, or use `node src/cli.js install-kit --yes`. This copies original helper files into scripts/potr-tools without overwriting existing files or executing them.

R:
~~~r
source("scripts/potr-tools/potr_estimates.R")
d <- read.csv("data/example.csv")
fit <- lm(y ~ x, data=d)
potr_export_lm(fit, "outputs/baseline-001", model="Baseline",
  sample="Synthetic example", estimand="Conditional association", specification="y ~ x")
# With fixest installed, supply actual covariance and inference:
# fit <- fixest::feols(y ~ x | id, data=panel, vcov=~id)
# potr_export_fixest(fit, "outputs/fe-001", "FE", "Panel sample",
#   "Within-unit association", "y ~ x | id", vcov=~id, inference="Cluster id")
~~~

Python (run from project root):
~~~python
import sys
sys.path.insert(0, "scripts/potr-tools")
from potr_estimates import export_statsmodels, export_pyfixest
# result = sm.OLS(y, X).fit(cov_type="HC3")
# export_statsmodels(result, "outputs/baseline-001.csv", model="OLS HC3",
#   sample="Declared sample", estimand="Conditional association", specification="y ~ x")
# fit = pf.feols("y ~ x | id", data=panel, vcov={"CRV1":"id"})
# export_pyfixest(fit, "outputs/fe-001.csv", model="FE", sample="Declared sample",
#   estimand="Within association", specification="y ~ x | id", inference="CRV1 cluster id")
~~~

Exporters do not choose specifications or fit models. R lm is single-equation, non-aliased and model-based. fixest uses the explicitly supplied covariance and same small-sample settings for coefficients and intervals. statsmodels consumes a fitted linear regression result (including robust covariance). PyFixest consumes a single Feols result's default 95% tidy table; caller-supplied N, if any, must describe the actual estimation sample. It refuses unrecognized uncertainty output rather than synthesizing intervals. The Python exporter exclusive-creates a new CSV; the R exporter creates a new output directory. No claim of scientific validity follows from a successful export.

Use Figures → Compare models and select one to four CSV files. Choose a term; the compact forest-style plot displays points and supplied intervals, with the original metadata in the rows. No interval is drawn if not supplied. Up to 16 matching rows are displayed. Comparable coefficients require compatible estimands, outcome scales, samples and inference.

### Agent skills and references

Tools → Scientific toolkit lists the reviewed projects and nine original text-only skills. Read before installation. Select one discovery root: .agents/skills (Codex/OpenCode), .claude/skills (Claude Code/OpenCode), or .opencode/skills (OpenCode). The CLI equivalent is `node src/cli.js install-skills --target agents --name potr-data-audit --yes`. Existing directories are preserved; never install duplicate IDs across overlapping roots unless intentional. An agent's skill discovery and permissions depend on its installed version and settings. Grok remains a native terminal launcher; no verified Grok skill discovery or ACP authentication in this version. The catalog is not a plugin marketplace and does not execute external code.

## Validation

CI separates cross-platform Node regression tests from real upstream Python/R integration tests and live Linux Positron graphical smoke. Python direct package versions pinned for testing: duckdb 2.0.1, statsmodels 0.15.0, pyfixest 0.70.1; transitive dependencies resolved by pip, not a fully locked environment. The R job prints the actual fixest version installed from the configured repository. GUI smoke uses actual DuckDB profiling, real R model output and the skill catalog with synthetic data. Consult completed run results; do not infer package compatibility or successful authentication from a green unit test.

Initial upstream tests detected the DuckDB 2.0 stateless-relation API change and fixest 0.14.2 data-frame confidence interval output. The adapters now use a streaming DB-API cursor with a bound path and normalize actual fixest coefficient/interval tables to matrices before validating alignment. These changes do not replace supplied uncertainty. The profile also rejects a detected input-file change during inspection.

### Optional in-memory OLS sample and cluster preview (Python)
Run `node src/cli.js install-kit --root PROJECT --yes --sample-preview`
to add `scripts/potr-tools/potr_sample_preview.py` without replacing any
existing helper. The default installation and estimate CSV are unchanged.

```python
# Run with scripts/potr-tools on your Python import path.
import statsmodels.formula.api as smf
from potr_sample_preview import SamplePreview
scope = SamplePreview(data)  # opt in before fitting, synthetic example columns below
f = scope.frame().dropna(subset=["y", "x", "z", "firm"])
a = scope.fit(smf.ols("y ~ x", f), cov_type="cluster", cov_kwds={"groups": f["firm"]})
b = scope.fit(smf.ols("y ~ x + z", f), cov_type="cluster", cov_kwds={"groups": f["firm"]})
print(scope.compare(a, b))  # two statuses, no row or cluster labels
```

This checks *membership* of fitted pandas rows in the same explicitly prepared
snapshot, not original real-world identities or row values. It compares cluster
partitions only on a common known sample, using an in-memory witness copied from the fitted model immediately on return.
The wrapper forwards your chosen fit arguments unchanged and returns the native
result; reassigning the original group array later cannot change the comparison.
Changing cluster names, dimension order, or row order alone does not change a
partition. It does not check estimands, weights, inference corrections, reference
distributions, data integrity, or causal identification. Old, unindexed, foreign-
session or unsupported fits are not verified; ordinary nonclustered OLS gives
no cluster comparison. No result file is written, and raw labels, tokens and
per-row digests never appear in the report.

Preparing the analysis copy replaces its index; do not use this helper when
the index itself defines time, fixed effects, lags, joins, weights or model
variables. Original data are not changed. Keep generated indices attached to
their source rows, align all model inputs to the prepared frame and never
overwrite or splice fitted metadata. Use scalar columns (as for ordinary OLS);
pandas deep copy does not recursively copy mutable object-valued cells. This
preview is not a guard against deliberately fabricated metadata or mutating
model objects after fitting. Only same-session, pandas-backed statsmodels
OLS and native one-/two-way cluster arrays are supported; R/PyFixest and
persistent/cross-engine membership comparison are not implemented.
