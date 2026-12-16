# Research missions v0.11

An ordered, local plan of 1–12 distinct research tasks and saved ACP sessions. Providers retain separate session histories. The operator creates the plan, prepares one step, inspects the exact prompt and fingerprint, and explicitly dispatches it. A completed response is not a scientific approval: the operator must inspect evidence and record accept/reject plus a review note. Only that operator-written note, not the previous raw model response, is appended to the next task brief. The mission never advances task statuses; prerequisites must be marked done in the task ledger separately.

## CLI example

Create tasks and saved provider sessions with the existing commands. Assign each task to the matching provider; set it ready when its prerequisites are done.

```sh
node src/cli.js mission-new --title "Baseline replication" --objective "Independent replication and review" --step TASK_A:AGENT_A --step TASK_B:AGENT_B
node src/cli.js mission-prepare --id MISSION_ID
# Inspect the returned prompt. Substitute the exact step number and hash.
node src/cli.js mission-dispatch --id MISSION_ID --step 1 --hash SHA256 --yes
node src/cli.js mission-inspect --id MISSION_ID
node src/cli.js agent-read --id AGENT_A --turn TURN_ID
node src/cli.js mission-review --id MISSION_ID --step 1 --decision accept --note "Reviewed findings and limitations for the next collaborator"
```

The same controls are available under Sessions → Research missions. Session creation remains under Managed sessions. Preparing and inspecting never contacts a provider. The explicit dispatch may contact configured providers, use local tools, modify files, and incur costs. Client permission denial is not a sandbox. No automatic provider calls, retries, model-to-model forwarding or task completion.

## Persistence and interruption

Plans and exclusive-created step start, finish, review JSON records are under .potr/missions. The start stores task revision and exact prompt SHA-256, finish links to the existing agent turn ledger, review stores the operator's decision and handoff. Concurrent dispatch attempts for the same step cannot both create the start record. A failed, stopped, cancelled or truncated response cannot be accepted. An incomplete dispatch (start without finish) blocks further action; preserve the records, inspect provider processes and agent turn logs before planning replacement work. Do not blindly retry. No automatic repair. Human review notes can contain sensitive data; keep .potr private. These are local convention-based records, not tamper-proof storage.

Execution is sequential **within each mission**, not a project-wide lock. Separate missions, direct sessions and external processes can still edit the same workspace. Parallel isolation, automatic scheduling, Git worktrees and real authenticated adapter testing are future work. Mission completion means all step responses were accepted by the operator, not that any econometric conclusion has been proven.
