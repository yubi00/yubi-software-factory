# yubi-software-factory

## Preview an approved bite

Use Node.js 22 or later and Git. From the factory checkout, create a small local Git repository and validate an approved bite. Run these commands in PowerShell.

```powershell
$fixture = node fixtures/create-repo.js
node src/cli.js validate --repo "$fixture" --base main --plan DEV_PLAN.md --phase 1 --bite 1.1 --expected-behavior 'Print a greeting for the supplied name.' --acceptance-case 'Ada receives Hello, Ada!' --acceptance-case 'A missing name receives a usage error.' --skill skills/feature/SKILL.md
```

The command prints JSON with the repository root, full commit ID, selected plan item and line number, expected behavior, acceptance cases, and skill path. It resolves the plan and skill paths against the specified commit and leaves the target checkout untouched. The fixture lives in the system temporary directory and requires only local Git.

Use a `Phase <id>` Markdown heading and a checklist item of the form `- [ ] **<bite> · <title>** <description>`. Supply the plan and selected skill as paths relative to the target repository, using forward slashes. Repeat `--acceptance-case` for each case.

Omit `--acceptance-case` to see the missing-input diagnostic and exit code `1`.

```powershell
node src/cli.js validate --repo "$fixture" --base main --plan DEV_PLAN.md --phase 1 --bite 1.1 --expected-behavior 'Print a greeting for the supplied name.' --skill skills/feature/SKILL.md
```

Run the CLI tests with `npm test`.

## Start an approved run

Use `start` with the same approval options to save a run record and prepare an isolated Git worktree. Use the returned `runId` with `status` to read the saved record in a new process.

```powershell
$state = Join-Path ([IO.Path]::GetTempPath()) ("factory-state-" + [guid]::NewGuid())
$run = node src/cli.js start --state-dir "$state" --repo "$fixture" --base main --plan DEV_PLAN.md --phase 1 --bite 1.1 --expected-behavior 'Print a greeting for the supplied name.' --acceptance-case 'Ada receives Hello, Ada!' --skill skills/feature/SKILL.md | ConvertFrom-Json
node src/cli.js status --state-dir "$state" --run $run.runId
```

Both commands default to `.yubi-software-factory` in your home directory. Use a local state directory that supports hard links and keep it outside the target checkout. Repeating the same approval for the same checkout and base commit reuses the original branch, worktree, and record. A change to the saved approval details reports a conflict. A start for a different bite reports the active run ID.

## Inspect the run instructions

```powershell
node src/cli.js instructions --state-dir "$state" --run $run.runId
```

The command prints `AGENTS.md` and the selected skill with their repository-relative paths, worktree, and source commit. Both files are read from the approved commit through the run worktree. Use `--skill feature`, `--skill debug`, `--skill optimize`, or `--skill refactor` to select `skills/<name>/SKILL.md`. Pass a repository-relative skill path for a different layout.

## Prepare acceptance tests

With the Codex CLI installed and signed in, run pre-build QA against the prepared checkout. Use a fresh worktree for this check.

```powershell
node src/cli.js qa --state-dir "$state" --run $run.runId
```

QA reads the approved cases, creates test files in the worktree, and runs the tests against the starting code. Look for `acceptance-tests-prepared` and the recorded test command, exit code, and output. The expected failure is the baseline for the builder. Repeat `qa` to retrieve the saved result.

## Run the builder

After QA has recorded the failing baseline, start the builder in the same worktree.

```powershell
node src/cli.js build --state-dir "$state" --run $run.runId
```

Look for `built`, the changed files, and a passing rerun of the recorded QA tests. If a decision is needed, `status` shows `build-blocked` and the builder's question. A completed run returns its saved result if you repeat `build`.

## Publish a draft pull request

Use a target repository with a GitHub remote, a Git commit identity, and a signed-in GitHub CLI. The destination branch must contain the approved base commit. The remote defaults to `origin` and can be selected with `--remote`.

```powershell
node src/cli.js publish --state-dir "$state" --run $run.runId --base main
```

Look for `draft-published` and the saved `pullRequest` number, URL, and head revision. The draft links the approved plan item and acceptance tests and records their exit statuses. If publication stops partway through, repeat the same command to reconcile the commit, pushed branch, and draft.

## Verify the draft through the real entry point

```powershell
node src/cli.js verify --state-dir "$state" --run $run.runId
```

A fresh QA session reruns the saved acceptance test command and exercises the project's entry point with isolated data. GitHub must show the open draft at the same commit as the clean run worktree. Look for `qa-verified` and the `post-build-qa` evidence in `status`. It includes the tested commit, command output, and observations of behavior and persisted effects. Repeating `verify` returns the saved evidence while the draft still matches. If an attempt fails, `status` shows the reason and the saved report when available.

Verification also records evidence for the selected workflow. Feature QA checks the requested behavior and any applicable failure path. Debug QA checks the recorded reproduction and the passing regression. Optimize and refactor QA run the same comparison command in a detached checkout of the approved base and in the published candidate. Optimize records the metric, unit, direction, and both values. Refactor compares the observable output. A custom skill can opt into one of these checks with a matching `name` in its frontmatter. For standard workflow runs verified before these checks existed, rerun `verify` to collect the additional evidence.

## Prepare your own project

Use the [generic project starter](templates/project) for a checkout you want to run through the factory. Adapt `AGENTS.md` with the project's setup and verification commands, add an approved item to `DEV_PLAN.md`, and copy the workflow skills you plan to use. Commit those files before selecting the base revision for a run.

To try the starter in a disposable local Git repository, run `node fixtures/create-repo.js template`. Add and commit an approved plan item before running `validate` or `start`.

## Try the to-do fixture

Create a fresh local repository with a working to-do CLI. Each command uses the same temporary data file, so `list` shows the task added by the previous process.

```powershell
$fixture = node fixtures/create-repo.js todo
$todo = Join-Path $fixture 'todo.mjs'
$data = Join-Path ([IO.Path]::GetTempPath()) ("factory-todo-" + [guid]::NewGuid() + '.json')
node "$todo" --data "$data" add 'Buy milk'
node "$todo" --data "$data" list
```

Bite `1.1` asks the builder to add `complete <id>`. Its [bite spec](fixtures/todo/bites/1.1.json) is an example of the JSON format. Put one file per bite in the target repository and commit it before selecting the base revision. Supply the skill separately when you preview or start the run.

```powershell
$state = Join-Path ([IO.Path]::GetTempPath()) ("factory-state-" + [guid]::NewGuid())
node src/cli.js validate --repo "$fixture" --base main --spec bites/1.1.json --skill feature
$run = node src/cli.js start --repo "$fixture" --base main --spec bites/1.1.json --skill feature --state-dir "$state" | ConvertFrom-Json
node src/cli.js status --state-dir "$state" --run $run.runId
node src/cli.js instructions --state-dir "$state" --run $run.runId
```
