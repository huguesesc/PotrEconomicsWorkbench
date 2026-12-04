# Live desktop preview

The desktop workflow launches the **real Positron Linux desktop** in Xvfb at 1600 × 1000, with the actual Potr extension in an Extension Development Host. It uses a fresh temporary profile and synthetic project created by Potr itself. No credentials, real user files, or model calls are used.

Expected captures:
1. Research home and Potr sidebar.
2. Experiment note created through the Potr command and desktop input.
3. R script and integrated terminal output from actual R and Python execution.
4. Actual agent chooser, then cancelled without launching a provider.

The R and Python smoke examples are executed in the terminal, not through Positron's native session API. No Foam, Zotero or authenticated agents are tested. Desktop screenshots prove rendering; results.json and the completion sentinel establish which assertions passed. A failure screenshot and logs are retained when possible. Obtain PNGs from the Actions artifact; the workflow does not commit screenshots to Git or publish the Positron installer.

Pinned host: 2026.11.1-4, official Posit download. The CI checks the published checksum prefix (not a full independently pinned digest) and downloads over HTTPS. Refer to Posit's [extension testing documentation](https://positron.posit.co/extension-development.html). The profile's workspace trust prompt is disabled only for the disposable synthetic test workspace.
