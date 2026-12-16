# GitHub integration survey — 2026-12-16

A targeted public repository review evaluated functionality, activity and license metadata for 24 repositories. No upstream source was vendored; references are used to choose public APIs and document workflows. A repository-level license field is not a legal review of every file or transitive dependency. License field missing/NOASSERTION means inspect the actual package/license before redistribution. Potr itself is private and no upstream code is redistributed.

| Repository | API/license metadata | Decision |
|---|---|---|
| [duckdb/duckdb](https://github.com/duckdb/duckdb) | MIT | Real optional local Python data profile adapter |
| [lrberge/fixest](https://github.com/lrberge/fixest) | License metadata unavailable | Fitted R object export; explicit vcov and ssc |
| [py-econometrics/pyfixest](https://github.com/py-econometrics/pyfixest) | MIT | Export supplied 95% tidy results from single fits |
| [statsmodels/statsmodels](https://github.com/statsmodels/statsmodels) | BSD-3-Clause | Real fitted linear regression adapter |
| [vincentarelbundock/modelsummary](https://github.com/vincentarelbundock/modelsummary) | NOASSERTION | Publication workflow reference; future direct tables |
| [tidymodels/broom](https://github.com/tidymodels/broom) | NOASSERTION | Tidy result reference |
| [py-econometrics/maketables](https://github.com/py-econometrics/maketables) | MIT | Publication workflow reference |
| [ropensci/targets](https://github.com/ropensci/targets) | NOASSERTION | Reproducible pipeline skill; no pipeline auto-run |
| [rstudio/renv](https://github.com/rstudio/renv) | MIT | Existing lockfile discovery and workflow guidance |
| [astral-sh/uv](https://github.com/astral-sh/uv) | Apache-2.0 metadata | Existing version probe and workflow guidance |
| [quarto-dev/quarto-cli](https://github.com/quarto-dev/quarto-cli) | NOASSERTION | Existing tracked renderer |
| [agentskills/agentskills](https://github.com/agentskills/agentskills) | Apache-2.0 | Original text-only skills using documented SKILL.md format |
| [anthropics/skills](https://github.com/anthropics/skills) | Mixed/unreported repository metadata | Research format examples; no copying |
| [K-Dense-AI/scientific-agent-skills](https://github.com/K-Dense-AI/scientific-agent-skills) | MIT metadata | Research workflow ideas; no scripts installed |
| [agentclientprotocol/agent-client-protocol](https://github.com/agentclientprotocol/agent-client-protocol) | Apache-2.0 | Future protocol layer; not an authenticated integration |
| [agentclientprotocol/codex-acp](https://github.com/agentclientprotocol/codex-acp) | NOASSERTION | Candidate adapter; no execution |
| [agentclientprotocol/claude-agent-acp](https://github.com/agentclientprotocol/claude-agent-acp) | Apache-2.0 | Candidate adapter; no execution |
| [anomalyco/opencode](https://github.com/anomalyco/opencode) | MIT | Existing terminal launcher and skill compatibility |
| [blacksmithgu/obsidian-dataview](https://github.com/blacksmithgu/obsidian-dataview) | MIT | Metadata/index inspiration; do not execute arbitrary vault JS |
| [foambubble/foam](https://github.com/foambubble/foam) | NOASSERTION | Existing optional extension reference |
| [retorquere/zotero-better-bibtex](https://github.com/retorquere/zotero-better-bibtex) | MIT | BibTeX export workflow; not a new API connector |
| [bcallaway11/did](https://github.com/bcallaway11/did) | Unreported | Modern DiD workflow guidance; no automatic estimation |
| [lsun20/EventStudyInteract](https://github.com/lsun20/EventStudyInteract) | MIT | Methodological reference ONLY. Stata remains excluded. |
| [bashtage/linearmodels](https://github.com/bashtage/linearmodels) | NCSA | Candidate panel/IV adapter |

## Integration contracts

- [DuckDB relational Python API](https://duckdb.org/docs/stable/clients/python/relational_api): local file relation, explicit CSV delimiter, bounded row query. No arbitrary SQL input or remote URLs in the adapter.
- [fixest methods](https://lrberge.github.io/fixest/reference/confint.fixest.html): coeftable and confint share explicit covariance and small-sample settings. [PyFixest](https://github.com/py-econometrics/pyfixest) publishes a tidy coefficient table. [statsmodels](https://www.statsmodels.org/stable/index.html) exposes fitted results, including conf_int, bse and covariance metadata.
- [Agent Skills specification](https://agentskills.io/specification): directory name and required name/description metadata. [Codex project skills](https://developers.openai.com/codex/skills), [Claude Code](https://code.claude.com/docs/en/skills), [OpenCode](https://opencode.ai/docs/skills/). OpenCode discovers .agents/skills and .claude/skills in addition to its own directory; avoid installing duplicate skills to overlapping discovery roots unless intentionally needed.
- Package installation, provider authentication, ACP sessions, Zotero extensions, and optional plugins remain user-controlled. No external API or provider starts automatically.

## Why these choices

The core four-pane workflow is already verified. Adding a second editor, a bundled R distribution, autonomous external agent runtime, or a full Obsidian clone would increase dependency and permission risk. This increment instead provides actual local adapters, a discoverable research workflow catalog, and opt-in instructions; package-specific models remain under the user's control.
