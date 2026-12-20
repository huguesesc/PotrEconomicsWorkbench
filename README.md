# Potr Economics Workbench

**Version 0.12.0 — independent worker worktrees (development preview).**

Potr is an independent Positron-compatible extension for local-first economics and empirical research. Open a workspace, then select **Potr Economics → Open Four-pane Research Workspace** or use `Ctrl+Alt+P` (`Cmd+Alt+P` on macOS).

## Four-pane workspace (recommended)

Open a local trusted project and use **Potr: Open Four-pane Research Workspace** (Ctrl+Alt+P, Cmd+Alt+P on macOS). Potr applies Positron's native Stacked layout, closes the primary sidebar, keeps the scientific panel below the editor, and docks Research Resources alongside real runtime variables in the Session container.

| Pane | What lives there |
| --- | --- |
| Upper left | Native script, Markdown, notebook and manuscript editors |
| Lower left | Actual R/Python console and integrated terminals, including installed AI CLIs |
| Upper right | Native Variables view; live objects in the selected runtime, not a file index |
| Lower right | Potr Files, Notes, Graph, Figures, Data, Links, Sessions, Tools; alternate native live Plots view |

The Resources pane is independently scrollable and resizable using native IDE sashes. It provides folder breadcrumbs, local previews, note backlinks, compact graph controls, local project tools and a launcher for the full research lab. The full-screen dashboard remains available through Ctrl+Alt+Shift+P / Cmd+Alt+Shift+P. Use Potr: Show Live Plots in Output Pane to swap native plots into the lower right; use Potr: Show Research Resources to swap them back without closing your scripts or terminating a runtime. Positron may automatically raise a new native plot in its own Outputs container; the return-to-resources action restores the Session view. Use Potr: Restore Native Layout to return to the standard Stacked preset. No user layout settings are changed on activation; layout changes occur only on explicit commands.

See [four-pane architecture and validation](docs/FOUR_PANE.md).

## Dashboard

- Overview: indexed file counts, recent research files, connected notes, navigation to the native explorer, search, Git, scientific console, variables, plots and terminal.
- Knowledge graph: built directly from existing Markdown wikilinks, aliases, heading links and embeds; clickable nodes, note search, local neighbourhoods, zoom/pan, backlinks, outgoing and unresolved links. No Foam dependency for the built-in graph.
- Files & data: searchable inventory, file types, file sizes, native editor/data open, bounded quoted CSV/TSV preview. R and Python scripts can be run in the current Positron scientific session or explicitly in a separate project-root task.
- Figures: view saved PNG/JPEG/GIF/WebP images from the local project, open other files with the host and jump to live plots. No arbitrary SVG/HTML embedded.
- Terminals & AI: launch installed Codex, Claude Code, OpenCode or Grok CLI, open shells, see and focus real IDE terminals.
- Notes and experiments: exclusive creation, plain Markdown, Obsidian-compatible links, no overwrite or migration of existing vaults. Native Markdown editing remains in the IDE.

## Research laboratory and literature

- **Research lab:** inventory of experiment Markdown notes and explicit status metadata, tracked runs with immutable start/finish records, actual exit codes, bounded local logs, selected input SHA-256 hashes, runtime version and Git state. Explicitly select a script and optional experiment, then confirm a run. Native interactive console execution remains separate and is not claimed to be tracked.
- **Estimate comparison:** choose one to four CSVs with term, estimate and std_error columns, and optional model, sample, estimand, inference, nobs, ci_lower/ci_upper and ci_level. Potr presents supplied numbers without fabricating confidence intervals or causal conclusions. The generated synthetic example includes scripts/export_estimates.R.
- **Library:** local BibTeX browsing, import of original Zotero exports, read-only local Zotero API (enable it in Zotero Settings → Advanced), search and page navigation, explicitly saved metadata snapshots, verified citation-key copying from unique BibTeX entries, native PDF/document open.
- **Environment & publishing:** inspect lockfiles, explicitly probe installed R/Python/Quarto/LaTeX/Git/uv commands, and render selected Quarto or LaTeX manuscripts through tracked runs. No automatic dependency installation or publication.
- **Handoffs:** generate portable Markdown records that link an experiment/run to a user-provided objective, evidence boundaries, independent review and human decision. No automatic provider submission.
- **Focus view:** hide the host sidebars/panel to give the dashboard room; use native Explorer/console/terminal controls to restore those panels.

## Research operations (v0.4)

- **Tasks & review:** record objectives, acceptance criteria, a planned human/AI assignee, prerequisites, local evidence paths, experiment/run links and revisioned review decisions. The board distinguishes proposed, ready, in-progress, blocked, review, done and cancelled. It does not infer a provider's activity or send prompts.
- **Verify declared inputs:** rehash current files against a run's stored SHA-256 values and report unchanged, changed, missing and unreadable files. Matching hashes do not establish full reproducibility or scientific validity.
- **Shared run lock:** a filesystem-exclusive lock prevents simultaneous tracked runs by separate Potr v0.4 processes in the same project. An interrupted or crashed controller may leave a lock; inspect before any manual recovery. It does not cover native IDE consoles, legacy Potr or other programs.
- **Portable command line:** from the cloned repository run `node src/cli.js --help` or `npm run cli -- --help`. The CLI uses the same local files and ledgers as the extension, without requiring Positron.

See [Research operations](docs/RESEARCH_OPERATIONS.md) for examples and the trust/recovery model.

## Try it

1. Install Positron Desktop, R, Python and any desired AI CLIs separately.
2. Install the private VSIX from a successful GitHub Actions run (extract the ZIP, use Extensions: Install from VSIX), or clone this repo and use the extension development host.
3. Open an existing trusted local project or create a synthetic research project from the Potr sidebar.
4. Open Research Workbench. Use its tabs and native pane buttons. Run a synthetic script from the Files & data tab; for project-root execution choose Task. Save a plot as PNG and refresh Figures.
5. For full R/Python interactive work, open a script and use Potr: Run R/Python Selection in Console or the host's normal execution shortcut. Native commands use the active session and do not silently change its working directory. Separate tasks require Rscript/python on PATH. The host manages the underlying console, debugger, variables and Data Explorer.

## Development

Run `npm run check` with Node.js 22+ (no npm install needed for unit tests). Press F5 in a compatible desktop host, or package privately with `npx --yes @vscode/vsce@4.1.0 package --no-dependencies --skip-license --baseContentUrl https://github.com/huguesesc/PotrEconomicsWorkbench/blob/FULL_COMMIT_SHA --out potr-economics-workbench.vsix`. Replace `FULL_COMMIT_SHA` with the published commit you are packaging (`git rev-parse HEAD`); this keeps the packaged guide links on that version rather than `main`. GitHub Actions tests Windows, macOS and Linux, builds the VSIX, and has a separate pinned Positron graphical smoke workflow.

## Important boundaries

Local trusted desktop only, no automatic agent launches or code execution, no provider credentials, no cloud services. The dashboard reads note content to parse links and local file metadata, not arbitrary dataset contents; preview reads require clicks. Inventory limits: 5,000 files, 20,000 visited entries, depth 16, 600 notes, 512 KiB per note / 24 MiB aggregate. Graph rendering shows at most 160 matching nodes; search/focus to narrow. CSV/TSV quick preview is 256 KiB / 41 rows / 60 columns; figures 8 MiB. Hidden paths and symlinks are excluded. Native Explorer remains available for full navigation. These are bounded UI previews, not analysis or corpus limits. This is not a filesystem sandbox or a guarantee of confidentiality. External terminals and R/Python can execute code with the user's permissions. PDF and other dataset formats use host open behavior; installed viewers may be needed. No Stata.

Positron command IDs are checked against the pinned host source and feature-detected. Native runtime API/session metadata, direct Zotero attachment/annotation synchronization, richer dataset integration, full Obsidian syntax, automatic package environment restoration and structured ACP sessions remain future work. Tracked runs are local child processes, not a hermetic sandbox; cancellation signals the direct child only. Logs are bounded to 2 MiB per stream with truncation recorded; there is no execution time limit. Existing projects are not automatically modified to ignore .potr/. See [roadmap](docs/ROADMAP.md), [dashboard design](docs/DASHBOARD.md), [desktop preview](docs/DESKTOP_PREVIEW.md) and [validation](docs/VALIDATION.md).


## Linked research and execution sessions (v0.6)

The docked Links tab follows the active indexed editor, or lets you select an asset. It shows incoming and outgoing explicit saved Markdown references to scripts, datasets, figures, notes and other indexed files. Supported forms: basic inline relative Markdown links and explicit-extension non-note wikilinks. No inferred code dependencies. Copy a relative Markdown link for a chosen destination note; Potr never silently edits a note. Sessions lists actual host terminals whose launch directory matches the project, plus a clearly labelled unknown-directory group. Focus an existing terminal without sending input, or deliberately launch a new shell/provider. Host-managed persistence is not provider-session reconstruction. No prompts or credentials are captured.

## Scientific toolkit (v0.7)

- **Data → Profile:** optional DuckDB in Python on PATH; profiles local CSV, TSV, Parquet (2 GiB maximum; first 10,000 rows, 40 columns; approximate capped distinct counts; numeric means and sample SD). No raw row values copied in the profile. No remote paths, arbitrary SQL, extension installs or automatic packages. Use normal Preview if DuckDB is not available. Install in your chosen Python environment, not automatically: `python -m pip install duckdb` (use python3 on POSIX).
- **Figures → Compare models:** select up to four standardized estimate CSVs; plot actual point estimates and supplied CI bounds by term. Missing bounds remain missing. Inspect sample, estimand, inference and level before comparing.
- **Tools → Scientific toolkit:** 24 reviewed upstream references, nine original Agent Skills, previews and explicit project-local install to one selected skills directory. Copy two original exporter helpers into scripts/potr-tools. No existing files overwritten and no upstream code vendored.
- **CLI:** `node src/cli.js toolkit`, `node src/cli.js profile --file data/example.csv`, `node src/cli.js install-kit --yes`, `node src/cli.js install-skills --target agents --name potr-data-audit --yes`.

See the [integration survey](docs/research/2026-12-16-integration-survey.md) and [scientific toolkit guide](docs/SCIENTIFIC_TOOLKIT.md) for precise scopes, examples and testing.

## Output provenance and docked run inspector (v0.8)

Use Tools → Tracked runs to launch a tracked script, inspect records, open logs and verify inputs/outputs without opening the full dashboard. Declare up to 20 portable file paths under `outputs/` (may not yet exist). Potr observes the files before and after the direct process; produced, changed, unchanged, missing, removed and unreadable are distinct. A zero exit code is not an output-completeness or scientific-validity guarantee. `node src/cli.js run --script scripts/analysis.py --output outputs/result.csv --yes` declares an expected output; `node src/cli.js verify-outputs --id RUN_ID` verifies current bytes, returning 2 for mismatches/unavailable output records. Output observations do not preserve old content. See docs/OUTPUT_PROVENANCE.md.

Use `outputs/{run_id}/baseline.csv` to declare run-specific outputs matching the `POTR_RUN_ID` environment variable in your script. The placeholder is expanded into a complete path component before execution and the resolved path is recorded.

## Managed agent sessions (v0.9)

Sessions → Managed sessions uses installed OpenCode ACP v1. Explicitly create a session, inspect saved identity and turn history, submit a reviewed text prompt or task brief, and cancel a current operation. No automatic provider calls. CLI: `node src/cli.js agent-new --provider opencode --yes`, `agent-list`, `agent-turn --id AGENT --message TEXT --yes`, `agent-history --id AGENT` and `agent-read --id AGENT --turn TURN`. For a task, review `task-brief --id TASK`, then use `agent-turn --id AGENT --task TASK --revision N --yes`. Existing provider CLI terminals remain available. Native OpenCode binary required (Windows: opencode.exe, not a .cmd shim). Provider configuration and costs apply. See docs/AGENT_INTEROP.md for scope and trust model.

## v0.10 experimental multi-provider ACP

Managed sessions support fixed installed ACP executables: opencode acp, codex-acp and claude-agent-acp. Each provider keeps its own session identity; task assignment must match. No automatic installation or authentication. Native executable on absolute PATH outside project required (Windows .exe; npm shell shims unsupported). Codex and Claude adapters require real installed-provider compatibility testing; synthetic ACP tests only. Existing permission and consent boundaries remain.

## v0.11 Research missions

Create an ordered plan of existing tasks and saved provider sessions. Each step is prepared, explicitly dispatched with the reviewed prompt fingerprint, and independently reviewed before the next step can be sent. Only an operator-written handoff is transmitted to the next provider; no raw response is forwarded automatically. See docs/MISSIONS.md. CLI: mission-new, mission-list, mission-inspect, mission-prepare, mission-dispatch, mission-review. Existing task statuses are never advanced automatically.

## v0.12 Research worker worktrees

Use Sessions → Worker worktrees to create a separate local Git branch and checkout from committed HEAD, link an existing research task, inspect changes and open the worker in a new IDE window. No uncommitted or ignored inputs are copied automatically; no merges, pushes or deletion. Workers have separate working directories, but share Git metadata and are not security sandboxes. CLI: worker-new, worker-list, worker-inspect, worker-diff, worker-brief. See docs/WORKERS.md.

**Optional intercept comparison.** CSV column `potr_term_role` accepts blank (compare by exact raw term as before) or `intercept` (align only with other explicitly declared intercepts). At most one intercept per model per file. The original term and every estimate/inference field remain intact. Do not mix explicit and implicit labels expecting them to merge. In R `potr_export_lm(..., intercept_term="(Intercept)")` checks the fitted formula term assignment; Python `export_statsmodels(..., intercept_term="const")` checks the named fitted column is all ones in a full-rank design. Omitting the argument produces the original schema. The fixed-effects adapters do not infer or label absorbed constants. Only declare an actual comparable intercept, not a variable named const; even aligned intercepts can represent different reference categories, units or estimands.
