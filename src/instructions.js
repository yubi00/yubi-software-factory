import { relative } from 'node:path';
import { git } from './git.js';
import { readCommittedFile } from './repository-files.js';
import { readRun } from './run-store.js';

export function resolveInstructions(stateDir, runId) {
  const run = readRun(stateDir, runId);
  const { branch, worktree, approval } = run;
  if (run.stage === 'validated' || !worktree || !branch) throw new Error(`Run ${runId} has no prepared checkout. Retry start.`);

  const location = git(worktree, ['rev-parse', '--show-toplevel'], `Could not open the worktree for run ${runId}.`).replace(/\r?\n$/, '');
  const currentBranch = git(worktree, ['symbolic-ref', 'HEAD'], `Could not identify the branch for run ${runId}.`).trim();
  if (relative(worktree, location) !== '' || currentBranch !== `refs/heads/${branch}`) {
    throw new Error(`Checkout "${worktree}" does not match the worktree and branch reserved for run ${runId}.`);
  }

  const sourceRevision = approval.baseRevision;
  const instructionsPath = 'AGENTS.md';
  return {
    runId,
    worktree,
    sourceRevision,
    instructions: {
      path: instructionsPath,
      contents: readCommittedFile(worktree, sourceRevision, instructionsPath, 'repository instructions'),
    },
    skill: {
      path: approval.skill,
      contents: readCommittedFile(worktree, sourceRevision, approval.skill, 'skill'),
    },
  };
}
