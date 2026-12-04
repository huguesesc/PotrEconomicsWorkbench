# Potr development contract

- Target R and Python empirical research; Stata and FERDI-specific workflows are excluded.
- Reuse stable host APIs; isolate experimental Positron-specific APIs behind adapters. Keep Markdown portable and research data local.
- Do not install or launch external agents automatically. Never collect provider secrets. User approval, trust and vendor permissions remain independent.
- Preserve existing files; test non-overwrite and path validation. Do not mistake a terminal working directory for a sandbox.
- Prefer small branches and PRs; run npm run check and record exact test limitations. Use synthetic fixtures only. Do not commit credentials or personal research data.
- Update ADRs for irreversible architecture choices; no upstream code copying or redistribution without license review.
