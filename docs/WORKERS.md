# Independent worker worktrees (v0.12)

Use Sessions → Worker worktrees to create a dedicated branch and checkout from the current committed HEAD. An optional parent task links the worker to research intent. The new branch has a generated name under potr/; the working directory is a sibling of the parent project under a root-specific hidden directory. The registry lives in the parent's .potr/workers. The original workspace is not reset or switched. Uncommitted changes, ignored data, untracked data, local sessions, credentials and environments are not copied by Potr. Tracked files are checked out by Git, including any data already tracked in the repository. Review Git attributes, filters and configuration before using a trusted repository. Git worktrees share objects, refs and configuration; this is workflow separation, **not an OS sandbox**.

The supervisor lists workers and verifies their membership, expected branch, repository identity and current HEAD before opening them or reading a patch. Inspect current status, commits ahead of the base and tracked changes. The patch excludes untracked/ignored files; use the worker IDE to inspect them. Raw NUL-separated porcelain status fields are displayed as text, including both rename paths. Patch reads are bounded and may fail on large diffs. The observed status, commit and patch are not an atomic snapshot. No automatic merging, commit, push, cleanup, remote fetch, dependency installation or agent launch. Git commands run without a shell or inherited GIT_* overrides; checkout hooks are disabled for these calls, but Git filters and repository configuration can still execute programs. No guarantee of network isolation.

Use Open worker window to run R/Python and your chosen agent in a separate workspace; use Copy task brief to review a task and paste the instructions into that worker's session. Agent ledger and environment state remain per checkout; the parent mission dispatcher is not automatically redirected. Separate workers can be used concurrently by the operator. Automatic scheduling, resource limits, artifact transfer and integration review remain future work.

CLI:
```sh
node src/cli.js worker-new --label "Robustness specification" --task TASK_ID --yes
node src/cli.js worker-list
node src/cli.js worker-inspect --id WORKER_ID
node src/cli.js worker-brief --id WORKER_ID
node src/cli.js worker-diff --id WORKER_ID
```

Open the returned folder in another IDE window, or use existing CLI commands with --root set to that verified checkout. Do not copy restricted data to providers without authorization. If worker creation is interrupted, the checkout/branch may already exist. With a valid start record and no completion marker, the worker is listed as `incomplete`. An empty, truncated, or inconsistent `created.json` is listed as `recovery-required`; inspecting the entry identifies the marker. In either state, opening through Potr, copying its task brief, and reading its patch are unavailable. Inspect `git worktree list` and the saved records manually; Potr does not rewrite a marker, change a checkout, or delete anything to repair the record. Moved repositories, removed checkouts or branch mismatches must be addressed manually.

Official Git reference: https://git-scm.com/docs/git-worktree . Tests use actual temporary repositories; desktop smoke displays a worker-only patch. No authentic provider or private dataset is used.
