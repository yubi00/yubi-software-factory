# Personal Software Factory
Product requirements · v1 design draft · ImmortalDoc pilot

## Personal software factory
One approved development bite becomes a reviewable pull request.

### Product goal
Give a solo engineer a way to hand off a well-defined change, leave the session, and return to a diff with evidence. ImmortalDoc is the pilot. The engineer chooses the architecture, approves scope, and decides whether to merge.

### Input and output
Each run takes a repository, base revision, plan path, phase and bite, expected behavior, selected skill, and acceptance cases. On success the draft PR becomes ready for review. A blocked run returns its evidence, last completed step, and the specific decision needed.

### Reuse the engineering workflow
Select one existing ImmortalDoc skill per bite. Feature adds behavior. Debug reproduces a failure before fixing it. Refactor preserves observable behavior. Optimize records a baseline on a representative workload and reruns it after the change. All four follow the repository’s AGENTS.md.

### First release boundary
Start with one repository, one active run, one explicitly selected coding provider, and a human merge. Use the draft PR for status and evidence. Defer parallel workers, automatic model selection, a dedicated dashboard, and automatic merging until the pilot shows a need.

### When to add a review skill
Start each review in a fresh session with the bite, diff, QA evidence, and repository rules. If pilot reviews repeatedly miss the same issue or require the same instructions, capture that checklist in a repo-local review skill. Refactor remains a build skill.

## Execution architecture
The same Node.js runner can start on a laptop and later run on an Ubuntu VPS.

Prepare acceptance tests → Build → QA → independent review → GitHub Actions verification → human merge.

### Build and QA
The runner creates an isolated Git worktree. Pre-build QA turns approved feature cases into runnable checks and records the expected failures against the starting code. The builder uses those checks, the plan, and the selected skill to implement the change. The runner opens a draft PR after the first implementation, and QA reruns the checks. For engine changes, run npm run check. Exercise the freshly built packaged imd for CLI-visible changes using isolated fixtures. Record commands, exit status, expected versus actual behavior, and relevant persisted effects.

### Review and verification
The reviewer sends implementation findings to Build and missing cases to QA. Record the reviewed commit. A code change invalidates QA and review evidence for the prior revision. Before marking the PR ready, require successful CI and matching QA and review revisions. The engineer makes the merge decision.

### Deployment and permissions
The agent edits files and executes commands on the host. Model requests go to the selected provider. GitHub holds the branch, PR, and CI results. On the VPS, use a dedicated service account and restricted execution environment. Keep publishing credentials with the runner. Confirm test memory needs, provider authentication, and unattended billing before moving off the laptop.

### Recovery and visibility
Persist run ID, phase and bite, branch, PR, commit, stage, attempts, and check results locally. On restart, reconcile saved state with the branch and PR before retrying. Reuse the existing run and PR. Cap retries and persist a blocked state when the budget is exhausted or the specification needs a decision.

## Pilot and acceptance
Prove the workflow on real bites before adding infrastructure.

### Pilot bite: alias classification
Trace unique, ambiguous, and unknown aliases through the existing classification path. If unique aliases already bypass the model, report that baseline and close the investigation. Otherwise, trial the fast path and compare resolved entities, model calls, and latency on the same queries. Review any changed answer before accepting the optimization.

### Bite 1 / Local execution
Implement explicit bite selection, skill loading, worktree creation, and a draft PR. Demonstrate that the PR links the originating phase and bite and that a restarted run reuses its branch and PR.

### Bite 2 / Evidence and review
Add acceptance commands, independent review, retry limits, and commit-bound verification. Seed a failing case and confirm the PR stays in draft. Fix it, rerun QA and review, and confirm the checks match the new commit. Interrupt a run mid-stage and verify recovery.

### Bite 3 / Unattended pilot
After a successful local pilot, run the same CLI as a systemd service on the VPS. Poll one repository for an explicit readiness label, claim one approved bite at a time, and publish the outcome. Exercise service restart and duplicate delivery using the same bite.

### Success criteria and decisions
Across three real bites, record manual interventions per run, time spent reviewing, successful recoveries, and model usage when available. Compare review effort with a similar manually driven bite. Require traceable evidence for every ready PR and zero duplicate PRs in recovery tests. Choose the first provider and retry budget before implementation.

[ImmortalDoc engineering rules](https://github.com/yubi00/immortaldoc/blob/main/AGENTS.md)

[Super Board reference](https://github.com/EricTechPro/super-board)

## How a run moves
The draft PR records each stage. The engineer retains the merge decision.

```mermaid
flowchart TD
 A[Approved plan bite] --> T[Prepare acceptance tests in worktree] --> B[Build] --> Q[Rerun QA scenarios] --> R[Fresh review] --> V[CI and revision check] --> H[Human merge]
 Q -->|Failure| B
 R -->|Code finding| B
 R -->|Coverage gap| Q
 V -->|Revision changed| Q
```

### Why separate QA and review?
QA demonstrates observable behavior on named examples. A fresh reviewer can question the examples themselves, inspect untested branches, and check whether the change respects the plan. For an alias optimization, two inputs may produce identical outputs while making different numbers of model calls. The evidence should capture both.

### Why bind evidence to a revision?
A small follow-up edit can invalidate an earlier passing result. Record the commit with each QA and review decision and recheck it immediately before marking the PR ready. A new head restarts QA. A failing CI check returns to Build or blocks the run if the cause is external.

### Why keep the runner small?
A Node.js runner can dispatch the skill named in the bite and persist progress using ordinary control flow. This keeps model calls focused on implementation and judgment. Operating one worker locally first also lets the pilot measure interruption recovery and test cost before adding an always-on host.
