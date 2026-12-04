# Potr Economics Workbench

**Version 0.2.0 — integrated research workspace (development preview).**

Potr is an independent Positron-compatible extension for local-first economics and empirical research. Open a workspace, then select **Potr Economics → Open Research Workbench** or use `Ctrl+Alt+P` (`Cmd+Alt+P` on macOS).

## Dashboard

- Overview: indexed file counts, recent research files, connected notes, navigation to the native explorer, search, Git, scientific console, variables, plots and terminal.
- Knowledge graph: built directly from existing Markdown wikilinks, aliases, heading links and embeds; clickable nodes, note search, local neighbourhoods, zoom/pan, backlinks, outgoing and unresolved links. No Foam dependency for the built-in graph.
- Files & data: searchable inventory, file types, file sizes, native editor/data open, bounded quoted CSV/TSV preview. R and Python scripts can be run in the current Positron scientific session or explicitly in a separate project-root task.
- Figures: view saved PNG/JPEG/GIF/WebP images from the local project, open other files with the host and jump to live plots. No arbitrary SVG/HTML embedded.
- Terminals & AI: launch installed Codex, Claude Code, OpenCode or Grok CLI, open shells, see and focus real IDE terminals.
- Notes and experiments: exclusive creation, plain Markdown, Obsidian-compatible links, no overwrite or migration of existing vaults. Native Markdown editing remains in the IDE.

## Try it

1. Install Positron Desktop, R, Python and any desired AI CLIs separately.
2. Install the private VSIX from a successful GitHub Actions run (extract the ZIP, use Extensions: Install from VSIX), or clone this repo and use the extension development host.
3. Open an existing trusted local project or create a synthetic research project from the Potr sidebar.
4. Open Research Workbench. Use its tabs and native pane buttons. Run a synthetic script from the Files & data tab; for project-root execution choose Task. Save a plot as PNG and refresh Figures.
5. For full R/Python interactive work, open a script and use Potr: Run R/Python Selection in Console or the host's normal execution shortcut. Native commands use the active session and do not silently change its working directory. Separate tasks require Rscript/python on PATH. The host manages the underlying console, debugger, variables and Data Explorer.

## Development

Run `npm run check` with Node.js 22+ (no npm install needed for unit tests). Press F5 in a compatible desktop host, or package privately with `npx --yes @vscode/vsce@4.1.0 package --no-dependencies --skip-license --out potr-economics-workbench.vsix`. GitHub Actions tests Windows, macOS and Linux, builds the VSIX, and has a separate pinned Positron graphical smoke workflow.

## Important boundaries

Local trusted desktop only, no automatic agent launches or code execution, no provider credentials, no cloud services. The dashboard reads note content to parse links and local file metadata, not arbitrary dataset contents; preview reads require clicks. Inventory limits: 5,000 files, 20,000 visited entries, depth 16, 600 notes, 512 KiB per note / 24 MiB aggregate. Graph rendering shows at most 160 matching nodes; search/focus to narrow. CSV/TSV quick preview is 256 KiB / 41 rows / 60 columns; figures 8 MiB. Hidden paths and symlinks are excluded. Native Explorer remains available for full navigation. These are bounded UI previews, not analysis or corpus limits. This is not a filesystem sandbox or a guarantee of confidentiality. External terminals and R/Python can execute code with the user's permissions. PDF and other dataset formats use host open behavior; installed viewers may be needed. No Stata.

Positron command IDs are checked against the pinned host source and feature-detected. Native runtime API/session metadata, rich direct dataset integration, full Obsidian syntax, Zotero and structured ACP sessions remain future work. See [roadmap](docs/ROADMAP.md), [dashboard design](docs/DASHBOARD.md), [desktop preview](docs/DESKTOP_PREVIEW.md) and [validation](docs/VALIDATION.md).

