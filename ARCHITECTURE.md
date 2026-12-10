# Architecture decisions

## Bite 1.1 — Validate one approved bite

### Local Node.js CLI backed by Git

The `validate` command uses the Node.js standard library and the local Git executable. The operator supplies the repository, base revision, plan path, phase, bite, expected behavior, acceptance cases, and skill path as explicit arguments. The command checks required inputs before invoking Git and prints the resolved request as JSON so the operator can inspect the exact scope.

### Resolve the approval at a single commit

Resolve the base revision to a full commit ID, read the plan at that commit, and confirm that the selected skill path names a regular file there. This keeps the preview reproducible when the working tree has uncommitted edits. Validation uses read-only Git commands, so it can run before the factory creates run state, a branch, or a worktree.

### Keep target repository details in the request

Bite 1.1 supports plans with Markdown phase headings and checklist items identified by an exact bite ID. It requires exactly one matching item within the selected phase. The operator supplies both repository-relative paths so the same CLI can validate the local fixture and other repositories that use this plan format.
