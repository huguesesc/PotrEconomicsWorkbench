# Potr dashboard architecture (v0.2)

## Host integration

Potr uses the existing scientific IDE, not a duplicated terminal or fake code editor. The dashboard is a local CSP-restricted webview with external bundled CSS/JS and a fixed action protocol. Native commands connect to Explorer, search, Git, terminal, console, variables and live plots. Version-sensitive scientific command IDs were checked against [Positron 2026.11.1-4 source](https://github.com/posit-dev/positron/tree/2026.11.1-4/src/vs/workbench/contrib); they are feature-detected at runtime. Native full-file execution selects the opened script, confirms the explicit action and delegates to the host console command. Run Selection delegates the active editor selection/statement. Separate tasks use ProcessExecution with an argument vector and explicit project cwd; no shell interpolation. Native session cwd is not silently modified.

## Index and note graph

Plain Markdown is the source of truth. No proprietary vault database, no network, no automatic copying. Resolve explicit wikilink paths and same-folder names, then unique basename. Ambiguous names and missing targets remain visible instead of guessing. Basic aliases, heading suffixes, embeds, fenced and inline code, HTML comments supported; Markdown-style links, complex frontmatter aliases and all Obsidian plugins are not implemented. Graph is bounded to 600 notes and 160 displayed nodes, with explicit notices and searchable narrowing. On save/rename/create/delete of IDE files, refresh the visible dashboard; external file changes require Refresh.

## Data and figures

Preview is a local prefix reader, not full dataset ingestion. CSV and TSV support quoted delimiters, escaped quotes, line breaks and bounded rows/columns. The native IDE opens the actual file; Positron handles its Data Explorer where supported. Raster figure previews are explicit, bounded and signature-checked; PDF/SVG use native open. Native live plots and saved figures are deliberately distinct. No embedded untrusted HTML or scripts.

## Sessions and security

Open terminals are actual host sessions, not fake agent status. Potr records transient IDs and terminal names, never captures prompt text, secrets or provider credentials. Provider launch is a deliberate user action and independent of billing/authentication. Webview messages accept fixed action names and indexed relative paths only; all file reads re-check project containment and refuse links. It is not a sandbox against malicious local processes or races. Do not open untrusted workspaces or send restricted data to providers.

## Acceptance

Unit tests cover wiki resolution/ambiguity, index bounds, hidden files, symlinks, CSV quoting and preview limits, raster signatures, note non-overwrite and command manifest. Live GUI smoke checks are a separate layer; inspect captured PNGs for rendered dashboard correctness. Native runtime invocation, real authenticated agents, external vaults and native data import need live testing. No claims of complete Obsidian or Positron feature parity.

## Live dashboard interaction test

In ExtensionMode.Test only, an excluded test driver clicks real rendered DOM controls and inspects actual DOM results. CI exercises overview metrics, note graph and backlinks, local CSV preview, real R-generated PNG loading and actual terminal navigation, then invokes native R execution through Potr. The driver is not packaged into the VSIX. Native Python runtime execution is not yet a distinct test.
