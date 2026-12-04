# Acceptance and validation

## Automated tests

From repository root: `npm run check` (Node.js 22+). Tests use temporary directories and no network or credentials. They check portable names, project template, non-overwrite, existing directory preservation, unique experiments, project markers, symlink rejection, fixed provider commands and manifest contributions. GitHub CI is intended to run this on Ubuntu, Windows and macOS. These tests are not an editor-host integration test.

## Recorded foundation results

Initial commit `24fc86a1f065d93093bfcea261336c43a9829e90`: [GitHub Actions run 47328494207](https://github.com/huguesesc/PotrEconomicsWorkbench/actions/runs/47328494207) completed successfully on Ubuntu, Windows and macOS. Ubuntu logs explicitly report 9 passed, 0 failed, 0 skipped. The package job added subsequently uses pinned VSCE 4.1.0 and checks archive contents before uploading a short-lived private artifact. Packaging is not equivalent to host integration testing.

## Live smoke test (not yet executed)

Run independently on Windows and macOS with current stable Positron.
1. Open source folder, launch extension development host or install local VSIX. Confirm no auto-execution on activation.
2. Create new project in a disposable parent directory. Verify existing folder refusal. Open research home.
3. Create experiment note; retry same name and confirm existing note not modified. Cancel a command without changes.
4. Open native R console, run scripts/analysis.R from project root, confirm slope 2, inspect df and plot.
5. Open native Python console, run scripts/analysis.py, confirm slope 2 and intercept 1.
6. Install a compatible Foam release manually, test wiki navigation, backlinks, graph and opening notes in Obsidian.
7. Launch each separately installed AI CLI; check actual working directory, auth prompts, no automatic approval changes. No credentials in project.
8. Test untrusted workspace, multi-root folder choice, paths containing spaces, and missing CLI behavior.
9. Record host, OS, R/Python/CLI versions, outcome and relevant errors. Do not mark untested items passed.
