# Research operations v0.4

## Shared core and CLI

Potr's task, audit, run-lock and CLI modules are ordinary Node.js modules independent of the Positron API. Use Node.js 22+ and the repository checkout (or the extracted extension directory).

Examples (replace the IDs with actual CLI results):
~~~sh
node src/cli.js init --parent /existing/folder --name demo
node src/cli.js status --root /existing/folder/demo
node src/cli.js experiment-create --root /existing/folder/demo --name baseline
node src/cli.js run --root /existing/folder/demo --script scripts/analysis.py --input data/example.csv --yes
node src/cli.js runs --root /existing/folder/demo
node src/cli.js verify-run --root /existing/folder/demo --id RUN_ID
node src/cli.js task-create --root /existing/folder/demo --title "Review baseline" --goal "Check the estimand and sample" --criteria "Return evidence and limitations" --assignee claude --reference scripts/analysis.py
node src/cli.js tasks --root /existing/folder/demo
node src/cli.js task-transition --root /existing/folder/demo --id TASK_ID --revision 0 --to ready --reason "Inputs reviewed"
node src/cli.js task-brief --root /existing/folder/demo --id TASK_ID
~~~

Use `node src/cli.js --help` for the supported commands. Most commands return JSON; task-brief returns Markdown. verify-run returns exit code 2 on hash mismatch or unavailable file, 1 for an invalid invocation or invalid record. Tracked execution requires --yes and returns nonzero on process, record or lock-release failure. No shell is used to interpolate input. The CLI trusts the caller's choice of project, does not have the desktop trust dialog, and must only be used on trusted workspaces.

## Task ledger

Tasks are stored in .potr/tasks/<task-id>/task.json with exclusive-created numbered event records. Ordinary creation requires existing prerequisite IDs, making normal creation acyclic. Every mutation requires the expected revision, a rationale and an allowed transition. An exclusive event filename arbitrates competing updates. A torn or malformed event is reported as unreadable rather than overwritten or skipped. This is append-only by application convention, not a tamper-proof database; the owner can still edit/delete these files manually. Do not repair by blindly deleting history.

Workflow:
- proposed → ready or cancelled
- ready → in-progress, blocked or cancelled
- in-progress → review, blocked or cancelled
- blocked → ready or cancelled
- review → done, in-progress, blocked or cancelled
- done/cancelled are terminal.

Prerequisites must be recorded done before advancing to ready, in-progress, review or done. Reassignment records the previous/new assignee and rationale. Evidence paths must exist as ordinary local project files when attached, but evidence is not automatically scientifically reviewed or snapshotted. Task briefs contain the user's objective and reference paths, not copied source file contents; copy/paste into an agent is a separate user action. Status does not automatically track actual agent processes or establish independent reviewer identity. The GUI displays the latest 200 tasks; the CLI can inspect a task by ID.

New templates ignore .potr/. Existing projects are not automatically changed. The ledger may contain sensitive project goals and paths. Keep it private and deliberately back it up.

## Run lock and recovery

All tracked runs in Potr v0.4 acquire the same exclusive .potr/run.lock before hashing inputs or starting the interpreter. The lock contains a run ID, host, PID, creation time and ownership token; only its owner releases it on normal completion/failure. Another v0.4 controller refuses to start while it exists. This is designed for local filesystems supporting exclusive file creation, not distributed/network locks. Native IDE sessions, older extensions and arbitrary processes do not honor it. A run interrupted by an application or OS crash may leave an incomplete record and/or lock. The CLI lock command reports metadata and, on the same host, whether the recorded PID exists. A reused PID is not proof of identity, and PID absence does not prove descendants stopped.

There is intentionally no force-unlock or automatic stale-lock reclaim. Before manually moving a confirmed stale lock to a preserved recovery location, verify that the controller and its descendants are stopped, no other instance is operating on the project, and inspect .potr/runs/<id>. Preserve the original records and note the reason for recovery. Never delete or bypass a lock to start overlapping runs. Cancellation signals only the direct process; descendants may continue.

## Verification

Run verification hashes the current bytes of exactly the input paths recorded at start. Missing, changed and unreadable files remain distinct; SHA-256 and length are compared. No run is rerun, no data is restored, and historical start/finish records are never rewritten. This does not verify output hashes, dependency environment equality, undeclared inputs, Git history integrity or the statistical identification strategy. Inputs can change after verification; use immutable data and isolated runs for stronger reproducibility.

## Validation scope

Cross-platform tests include actual Python execution, competing processes, lock ownership, concurrent task revisions, dependency gates, drift/missing input checks and CLI invocation. The graphical smoke uses synthetic data and checks actual rendered task and verification controls. It does not contact external AI providers or real Zotero.
