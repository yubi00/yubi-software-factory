# Architecture decisions

## Bite 1.1 — Validate one approved bite

### Local Node.js CLI backed by Git

The `validate` command uses the Node.js standard library and the local Git executable. The operator supplies the repository, base revision, plan path, phase, bite, expected behavior, acceptance cases, and skill path as explicit arguments. The command checks required inputs before invoking Git and prints the resolved request as JSON so the operator can inspect the exact scope.

### Resolve the approval at a single commit

Resolve the base revision to a full commit ID, read the plan at that commit, and confirm that the selected skill path names a regular file there. This keeps the preview reproducible when the working tree has uncommitted edits. Validation uses read-only Git commands, so it can run before the factory creates run state, a branch, or a worktree.

### Accept a committed bite spec

An optional repository-relative `--spec` points to one JSON file with the plan, phase, bite, expected behavior, and acceptance cases. Resolve it from the same commit as the plan. The operator supplies the skill separately. Both input forms resolve to the same approval record, so switching from flags to a matching spec can reuse an existing run.

### Keep target repository details in the request

Bite 1.1 supports plans with Markdown phase headings and checklist items identified by an exact bite ID. It requires exactly one matching item within the selected phase. The operator supplies both repository-relative paths so the same CLI can validate the local fixture and other repositories that use this plan format.

## Bite 1.2 — Persist the run record

### Derive the run ID from the approved bite identity

The ID is a SHA-256 digest of the resolved checkout path, base commit, plan path, phase, and bite. The record retains the entire validated approval. Repeating a start for the same identity reuses its record, and conflicting behavior, acceptance cases, or skill return an error. The checkout path is part of the identity because v1 prepares work in a specific local repository.

### Publish complete JSON records on the local filesystem

Store one versioned JSON record per run in the runner state directory. Write and flush a temporary file beside the final record, then publish it with a hard link that preserves any existing record. Readers open the final filename, so a process interrupted before publication leaves existing records readable and the interrupted start can be retried. This assumes a local filesystem with hard-link support.

## Bite 1.3 — Reserve the run and prepare an isolated Git worktree

The state directory has one active-run reservation, published before Git changes. The run ID determines the branch and worktree location, and the record stores both before preparation begins. This keeps the developer checkout usable and gives a retry known locations to inspect after an interruption.

Each preparation attempt publishes a single owner on the local host. A concurrent start of the same bite can wait for the saved result. A retry can advance past a process that has exited and adopt a worktree already registered against the approved branch and base. The original design used an atomic rename for record updates. [Run-state snapshots](#run-state-snapshots) supersede that write strategy. State and preparation ownership belong to a single host.

## Bite 2.1 — Resolve target instructions at the approved commit

The runner checks the checkout and branch recorded for the run, then reads `AGENTS.md` and the selected skill from the approved commit through that checkout. It returns the source revision and both paths with the contents. The approved commit keeps this input reproducible even when the developer or run checkout has local edits.

Four workflow names resolve to `skills/<name>/SKILL.md` in the target repository. A repository-relative path can select a skill in a different layout. The resolved path is saved in the approval so the same file is used when the run resumes.

The optional starter at `templates/project` gives target repositories a language-neutral starting point. Each project commits its own setup and verification commands with its instructions and approved plan. The starter plan uses a fenced example so the factory can resolve an item only after an approved checklist entry is added.

## Bite 2.1.1 — Prepare acceptance tests before Build

The `qa` command dispatches the installed Codex CLI using the operator's existing authentication. A fresh workspace-write session gets the run's committed instructions, selected skill, and approved cases. The CLI integration uses one bounded attempt per invocation and keeps test commands in the target project's instructions. Windows uses the unelevated Codex sandbox.

Pre-build QA starts with a clean checkout at the approved base and adds acceptance test files. Before advancing the run, verify the worktree still has the approved branch and commit, the changed files match the new test files in the QA report, and Codex recorded the failing command. Save the provider report and command output with the run so the builder can reproduce the baseline. After implementation, QA reruns the same checks against the resulting code.

## Bite 2.2 — Build from the recorded QA baseline

The `build` command starts a fresh Codex CLI session in the run worktree. It receives the approved scope, the target's committed instructions and skill, and the exact test command from pre-build QA. The runner checks the acceptance test hashes and records the builder's successful rerun of those tests with the list of files changed. QA records created before hashes were available use the saved QA report for the command and capture the test hashes at build entry.

The builder can make routine implementation decisions within the approved scope. It records a specific question and stops when a requirement needs clarification or an architecture decision. The runner allows one automatic retry after a recognized transient provider error before tool activity, provided the worktree still matches the QA baseline. The `built` stage leaves a local diff for draft publication and independent verification.

## Bite 2.3 — Publish and reconcile a draft PR

The local Git CLI commits and pushes the isolated build. Use the GitHub CLI for pull requests with the operator's existing authentication. The selected Git remote identifies the destination GitHub repository, and the operator supplies the base branch. Confirm GitHub repository access and that the destination branch contains the approved base before committing.

Reserve the destination and staged Git tree in run state before committing. A retry can recognize the same commit by its tree, parent, and run trailer. Check the remote branch and its associated pull request before repeating a push or PR creation. This allows a retry to recover a remote draft when the process stopped before saving the PR number. The draft body links to the approved plan item and acceptance tests, with the recorded baseline and build exit statuses.

## Bite 3.1 — Verify the published candidate through its entry point

Use a fresh Codex QA session after draft publication. Confirm the open draft and clean run worktree match the published commit before dispatch and again before saving a pass. Reuse the pre-build acceptance command, with the existing report fallback for older runs. The saved project instructions and skill supply the target-specific build and entry point commands.

Record the tested commit, acceptance result, and separate entry point command results with QA's observed behavior and persisted effects. Match reported commands to execution events in order so repeated commands retain their individual results. Keep the provider transcript for each completed session, including failed attempts. The runner reuses successful evidence while the draft still matches. A failed attempt leaves the run at `draft-published` for a manual retry. Routing findings, rechecking a revised draft, and recovering an interrupted QA process are later bites.

## Bite 3.2 — Verify evidence for the selected workflow

Keep the selected skill in the target checkout. The four standard skill paths select their evidence rule. A custom path can select a standard rule through the skill's frontmatter name. Other names continue to use project instructions and the entry point checks from Bite 3.1. An existing pass that predates the selected workflow's evidence check remains in history, and `verify` collects the missing evidence in a new attempt.

Use the saved failing acceptance run as the debug reproduction and the passing candidate run as its regression. For feature, require a direct behavior check and a separate failure-path exercise or QA's reason the case does not apply. These classifications depend on QA's interpretation of the approved cases.

For optimize and refactor, dispatch a separate baseline session in a disposable detached worktree at the approved commit. Run the same self-contained comparison command again on the published candidate. Its first output line identifies the executing revision and the runner checks that line before comparing results. Optimize emits one numeric measurement in the agreed unit and the runner checks the direction of change. Refactor emits stable observable output and the runner compares both results directly. Both workflows also require a direct check of the candidate's behavior. Store the baseline transcript alongside the candidate transcript and remove the detached checkout after the baseline session.

## Run-state snapshots

Concurrent starts on Windows exposed a sharing error when replacing the existing run JSON. Publish each complete update at a new numbered filename with the same atomic hard-link protocol as initial creation. Readers use the latest published version. The original run file remains a readable starting point for runs created before this change. Each update costs one small JSON file and concurrent writers for the same version get a conflict.
