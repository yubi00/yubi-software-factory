# Personal Software Factory — v1 development plan and v2 roadmap

## Current scope

Turn one approved ImmortalDoc plan bite into a draft pull request, collect QA and independent review evidence, and mark the PR ready for Yubi's merge decision. Pilot locally first. Move the same runner to the Ubuntu VPS once the local recovery and verification gates pass.

**First bite:** 1.1. All work starts unchecked. Use `[x]` for a verified bite and add its commit or PR, commands, observed outcome, and any remaining gaps underneath it. For blocked work, keep `[ ]` and record the blocker and next action. Complete each phase after its bites and exit check pass.

**Stack and boundaries.** A Node.js CLI owns run state and Git operations. A selected coding provider handles implementation and a fresh review session. GitHub holds branches, PRs and Actions results. Start with one repository and one active run. Parallel workers, automatic routing, a dashboard and automatic merging are deferred.

## Project portability

ImmortalDoc is the pilot. The runner owns worktrees, agent dispatch, retries, evidence, review and merge policy. Each repository supplies its instructions, supported skills or task types, task reference, environment setup and verification commands. Keep ImmortalDoc's phase/bite naming, packaged imd checks and fixtures in its project configuration. Other projects may identify work by issue or spec. Node.js is the runner runtime; target projects can use other languages if the host has their toolchain. Git and GitHub PRs are v1 integration assumptions.

## Phase checklist

- [x] Phase 1 — Define the run contract and prepare the checkout
- [x] Phase 2 — Implement one bite and publish its draft PR
- [ ] Phase 3 — Collect QA evidence and independent review
- [ ] Phase 4 — Verify the revision and recover interrupted runs
- [ ] Phase 5 — Measure the local ImmortalDoc pilot
- [ ] Phase 6 — Deploy and verify unattended execution

## Phase 1 — Define the run contract and prepare the checkout

- [x] **1.1 · Validate one approved bite.** Accept the repo, base revision, plan path, phase and bite, expected behavior, acceptance cases and explicit skill. Verify a valid request resolves the intended plan item and an incomplete request reports the missing input before changing the checkout.
  - **Revision / PR** — `a161cfc`, [draft PR #1](https://github.com/yubi00/yubi-software-factory/pull/1). The local fixture resolved `main` to `3e18f7ff646bb793737291b4b52ef4925e0d3220`.
  - **Commands and fixtures** — Ran `node fixtures/create-repo.js` and the `node src/cli.js validate` commands in [README.md](README.md). Also validated `--phase 2 --bite 1.1` with one acceptance case. Compared `git show-ref`, `git worktree list --porcelain`, and `git status --porcelain=v1` before and after. Ran `npm.cmd test` on Windows with Node 24.15.0 and Git 2.50.1.
  - **Observed result** — The valid command exited `0` and printed the full approval for phase `1`, bite `1.1`, at `DEV_PLAN.md` line 5. The incomplete command exited `1` and named `--acceptance-case`. The phase `2` command exited `1` and reported that bite `1.1` was absent from that phase. Git state matched before and after. All five CLI tests passed, including byte comparisons of the index and fixture files and validation against a dirty checkout.
  - **JSON spec follow-up** — Ran `node fixtures/create-repo.js todo`, then `validate` and `start` with `--base main --spec bites/1.1.json --skill feature` against the isolated fixture. `validate` printed both acceptance cases from the committed spec. `start` prepared a worktree at that same commit and `status` returned the prepared run. Mixing `--spec` with `--plan` exited `1`. All 18 CLI tests passed, including a repeat start through individual flags and validation with a dirty spec file.
  - **Gaps or follow-up** — Run persistence begins in Bite 1.2. The standalone demo needed sandbox approval to launch Git from Node on this Windows host.
- [x] **1.2 · Define the run record.** Assign a stable run ID and persist the bite identity, base, branch, worktree, stage, attempts, evidence, PR reference and blocked reason as each becomes available. Verify status survives a CLI restart and interrupted persistence leaves a readable record.
  - **Revision / PR** — `3f59603`, [draft PR #2](https://github.com/yubi00/yubi-software-factory/pull/2).
  - **Commands and fixtures** — Ran `node fixtures/create-repo.js`, then `node src/cli.js start`, `node src/cli.js status`, and an identical `start` with an isolated state directory. Ran `npm.cmd test`.
  - **Observed result** — All three commands returned the same validated record and the state directory contained one JSON record. All eight tests passed. The interruption test stopped a separate process before publishing its temporary file, read the existing record through `status`, and successfully retried the interrupted start.
  - **Gaps or follow-up** — State needs a local filesystem with hard-link support. Bite 1.3 reserves the active run and fills in the branch and worktree fields.
- [x] **1.3 · Prepare one worktree.** Reserve the run before creating the branch and worktree. Verify two attempts to start the same approved bite converge on the original run, a second active bite waits or reports busy, and the developer's checkout stays usable.
  - **Revision / PR** — `add55af`, [draft PR #3](https://github.com/yubi00/yubi-software-factory/pull/3).
  - **Commands and fixtures** — Ran `node fixtures/create-repo.js`, `node src/cli.js start` twice for bite `1.1`, and `start` for bite `1.10` in the same state directory. Inspected `git worktree list --porcelain`, `git branch --list 'factory/*'`, `git rev-parse HEAD` in the prepared worktree, and `git status --short --branch` in the developer checkout. Ran `npm.cmd test`.
  - **Observed result** — The starts for bite `1.1` returned the same prepared record. One factory branch and one linked worktree shared the approved fixture base `13657e3b3d414e5ea33339b851a6b5c0897cf3b1`. The second bite reported the active run as busy, and developer checkout status matched before and after. All nine tests passed, including simultaneous starts, preservation of a dirty developer checkout, and reuse after interrupting publication of the prepared record.
  - **Windows follow-up** — The to-do fixture regression run exposed an `EPERM` while replacing a run record during simultaneous starts. Reproduced it with two real CLI processes and a regression test that denies file replacement. After switching to numbered snapshots, retried the stalled run directly and recovered its original run ID. Eight fresh pairs of simultaneous `start` commands each returned one prepared run and one linked worktree. `npm.cmd test` passed all 16 tests.
  - **Gaps or follow-up** — The active slot is reserved for the run lifecycle. Later stages will finalize the run and reconcile more interruption points.

**Exit check:** Start a fixture bite twice. Inspect one run, one branch and one worktree rooted at the requested base revision.

**Result:** Passed with the isolated fixture used for Bite 1.3.

## Phase 2 — Implement one bite and publish its draft PR

- [x] **2.1 · Resolve repo instructions.** Load AGENTS.md and the selected feature, debug, optimize or refactor skill from the target checkout. Verify all four mappings and a missing-skill diagnostic. Record the resolved paths and source revision.
  - **Revision / PR** — `c134c5f`.
  - **Commands and fixtures** — Ran `node fixtures/create-repo.js`, `node src/cli.js start --skill <name>` with the fixture approval, and `node src/cli.js instructions --run <id>` with the fixture state directory for each workflow. Repeated validation with `--skill skills/unknown/SKILL.md`. Ran `npm.cmd test`.
  - **Observed result** — Each instruction response contained `AGENTS.md` and its selected skill from the reserved worktree at the approved source revision. `feature` mapped to `skills/feature/SKILL.md` at `a123fbdfc4c890dcea3258191a8c791486fa66e7`, `debug` to `skills/debug/SKILL.md` at `504c8cd0c886e8951572e04dcf7a4bbfaca9188f`, `optimize` to `skills/optimize/SKILL.md` at `2404a4aad0fa54be55aed82504a91ed59512baa4`, and `refactor` to `skills/refactor/SKILL.md` at `c5dfc1b157076e17c4a1b54a75e1c6120d27685d`. The missing skill reported its resolved path and exited `1`. All 14 tests passed, including uncommitted instruction edits and a missing named skill before reservation.
  - **Manual integration check** — Before landing Bites 1.1–2.1 on `main`, ran `validate`, `start`, `status`, and `instructions` against a fresh fixture. `status` and a repeated `start` matched the original run. The worktree HEAD and instruction source matched the approved commit `0002f1cc6a07b08a3f1da09f82258aa12e1f6aba`. A different bite reported busy, and the developer checkout stayed clean. Reran `npm.cmd test` with 14 passing tests.
  - **Generic project starter** — Ran `node fixtures/create-repo.js template` and `validate` for bite `1.1`. The CLI exited `1` because the starter plan contained an example only. Added and committed an approved documentation bite, then ran `validate`, `start`, and `instructions`. The run reached `prepared` and loaded the starter's instructions and skill at fixture commit `22a8c1166f62a2927f13726fbe6698096a662fb3`. The checkout stayed clean, and `npm.cmd test` passed all 17 tests.
  - **Gaps or follow-up** — Bite 2.2 consumes the resolved content during builder dispatch.
- [x] **2.1.1 · Prepare acceptance tests before the builder.** Start a fresh QA session in the run worktree with the approved cases and repository instructions. Verify a feature fixture produces new acceptance tests, records an expected failure from a real test command, and preserves the application code. Hand that evidence and the tests to the builder.
  - **Revision / PR** — `Dispatch pre-build acceptance test QA` on `main`.
  - **Commands and fixtures** — Ran `node fixtures/create-repo.js todo`, `start --spec bites/1.1.json --skill feature`, `qa --run <id>`, and `status --run <id>` with an isolated state directory. Used the installed, signed-in Codex CLI with one session per invocation and a five-minute limit. Reran `qa`, replayed both cases manually through `node todo.mjs --data <temporary-file>`, and ran `npm.cmd test`.
  - **Observed result** — Live run `4c80f47892c1150816395675ccc6b29f7313905beaccc2652c9cec371bcfa8a5` reached `acceptance-tests-prepared`. Codex created `test/complete.acceptance.ps1` at fixture commit `f84f424d2c7aec5f504ba5316b2a400c7a07aa22` and recorded exit `1`. A known ID remained open in a fresh `list` process. An unknown ID preserved the data and produced a generic error that omitted the missing ID. The manual CLI replay matched. `todo.mjs` had no diff, a repeat `qa` reused the saved result, and all 21 automated tests passed.
  - **Gaps or follow-up** — The Windows Codex sandbox returned `spawn EPERM` for the Node test runner. The to-do fixture declares a PowerShell acceptance script that invokes the Node CLI directly within that sandbox. Bite 2.2 consumes the saved tests and baseline evidence.
- [x] **2.2 · Run the builder.** Record the agent integration choice (existing CLI or SDK) and its rationale. The builder may select libraries and implementation details within the approved scope. If evidence uncovered during Build calls for a new provider, persistent store, shared cache, or paid service, record the need, alternatives, operational impact and proposed decision. Proceed autonomously where project policy delegates the choice; otherwise pause the affected work for approval. Verify both routes with example bites. Select the initial provider and configure a bounded retry budget. Pass the bite, instructions and acceptance cases to an isolated agent session. Verify a feature fixture produces a scoped diff and an ambiguous request records a specific question.
  - **Revision / PR** — `Dispatch the builder from the QA baseline` on `main`.
  - **Integration decision** — Reuse the installed, signed-in Codex CLI and the workspace-write session used for pre-build QA. Permit one automatic retry after a transient provider error before tool activity when the worktree still matches the QA baseline.
  - **To-do fixture prepared** — Ran `node fixtures/create-repo.js todo`, used `node todo.mjs --data <temporary-file> add <title>` twice, and confirmed both open tasks with `list` in a fresh process. Ran `validate`, `start`, `status`, and `instructions` for the planned `complete <id>` feature. The run reached `prepared`, resolved the fixture's `AGENTS.md` and feature skill at the approved commit, and left the developer checkout clean.
  - **Commands and observed result** — Ran `build --run <id>` and `status` on the live QA-prepared to-do run `4c80f47892c1150816395675ccc6b29f7313905beaccc2652c9cec371bcfa8a5`. The builder changed `todo.mjs` and reran the QA command with exit `0`; both checks passed and the QA tests were preserved. Manually added two tasks, completed task `1`, and saw only that task checked in a fresh `list` process. `complete 999` named the missing ID, exited `1`, and preserved the data bytes. Repeating `build` returned the saved result.
  - **Decision route** — Ran `qa` and `build` on a separate fixture with a pending choice between the existing JSON file and a paid hosted store. The builder saved a specific storage question under `build-blocked` and left the app file intact. All 26 tests passed with `npm.cmd test`, including the successful handoff, decision, changed tests, and bounded retry routes.
  - **Follow-up** — Bite 2.3 publishes the worktree diff as a draft PR. Phase 3 supplies independent QA and review.
- [x] **2.3 · Publish the draft.** Commit the result, push the run branch and open a draft PR linking the plan, bite and evidence. Verify a retry after remote PR creation recovers the same PR even if its number was never saved locally.
  - **Revision / PR** — `ed77d84`. The live draft URL and head revision are saved in the private fixture's local run record.
  - **Commands and fixtures** — Ran `publish --run <id> --base main` on the real Codex-built to-do run using a disposable bare Git remote and the GitHub CLI fixture. Ran `status`, inspected the PR body and remote refs, and repeated `publish` after interrupting the process between simulated draft creation and saving the PR number.
  - **Observed result** — The signed-out GitHub CLI blocked before committing or pushing the run. The local end-to-end fixture pushed commit `0eae80340ed19317e3f16156abc4f9ae0a01080b` with only `todo.mjs` and the acceptance test. The draft linked the approved bite and test evidence. The interrupted run recovered simulated draft `#1` and reused the same single commit and remote branch. The base branch and developer checkout retained their starting state. All 28 tests passed with `npm.cmd test`.
  - **Live GitHub verification** — Created a private to-do fixture repository, seeded `main` at the approved commit, and ran `publish --run <id> --base main` against the built run with an intentional exit after draft creation. `status` showed `publishing` with an empty PR field while `gh pr list` showed draft `#1`. Repeated `publish` to recover the same draft and head, then repeated it again to confirm the saved result was reused. Checked `gh pr view`, `git ls-remote`, and `git rev-list`. The draft linked the plan item and acceptance evidence and contained only the app change and its acceptance test. The remote had one run branch with one commit above `main`, and the developer checkout was clean.

**Exit check:** From the local CLI, take an approved bite through to a traceable draft PR. Repeat the command and inspect the same branch and PR.

**Result:** Passed with a live private GitHub draft. The repeated publish recovered the original branch, commit, and PR without creating another draft.

## Phase 3 — Collect QA evidence and independent review

- [x] **3.1 · Exercise the real entry point.** For ImmortalDoc engine changes run `npm run check`. Exercise the freshly built packaged `imd` from this checkout when the workflow is CLI-visible. Use isolated fixtures, inspect expected output and persisted effects, and record commands, exit status and gaps.
  - **Live QA** — Ran `node src/cli.js verify --run <id> --state-dir <directory>` on the private to-do draft at `a551cc35963c46f8eaafbf4d21ef1a11a08568b7`. A fresh Codex CLI session reran the saved acceptance suite with exit `0` and recorded seven separate entry point results using Node.js 24.15.0 and a fresh data file. Only task `1` showed complete in a new process. Unknown ID `987` produced the expected diagnostic and exit `1`, and the saved data hash was unchanged. The run reached `qa-verified` with evidence at the draft head. Repeating `verify` returned the identical record.
  - **Direct check** — In the private to-do draft worktree, ran the saved `powershell.exe -NoProfile -ExecutionPolicy Bypass -File test/complete.acceptance.ps1`. Both cases passed with exit `0`. With a separate fresh data file, ran `node todo.mjs --data <temporary-file> add <title>` twice, then `complete 1` and `list` in separate processes. Only task `1` was complete. `complete 999` reported the missing ID, exited `1`, and preserved the file's SHA-256 hash. GitHub confirmed the same open draft head and the worktree was clean.
  - **Regression checks** — All 29 tests passed with `npm.cmd test`. The verification test covered a failed acceptance rerun, a report missing a separate entry point exercise, a draft head change during QA, command matching for quoting and repeated invocations, and reuse of a pass only while the draft still matched.
  - **Observed gaps** — The first dispatch exceeded the five-minute provider limit. The next session completed its checks and exposed a mismatch between PowerShell command display and reported commands. Matching decoded commands in order resolved that mismatch and preserved each repeated invocation's output. The ImmortalDoc build and packaged `imd` checks remain for the engine pilot.
- [x] **3.2 · Check the selected skill's evidence.** For debug, capture a reproduction and its passing regression case. For optimize, compare baseline and candidate on the same fixture. For refactor, compare observable behavior. For feature, verify the requested behavior and applicable failure path.
  - **Feature** — Ran `node src/cli.js verify --run <id> --state-dir <directory>` against the open private to-do draft at `a551cc35963c46f8eaafbf4d21ef1a11a08568b7`. The existing run collected the new skill evidence and retained its earlier verification history. The saved suite passed with exit `0`. Direct CLI exercises recorded separate behavior and failure-path evidence. A fresh `list` showed only task `1` complete. The missing-ID command exited `1` and preserved saved data. Repeating `verify` returned the identical record.
  - **Optimization** — Manually ran `node counter.mjs` and `node counter.mjs --measure` in both revisions of a disposable fixture. The total stayed `29` and the value visits on `[3, 5, 8, 13]` fell from `8` to `4`. Published through the CLI with a local GitHub fixture, then ran `verify` with the real Codex CLI. The same QA command prefixed with `git rev-parse HEAD` produced the two measured values at base `0e58c91549d353aaa22b213340937868b6d7b3b0` and candidate `8e1ba8cef58f2c883de413bb54def099a21b319f`. QA reached `qa-verified`, removed the temporary baseline checkout, and left the candidate worktree clean.
  - **Regression checks** — All 32 tests passed with `npm.cmd test`. The suite covers missing feature failure evidence, upgrading a previously verified record, debug reproduction and regression, changed refactor output, optimization regression, and comparison output from the wrong revision.
- [ ] **3.3 · Route QA failures.** Attach the failing case to the draft PR and return actionable failures to Build. Verify a seeded failure keeps the PR in draft and repeated failure reaches the configured retry limit with a resumable blocked state.
- [ ] **3.4 · Run an independent review.** Start a fresh session with the bite, repo rules, base-to-head diff and QA report. Record the reviewed commit and findings. Exercise both routes: a code finding returns to Build and a missing scenario returns to QA. Consider a dedicated review skill when pilot findings reveal recurring instructions.

**Exit check:** Trace one failure from observation through correction, rerun and independent review. The PR identifies the revision and the evidence supporting each decision.

## Phase 4 — Verify the revision and recover interrupted runs

- [ ] **4.1 · Configure required CI.** Run the agreed repository checks in GitHub Actions, explicitly enabling the workflow for draft PRs. Verify a failing, missing or pending required check keeps the run waiting or blocked.
- [ ] **4.2 · Bind readiness to the current head.** Compare the PR head with QA evidence, review approval and the revision covered by CI. Verify that changing the head after review invalidates approval, reruns QA and review, and requires fresh CI before the PR becomes ready. Keep merge manual.
- [ ] **4.3 · Resume interrupted stages.** Reconcile local state with the branch, PR and check results before repeating a side effect. Interrupt after push, after PR creation and while waiting for CI. Verify each restart reaches the correct stage with one branch and PR.
- [ ] **4.4 · Report blocked and completed outcomes.** Publish the last completed step, failed case or pending decision, attempts, and evidence links. Verify an exhausted run stops retrying and a verified run reports ready for human review.

**Exit check:** Interrupt a real local run, resume it, push a follow-up edit after review, and demonstrate that only the newly verified revision becomes ready.

**Manual walkthrough:** When this exit check passes, let Yubi know the full workflow is ready to try and provide the commands for a disposable target repository.

## Phase 5 — Measure the local ImmortalDoc pilot

- [ ] **5.1 · Investigate alias classification.** Use unique, ambiguous and unknown aliases to record selected entity, classifier calls and latency. If exact aliases already skip classification, deliver the baseline finding and close the investigation. Otherwise trial the narrow change and compare the same cases.
- [ ] **5.2 · Exercise three real bites in total.** Count the alias investigation as the first. Choose two further approved bites from the current ImmortalDoc plan. Record interventions, review time, model usage when available, recovery attempts and the resulting PR or investigation finding.
- [ ] **5.3 · Decide local readiness.** Compare review effort with a similar manually driven bite. Check that every ready PR has revision-matched evidence and that recovery tests produced zero duplicate PRs. Record the decision, gaps and whether a reusable review skill is warranted.

- [ ] **5.4 · Prove portability on a second repository.** Run a small change in a different-stack GitHub repo using its own instructions, task reference and checks. From a fresh checkout, reach a reviewed draft PR by changing only project configuration and host toolchain setup. Verify the runner invokes no ImmortalDoc commands and reports missing configuration clearly. If core edits are needed, record the coupling, remove it, and repeat on both projects.

**Exit check:** Demonstrate the second-repo smoke test and publish a three-bite pilot summary with observed results and a decision on unattended deployment.

## Phase 6 — Deploy and verify unattended execution

- [ ] **6.1 · Qualify the VPS.** Confirm available memory and disk using the pilot workload, unattended provider credentials and billing, and repository permissions. Run a representative test workload under the intended service account and record resource usage.
- [ ] **6.2 · Install the worker.** Run the same CLI under systemd with durable state, a dedicated account and restricted agent execution. Keep publishing credentials with the runner. Verify service restart preserves status and the agent can run the tests within its allowed workspace.
- [ ] **6.3 · Accept a manually selected bite on the VPS.** Submit an explicit repo, plan and bite to the worker. Verify a repeat submission resumes the same run and a second bite waits for the active run.
- [ ] **6.4 · Demonstrate unattended delivery.** Submit one approved bite manually, disconnect the laptop, and confirm the VPS continues working. Restart the service mid-run, inspect QA and review evidence, and verify one ready PR or a specific blocked report. Exercise the stop and resume procedure.

**Exit check:** An engineer can queue, inspect, stop and resume a bite through the documented workflow, then make the final merge decision from GitHub.

## V2 roadmap — durable, auditable parallel delivery

Start after the v1 pilot provides real run histories. Select the storage and workflow technology when the required failure and concurrency cases are understood.

**Intake idea to evaluate** — Let the runner suggest a primary skill from the target repository's committed skills. Show the choice in manual previews, allow an override, and record the chosen skill and rationale with the run. Ask for clarification when the routing is ambiguous.

- [ ] Phase 7 — Durable execution and audit history
- [ ] Phase 8 — Parallel bites and policy-controlled merges

### Phase 7 — Durable execution and audit history

- [ ] **7.1 · Choose the execution backend.** Compare the existing persisted runner with a durable workflow engine such as Temporal. Measure restart behavior, operating effort and cost against the same workload. Record the decision.
- [ ] **7.2 · Recover individual steps.** Persist attempts, timeouts and retry schedules. Retry transient failures with bounded backoff. Send test failures back to Build and escalate exhausted or ambiguous outcomes. Kill a worker after a remote PR is created but before acknowledgement; verify reconciliation recovers the PR once.
- [ ] **7.3 · Reconstruct a run.** Keep timestamped append-only events for actor, run, bite, attempt, input and output revisions, provider/model, checks, decisions and evidence links. Define retention and redact credentials. Demonstrate that a reviewer can reconstruct a retry and explain a merge decision without reading a chat transcript.

**Exit check:** Restart workers during a build and a remote write. Reconstruct the order of events and confirm the expected final state with no duplicate side effects.

### Phase 8 — Parallel bites and policy-controlled merges

- [ ] **8.0 · Accept ready GitHub issues.** An open issue carrying the exact label `ready` in a configured repository is eligible for pickup. Read the issue body for scope and acceptance criteria; a plan/bite link is optional. On claim, persist the repository and issue identity and link the run to the issue before removing `ready`. Reconcile interrupted claims. Test that closed and unlabelled issues are skipped, duplicate delivery creates one run and one PR, and missing criteria produce a visible blocked reason. The label authorizes starting work; merge eligibility is evaluated separately.
- [ ] **8.1 · Schedule independent bites.** Track prerequisites, reserve one worktree per bite, bound worker concurrency and hold dependent tasks until prerequisites land. Test independent, dependent and overlapping changes.
- [ ] **8.2 · Evaluate merge eligibility.** Apply a trusted policy outside the builder. Require an eligible change class, independent approval on the current head, passing QA and CI, resolved findings and repository approvals. Reviewer uncertainty escalates to human review. Route migrations, permission changes and changes to merge policy itself to a human.
- [ ] **8.3 · Test the integration candidate.** Serialize landing through a merge queue. Test each candidate against the latest accepted base and invalidate stale results. Submit two individually passing changes that fail together; verify the second is held and its failure is audited.
- [ ] **8.4 · Roll out in shadow mode.** Log would-merge decisions while the engineer still merges. Compare them against human decisions and later regressions before enabling a narrow low-risk class. Exercise pause and fallback to manual merging.

**Exit check:** Two independent bites can build in parallel. Only policy-eligible, verified candidates land automatically, and an engineer can explain or pause every merge.

## Completion record

Copy under each completed bite: **Revision / PR** · **Commands and fixtures** · **Observed result** · **Gaps or follow-up**. For an investigation, link its evidence and decision even if no code change was needed.

[Software Factory v1 PRD](https://chatgpt.com/library?file_id=libfile_fde3_f-4f7851b211d081919b9b6e379f87924e_2a94653aa7c481918c014a9408b30d38&account_id=personal) · [ImmortalDoc development plan](https://github.com/yubi00/immortaldoc/blob/main/DEV_PLAN.md)
