# Development roadmap

## M0 — Foundation (this PR)
- [x] Independent extension manifest and Potr sidebar.
- [x] New project templates, linked notes, exclusive experiment creation.
- [x] Interactive AI terminal launcher for four installed providers.
- [x] Synthetic R/Python examples and unit tests.
- [x] Verify automated tests against initial committed tree (9/9 cases on Ubuntu, Windows and macOS; [run 47328494207](https://github.com/huguesesc/PotrEconomicsWorkbench/actions/runs/47328494207)).
- [x] Add a private VSIX build and archive-content check to CI.
- [ ] Verify VSIX build results.
- [ ] Test live Positron on Windows and macOS; verify VSIX packaging.
- [ ] Test actual R and Python examples, Foams links/backlinks/graph and installed agent launches.

## M1 — Scientific integration
- Runtime adapter with feature detection; no execution without explicit action.
- Native run selection, console session status, plot/result references and data import.
- Dependency environment inspection, renv and uv workflows; never auto-install.

## M2 — Knowledge and literature
- Native Markdown linking where needed; optional Foam graph; portable vault conventions.
- Zotero integration using supported APIs, BibTeX, PDF links and citation provenance.
- Research home, local search and knowledge-aware handoffs.

## M3 — Research experiments
- Versioned experiment records, reproducible run manifests, code/data hashes, model outputs and comparison.
- Econometric diagnostic and robustness templates; no invented numerical results.
- Quarto/LaTeX publishing and replication checks.

## M4 — Agent interoperability
- Prototype supported ACP and native provider adapters, sessions, cancellation and permission prompts.
- Structured handoffs, human-reviewed parallel research and separate Git worktrees.
- Explicit authorization, rate and budget controls; no provider credentials in project files.

## M5 — Distribution
- Platform installers/VSIX release, compatibility matrix, docs and dependency/licensing review.
- Decide whether extension-first architecture remains sufficient using evidence.
