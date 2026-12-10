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

Bite `1.1` asks the builder to add `complete <id>`. Preview the task and prepare its worktree with the factory CLI.

```powershell
$approval = @(
  '--repo', $fixture, '--base', 'main', '--plan', 'DEV_PLAN.md',
  '--phase', '1', '--bite', '1.1', '--skill', 'feature',
  '--expected-behavior', 'Mark a task complete by ID.',
  '--acceptance-case', 'Completing task 1 marks only that task in a fresh list process.',
  '--acceptance-case', 'An unknown ID exits 1 and preserves the saved tasks.'
)
$state = Join-Path ([IO.Path]::GetTempPath()) ("factory-state-" + [guid]::NewGuid())
node src/cli.js validate @approval
$run = node src/cli.js start @approval --state-dir "$state" | ConvertFrom-Json
node src/cli.js status --state-dir "$state" --run $run.runId
node src/cli.js instructions --state-dir "$state" --run $run.runId
```
