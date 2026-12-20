# Research Lab v0.3

## Architecture

src/research.js, src/runner.js and src/library.js are Node modules independent of the Positron API. src/lab-host.js owns consent dialogs, file picking and the IDE adapter. The dashboard has Research lab, Library and Environment tabs. Existing scientific/native panels and earlier graph/inventory functions are retained. The modular boundary is intentional: a standalone desktop front end may later reuse these services.

## Tracked runs

A user selects a script/manuscript, an optional experiment and up to 20 explicit additional input files. Potr hashes those files before execution, records interpreter/version and Git commit/dirty state where available, and invokes a fixed executable with an argument vector in the project root (not shell interpolation). The run ID is passed as POTR_RUN_ID for scripts that choose run-specific output folders. .potr/runs/<id>/start.json and finish.json are exclusive-created; stdout.log and stderr.log each retain at most 2 MiB, with truncation in finish.json. A zero exit code is a process success, not scientific validation. A record without finish.json is incomplete after restart. Cancellation/deactivation signals the direct process; child processes can survive and writes are not rolled back. Existing workspaces are not automatically modified. New templates ignore .potr/; for an existing Git repository verify your ignore rules before running confidential work. No execution time cap is imposed.

This records declared inputs, not all files read by code. Inputs can change after hashing; use immutable data, lockfiles, isolated environments and versioned artifacts for stronger replication. Git dirty state is not a complete source snapshot. Interactive native IDE console actions are not tracked by the process runner. Windows executables on PATH are required; shell-only wrappers may need manual use.

## Estimates and experiments

The canonical experiment remains its Markdown file. The lab reads a restricted frontmatter schema without pretending to parse arbitrary YAML; it does not edit statuses or validate research conclusions. Compare actual numeric CSV values supplied by the researcher. Required fields: term, estimate, std_error. Optional: model, sample, specification, estimand, inference, nobs, ci_lower, ci_upper, ci_level. Empty/invalid numbers, duplicate model/term, reversed CI and inconsistent row widths are refused. No CI is invented. Matching terms do not establish comparable estimands. Handoffs are local Markdown references and a user-written goal; no automatic agent prompt delivery.

## Zotero and publishing

The [Zotero local API](https://www.zotero.org/support/dev/web_api/v3/local_api) runs at localhost:23119 after the user enables it. Potr makes an explicit GET to the fixed 127.0.0.1 endpoint, no redirects/authentication/writes, 100 items per page, bounded response, no annotations or PDFs downloaded. Metadata snapshots are not canonical BibTeX. The original Zotero .bib export may be imported unchanged into a new local file; preview parses basic BibTeX fields, not macros or full LaTeX syntax. Actual Zotero host integration needs testing on a machine with Zotero installed. PDF/document viewing uses the host.
Quarto uses the documented [render CLI](https://quarto.org/docs/cli/render.html); LaTeX uses latexmk. Render operations can execute code and change files and require explicit consent. No external publishing destination is used. Runtime and dependency probes are read-only and user-initiated; no installation/restore.

## Validation

Automated tests use synthetic projects and actual Python subprocesses on the CI matrix. They also cover invalid paths/records, data hashes, process failure and cancellation, bounded log output, experiment parsing, estimate CSV validation, BibTeX import/preview and Zotero response normalization and mock transport checks (fixed loopback endpoint, pagination, rejection of redirects and HTTP 403). The GUI workflow will separately open the new dashboard tabs. It does not authenticate AI agents or contact a real Zotero instance. Quarto/LaTeX execution requires locally installed executables and is not part of this test matrix.

**Optional intercept comparison.** CSV column `potr_term_role` accepts blank (compare by exact raw term as before) or `intercept` (align only with other explicitly declared intercepts). At most one intercept per model per file. The original term and every estimate/inference field remain intact. Do not mix explicit and implicit labels expecting them to merge. In R `potr_export_lm(..., intercept_term="(Intercept)")` checks the fitted formula term assignment; Python `export_statsmodels(..., intercept_term="const")` checks the named fitted column is all ones in a full-rank design. Omitting the argument produces the original schema. The fixed-effects adapters do not infer or label absorbed constants. Only declare an actual comparable intercept, not a variable named const; even aligned intercepts can represent different reference categories, units or estimands.
