# Development roadmap

## M0 — Foundation (this PR)
- [x] Independent extension manifest and Potr sidebar.
- [x] New project templates, linked notes, exclusive experiment creation.
- [x] Interactive AI terminal launcher for four installed providers.
- [x] Synthetic R/Python examples and unit tests.
- [x] Verify automated tests against initial committed tree (9/9 cases on Ubuntu, Windows and macOS; [run 47328494207](https://github.com/huguesesc/PotrEconomicsWorkbench/actions/runs/47328494207)).
- [x] Add a private VSIX build and archive-content check to CI.
- [x] Initial VSIX build passed.
- [ ] Test live Positron on Windows and macOS; verify VSIX packaging.
- [ ] Test actual R and Python examples, Foams links/backlinks/graph and installed agent launches.

## M1a — Integrated dashboard (v0.2)
- [x] Native host navigation and project terminal sessions.
- [x] Searchable file inventory, CSV/TSV preview and script tasks.
- [x] Clickable wikilink graph with backlinks and local focus.
- [x] Saved raster figure viewer and live plot navigation.
- [x] Local Markdown note creation and native execution commands.
- [ ] Verify new CI, graphical dashboard and live native command behavior.

## M1b — Deeper scientific integration
- Runtime adapter with feature detection; no execution without explicit action.
- Native run selection, console session status, plot/result references and data import.
- Dependency environment inspection, renv and uv workflows; never auto-install.

## M2/M3a — Research lab and literature (v0.3)
- [x] Tracked R/Python/Quarto/LaTeX processes with input hashes, local logs, Git state and terminal outcome records.
- [x] Experiment note inventory, estimate table comparison and structured human-review handoffs.
- [x] Read-only loopback Zotero metadata browsing, BibTeX import/preview and citation-key copying.
- [x] Explicit runtime version and dependency-file inspection; manuscript rendering commands.
- [x] v0.3 Linux graphical smoke passed, including library, lab and native R ([run 47374865626](https://github.com/huguesesc/PotrEconomicsWorkbench/actions/runs/47374865626)).
- [ ] Real Zotero desktop connection and actual Quarto/LaTeX render jobs.

## M2b — Knowledge and literature
- Extend built-in wikilink graph to full vault semantics, aliases, Markdown links, tags and larger indexes; optional Foam interoperability.
- Extend Zotero integration to collections, attachments, PDF annotation and canonical citation exports.
- Research home, local search and knowledge-aware handoffs.

## M3b — Deeper research experiments
- Versioned experiment records, reproducible run manifests, code/data hashes, model outputs and comparison.
- Econometric diagnostic and robustness templates; no invented numerical results.
- Quarto/LaTeX publishing and replication checks.

## M4a — Research operations and portable CLI (v0.4)
- [x] Persistent task/review ledger, prerequisites, assignees and user-controlled state transitions.
- [x] Declared run input verification and cross-process project lock.
- [x] Shared headless CLI and IDE controls; no provider credentials or automatic model calls.
- [ ] Validate new cross-platform and desktop tests.

## M4b — Agent interoperability
- Prototype supported ACP and native provider adapters, sessions, cancellation and permission prompts.
- Structured handoffs, human-reviewed parallel research and separate Git worktrees.
- Explicit authorization, rate and budget controls; no provider credentials in project files.

## M5 — Distribution
- Platform installers/VSIX release, compatibility matrix, docs and dependency/licensing review.
- Decide whether extension-first architecture remains sufficient using evidence.

## M5a — RStudio-style four-pane workspace (v0.5)
- [x] Apply native Positron Stacked layout with research resources docked alongside Variables.
- [x] Compact Files, Notes, Graph, Figures, Data and Tools view; alternate native Plots view.
- [x] Project-scoped state, breadcrumbs, filtering, local note links, preview readers and refresh watchers.
- [x] Preserve complete dashboard, task ledger and portable CLI as optional tools.
- [ ] Validate actual pane placement, graphical swap/return, live runtime and cross-platform packages.
- [ ] Explore standalone host only after native workflow usability is established.

## M6 — Scientific toolkit (v0.7)
- [x] Review 24 upstream repositories and document licensing and API decisions.
- [x] Optional DuckDB data profiles, R/Python fitted result exporters, coefficient comparison, original research skills and CLI.
- [ ] Verify real upstream integration and new GUI run; review dependencies before a production release.
- [ ] Native ACP session protocols, advanced diagnostic plots, full-data pipelines and Zotero attachment/annotation integration remain future work.

## M7 — Output provenance and docked execution (v0.8)
- [x] Observe declared output hashes before and after a tracked process, with explicit missing/unchanged/removed states.
- [x] Verify current outputs via CLI, docked Tools run inspector and dashboard; preserve historical records.
- [x] Shared run preparation dialog with saved-input check and explicit output declarations.
- [ ] Verify CI, live desktop and actual authenticated agents; no automatic agent scheduling.

## M8 — Managed agent interoperability (v0.9)
- [x] OpenCode ACP v1 stdio transport, session creation, loading, text prompts, cancellation and bounded response capture.
- [x] Project-local session identity and turn history, explicit task revision linkage, GUI and CLI.
- [ ] Authenticated provider smoke on user machine; Codex/Claude/Grok programmatic adapters and parallel isolated workers.

## M9 — Multi-provider mission coordination (v0.10–0.11)
- [x] Experimental fixed Codex and Claude ACP adapters; provider-specific session routing.
- [x] Sequential persistent research missions, exact prompt review, explicit dispatch and operator handoffs.
- [ ] Verify v0.11 CI and GUI, real authenticated providers, isolated parallel worktrees and stable release.

## M10 — Independent worker checkouts (v0.12)
- [x] Local Git worktree creation, independent branches, task association, verified membership, change review and docked supervisor.
- [ ] Automatic isolated agent dispatch, artifact transfer and resource-limited scheduling; authenticated providers and stable release.
