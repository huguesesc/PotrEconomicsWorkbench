# Potr Economics Workbench

A local-first AI-native workbench for economists and empirical researchers. **Status: v0.1 development prototype, not a released IDE.**

## What is implemented

An independent Code OSS extension intended for Positron. Potr adds a sidebar with five commands: create a fresh research project, open its research home, create a structured experiment note, launch an installed AI CLI and open an existing vault. New projects include R/Python smoke examples, linked Markdown notes, agent instructions, a bibliography and safe-by-default Git ignores. The host supplies the scientific editor, consoles, data explorer and plot viewer. Foam is an optional recommended extension for wikilinks, backlinks and graph visualization; Obsidian can use the same plain Markdown directory.

No third-party runtime dependency, cloud service, API key collection, autonomous research, bundled AI agent or Stata component. Launching an agent is a user action; the agent has its own authentication, network usage, permissions and costs. Do not use sensitive data with agents unless authorized. The prototype is not a security sandbox.

## Developer setup

1. Install [Positron Desktop](https://positron.posit.co/), R and Python using their official instructions. Install the AI CLIs you want separately.
2. Clone this repo and open the repo folder in Positron or compatible VS Code desktop.
3. Run `npm run check` with Node.js 22+ (no npm install required for these tests).
4. Use **Run and Debug → Launch Potr Extension** (F5) if supported by your host; otherwise use the manual VSIX method below. In the Extension Development Host, select the Potr activity bar icon and create a research project in a new directory.
5. In the new research folder, install the optional Foam extension from the host's available gallery (verify compatibility). Start an R or Python session and run the synthetic example from the project root; both should estimate slope 2.
6. Launch an installed agent using Potr. Each invocation opens a separate terminal in the selected workspace. No agent is launched by activation.

Private preview VSIX: the GitHub Actions workflow builds an installable artifact after the test matrix passes. Download the ZIP from the successful run's Artifacts section, extract `potr-economics-workbench.vsix`, and in Positron choose **Extensions: Install from VSIX**. Alternatively, build from the repo root with `npx --yes @vscode/vsce@4.1.0 package --no-dependencies --skip-license --out potr-economics-workbench.vsix`. This is a private preview, not a marketplace publication. Live host compatibility still requires manual testing.

## Scope and limits

- Local desktop only. No remote or untrusted workspace execution.
- A new project must not already exist. Existing vaults are opened, not migrated or rewritten. Experiment notes are exclusive-create and refuse symlinked notes directories.
- Agent terminals do not share model context automatically; the notes and project instructions provide a portable handoff.
- Native R/Python integration beyond the host's built-ins, Zotero, run provenance, an experiment ledger, ACP integrations and collaborative workflows are future milestones.
- Foam may need a host-compatible release. No claim of full Obsidian plugin compatibility.
- Git ignore is not a data-loss or confidentiality guarantee.

See [technical research](docs/research/2026-12-04.md), [architecture decision](docs/adr/0001-extension-first.md), [roadmap](docs/ROADMAP.md) and [manual validation](docs/VALIDATION.md).
