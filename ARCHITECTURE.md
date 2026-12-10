# Architecture decisions

## Bite 1.1 — Validate one approved bite

### Local Node.js CLI backed by Git

The `validate` command uses the Node.js standard library and the local Git executable. The operator supplies the repository, base revision, plan path, phase, bite, expected behavior, acceptance cases, and skill path as explicit arguments. The command checks required inputs before invoking Git and prints the resolved request as JSON so the operator can inspect the exact scope.

### Resolve the approval at a single commit

Resolve the base revision to a full commit ID, read the plan at that commit, and confirm that the selected skill path names a regular file there. This keeps the preview reproducible when the working tree has uncommitted edits. Validation uses read-only Git commands, so it can run before the factory creates run state, a branch, or a worktree.

### Keep target repository details in the request

Bite 1.1 supports plans with Markdown phase headings and checklist items identified by an exact bite ID. It requires exactly one matching item within the selected phase. The operator supplies both repository-relative paths so the same CLI can validate the local fixture and other repositories that use this plan format.

## Bite 1.2 — Persist the run record

### Derive the run ID from the approved bite identity

The ID is a SHA-256 digest of the resolved checkout path, base commit, plan path, phase, and bite. The record retains the entire validated approval. Repeating a start for the same identity reuses its record, and conflicting behavior, acceptance cases, or skill return an error. The checkout path is part of the identity because v1 prepares work in a specific local repository.

### Publish complete JSON records on the local filesystem

Store one versioned JSON record per run in the runner state directory. Write and flush a temporary file beside the final record, then publish it with a hard link that preserves any existing record. Readers open the final filename, so a process interrupted before publication leaves existing records readable and the interrupted start can be retried. This assumes a local filesystem with hard-link support.
