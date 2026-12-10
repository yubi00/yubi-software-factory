import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { git } from './git.js';
import { readRun, reserveRun, saveRun } from './run-store.js';
import { readState, writeState } from './state-files.js';

export function assertAtBase(run) {
  const branch = git(run.worktree, ['symbolic-ref', 'HEAD'], 'Could not identify the worktree branch.').trim();
  const head = git(run.worktree, ['rev-parse', 'HEAD'], 'Could not identify the worktree revision.').trim();
  if (branch !== `refs/heads/${run.branch}` || head !== run.approval.baseRevision) {
    throw new Error('The worktree must be on the reserved branch at the approved base commit.');
  }
}

export function checkoutChanges(worktree) {
  return git(worktree, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'], 'Could not inspect worktree changes.')
    .split('\0').filter(Boolean).map((change) => ({ index: change[0], status: change[1], path: change.slice(3) }));
}

export function fileHashes(worktree, paths) {
  return paths.map((path) => {
    const file = join(worktree, path);
    if (!lstatSync(file).isFile()) throw new Error(`Expected a regular file in the worktree at "${path}".`);
    return { path, sha256: createHash('sha256').update(readFileSync(file)).digest('hex') };
  });
}

function registeredWorktree(repo, worktree) {
  const list = git(repo, ['worktree', 'list', '--porcelain', '-z'], 'Could not list Git worktrees.');
  for (const entry of list.split('\0\0')) {
    const [location, ...properties] = entry.split('\0');
    if (location.startsWith('worktree ') && relative(worktree, location.slice(9)) === '') return properties;
  }
  return undefined;
}

function prepareCheckout(record) {
  const { repo, baseRevision } = record.approval;
  const { branch, worktree } = record;
  const ref = `refs/heads/${branch}`;
  const registered = registeredWorktree(repo, worktree);
  if (registered) {
    if (!registered.includes(`branch ${ref}`) || !registered.includes(`HEAD ${baseRevision}`) || !existsSync(join(worktree, '.git'))) {
      throw new Error(`Registered worktree "${worktree}" does not match branch ${branch} at ${baseRevision}.`);
    }
    return;
  }

  if (existsSync(worktree)) throw new Error(`Worktree path "${worktree}" already exists outside Git's registration.`);
  const refs = git(repo, ['for-each-ref', '--format=%(refname)%00%(objectname)', ref], `Could not inspect branch ${branch}.`);
  const existing = refs.split('\n').map((entry) => entry.trimEnd().split('\0')).find(([name]) => name === ref);
  if (existing && existing[1] !== baseRevision) throw new Error(`Branch ${branch} has moved from the approved base ${baseRevision}.`);

  mkdirSync(dirname(worktree), { recursive: true });
  const add = ['-c', 'core.hooksPath=/dev/null', 'worktree', 'add'];
  const args = existing ? [...add, '--', worktree, branch] : [...add, '-b', branch, '--', worktree, baseRevision];
  git(repo, args, `Could not prepare worktree "${worktree}".`);
}

function runPreparation(stateDir, record, number) {
  const attempt = { stage: 'prepare', number, status: 'running' };
  const attempts = record.attempts.map((previous) =>
    previous.status === 'running' ? { ...previous, status: 'interrupted' } : previous);
  const reserved = saveRun(stateDir, {
    ...record,
    branch: `factory/${record.runId}`,
    worktree: join(stateDir, 'worktrees', record.runId),
    attempts: [...attempts, attempt],
    blockedReason: null,
  });
  try {
    prepareCheckout(reserved);
  } catch (error) {
    saveRun(stateDir, { ...reserved, attempts: [...attempts, { ...attempt, status: 'failed' }], blockedReason: error.message });
    throw error;
  }
  return saveRun(stateDir, { ...reserved, stage: 'prepared', attempts: [...attempts, { ...attempt, status: 'passed' }] });
}

export function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    if (error.code === 'EPERM') return true;
    throw error;
  }
}

export async function startRun(stateDir, approval) {
  const stateLocation = relative(approval.repo, stateDir);
  if (stateLocation === '' || (!isAbsolute(stateLocation) && stateLocation !== '..' && !stateLocation.startsWith(`..${sep}`))) {
    throw new Error('Choose a factory state directory outside the target checkout.');
  }

  const { runId } = reserveRun(stateDir, approval);
  const deadline = performance.now() + 10_000;
  for (let number = 1; ; ) {
    const record = readRun(stateDir, runId);
    if (record.stage !== 'validated') return record;

    // Each attempt has one immutable owner. A retry advances past exited processes without deleting a live claim.
    const claim = join(stateDir, 'preparations', runId, `${number}.json`);
    if (!existsSync(claim) && writeState(claim, { pid: process.pid })) return runPreparation(stateDir, record, number);
    if (!isRunning(readState(claim).pid)) {
      number += 1;
      continue;
    }
    if (performance.now() >= deadline) throw new Error(`Run ${runId} is still preparing. Retry start or check status.`);
    await delay(50);
  }
}
