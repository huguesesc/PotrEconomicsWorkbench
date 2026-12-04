# ADR 0001 — Extension first, no IDE fork

Status: provisional, accepted for the v0 prototype only. Date: 2026-12-04.

Use an independent Node.js/Code OSS extension hosted in Positron. It can later add native scientific runtime functionality through a separate adapter. The ordinary VS Code API is sufficient for the first commands. Prefer direct host functions to maintaining custom R/Python kernels, plots, data grids and package tools. Use plain Markdown and optional Foam rather than a proprietary note database.

Alternatives:
- Fork Positron: strong scientific integration but ongoing upstream merge and distribution/license obligations.
- Electron application / Orca derivative: better control over agent-centric UI but duplicating a mature scientific IDE is a high-cost starting point.
- Standalone TUI: useful headless companion, not adequate for plots, rich tables, notebook and PDF interactions as the only interface.

Decision reversal criteria: inability to provide scientific/agent layout with supported APIs; persistent compatibility problems; inability to meet workflow needs without unsafe/private APIs. At that point evaluate a standalone app or fork with an explicit licensing analysis.

Provider terminal integration is intentionally shallow for v0; native session protocols and ACP require separate compatibility and billing investigations.
