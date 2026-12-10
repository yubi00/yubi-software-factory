import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './git.js';

function githubRepository(url) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(url);
  if (!match) throw new Error('Configure the publish remote with a GitHub repository URL.');
  return match[1].toLowerCase();
}

export function publishingTarget(worktree, remote, base) {
  if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(remote)) throw new Error('Provide a Git remote name.');
  if (base.startsWith('-')) throw new Error('Provide a valid base branch name.');
  git(worktree, ['check-ref-format', `refs/heads/${base}`], 'Provide a valid base branch name.');

  const escapedName = remote.replaceAll('.', '\\.');
  const entries = git(worktree, ['config', '--get-regexp', `^remote\\.${escapedName}\\.(url|pushurl)$`],
    `Configure Git remote "${remote}" before publishing.`).trim().split(/\r?\n/);
  if (entries.filter((line) => line.startsWith(`remote.${remote}.url `)).length !== 1 || entries.length > 2) {
    throw new Error('Publish requires one fetch URL and at most one push URL for the remote.');
  }
  const repositories = new Set(entries.map((line) => githubRepository(line.slice(line.indexOf(' ') + 1))));
  if (repositories.size !== 1) throw new Error('Use the same GitHub repository for the fetch and push URLs.');
  return { remote, base, repository: [...repositories][0] };
}

function gh(worktree, args, message) {
  try {
    return execFileSync('gh', args, {
      cwd: worktree,
      encoding: 'utf8',
      env: { ...process.env, GH_PROMPT_DISABLED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
      windowsHide: true,
    }).trim();
  } catch (error) {
    const detail = error.code === 'ENOENT' ? 'Install and sign in to the GitHub CLI.' : error.stderr?.trim() || error.message;
    throw new Error(`${message}\n${detail}`, { cause: error });
  }
}

export function findPullRequest(run, target) {
  const result = gh(run.worktree, ['pr', 'list', '--repo', target.repository, '--state', 'all', '--head', run.branch,
    '--json', 'number,url,headRefName,headRefOid,baseRefName,isDraft,state,isCrossRepository'],
  'Could not look up pull requests. Check GitHub CLI authentication and repository access.');

  const matches = JSON.parse(result).filter((pr) => !pr.isCrossRepository && pr.headRefName === run.branch);
  if (matches.length > 1) throw new Error('Multiple pull requests already use the run branch. Inspect them before retrying.');
  return matches[0];
}

export function createDraft(stateDir, run, target, title, body) {
  mkdirSync(stateDir, { recursive: true });
  const directory = mkdtempSync(join(stateDir, 'pr-body-'));
  const path = join(directory, 'body.md');
  try {
    writeFileSync(path, body, 'utf8');
    gh(run.worktree, ['pr', 'create', '--draft', '--repo', target.repository, '--base', target.base,
      '--head', run.branch, '--title', title, '--body-file', path], 'Could not create the draft pull request.');
  } finally {
    rmSync(path, { force: true });
    rmdirSync(directory);
  }
}
