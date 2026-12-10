import { isDeepStrictEqual } from 'node:util';
import { git } from './git.js';
import { createDraft, findPullRequest, publishingTarget } from './github.js';
import { resolveInstructions } from './instructions.js';
import { readRun, saveRun } from './run-store.js';
import { checkoutChanges, fileHashes, isRunning } from './worktree.js';

function remoteHead(run, { remote }, branch) {
  return git(run.worktree, ['ls-remote', '--heads', remote, `refs/heads/${branch}`],
    `Could not inspect remote branch ${remote}/${branch}.`).trim().split(/\s+/)[0];
}

function verifyRemoteBase(run, target) {
  const head = remoteHead(run, target, target.base);
  if (!head) throw new Error(`Base branch ${target.remote}/${target.base} does not exist.`);
  if (head === run.approval.baseRevision) return;

  git(run.worktree, ['fetch', '--no-tags', '--no-write-fetch-head', target.remote, `refs/heads/${target.base}`],
    'Could not fetch the selected PR base.');
  git(run.worktree, ['merge-base', '--is-ancestor', run.approval.baseRevision, head],
    'The selected PR base must contain the approved base commit.');
}

function stageResult(run) {
  const build = run.evidence.findLast((item) => item.stage === 'build');
  if (build?.exitCode !== 0 || build.sourceRevision !== run.approval.baseRevision) {
    throw new Error('Publish requires passing build evidence for this run.');
  }
  const expected = [...new Set([...build.changedFiles, ...build.testFiles])].sort();
  const changes = checkoutChanges(run.worktree);
  if (!isDeepStrictEqual(changes.map((change) => change.path).sort(), expected)) {
    throw new Error('Worktree changes differ from the recorded build result. Inspect them before publishing.');
  }
  const qa = run.evidence.findLast((item) => item.stage === 'pre-build-qa');
  if (qa?.testFileHashes && !isDeepStrictEqual(fileHashes(run.worktree, build.testFiles), qa.testFileHashes)) {
    throw new Error('The acceptance test files changed after QA. Inspect them before publishing.');
  }

  git(run.worktree, ['--literal-pathspecs', 'add', '-A', '--', ...expected], 'Could not stage the recorded build changes.');
  const tree = git(run.worktree, ['write-tree'], 'Could not record the staged tree.').trim();
  if (run.publication.tree && run.publication.tree !== tree) {
    throw new Error('The staged changes differ from the publish attempt already reserved for this run.');
  }
  return tree;
}

function verifyCommit(run, revision) {
  const [tree, parent, ...message] = git(run.worktree, ['show', '-s', '--format=%T%n%P%n%B', revision],
    'Could not inspect the run commit.').trim().split(/\r?\n/);
  if (tree !== run.publication.tree || parent !== run.approval.baseRevision ||
      !message.includes(`Factory-Run: ${run.runId}`) ||
      (run.publication.revision && run.publication.revision !== revision) || checkoutChanges(run.worktree).length) {
    throw new Error('The run branch does not match the reserved publish commit. Inspect its worktree.');
  }
}

function pushCommit(run, target, revision) {
  const head = remoteHead(run, target, run.branch);
  if (head === revision) return;
  if (head) throw new Error('The remote run branch has a different revision. Inspect it before retrying.');
  git(run.worktree, ['push', target.remote, `refs/heads/${run.branch}:refs/heads/${run.branch}`], 'Could not push the run branch.');
}

function pullRequestRecord(pr, target, revision) {
  if (!pr) throw new Error('The draft PR is not visible yet. Repeat publish to reconcile it.');
  if (pr.baseRefName !== target.base || pr.headRefOid !== revision || pr.state !== 'OPEN' || !pr.isDraft) {
    throw new Error(`Existing PR #${pr.number} does not match the reserved draft, base branch, and head revision.`);
  }
  return { number: pr.number, url: pr.url, repository: target.repository, base: target.base, headRevision: revision };
}

function titleFor(run) {
  const title = /\*\*\S+\s+·\s+(.+?)\*\*/.exec(run.approval.planItem.text)?.[1] ?? run.approval.expectedBehavior;
  return `Bite ${run.approval.bite}: ${title}`.slice(0, 200);
}

function draftBody(run, target, revision) {
  const root = `https://github.com/${target.repository}`;
  const path = (value) => value.split('/').map(encodeURIComponent).join('/');
  const { approval } = run;
  const plan = `${root}/blob/${approval.baseRevision}/${path(approval.planPath)}#L${approval.planItem.line}`;
  const links = run.evidence.findLast((item) => item.stage === 'build').testFiles
    .map((file) => `- [${file}](${root}/blob/${revision}/${path(file)})`);
  const outcomes = run.evidence.filter((item) => item.stage === 'pre-build-qa' || item.stage === 'build')
    .map((item) => `- ${item.stage === 'build' ? 'Builder acceptance checks' : 'Pre-build QA baseline'} exited with status ${item.exitCode}.`);
  return [
    '## Approved work',
    `- [Phase ${approval.phase}, bite ${approval.bite}](${plan})`,
    `- ${approval.expectedBehavior}`,
    `- Factory run \`${run.runId}\``,
    `- Published commit [\`${revision}\`](${root}/commit/${revision})`,
    '',
    '## Verification evidence',
    ...outcomes,
    ...links,
    '',
    'Independent QA and review follow publication.',
    '',
  ].join('\n');
}

export function publishRun(stateDir, runId, { remote = 'origin', base }) {
  let run = readRun(stateDir, runId);
  if (run.publication && (run.publication.remote !== remote || run.publication.base !== base)) {
    throw new Error('Use the remote and base branch already reserved for this run.');
  }
  if (run.stage === 'draft-published') return run;
  if (run.stage !== 'built' && run.stage !== 'publishing') throw new Error('Publish requires a built run.');

  const previousAttempt = run.attempts.findLast((item) => item.stage === 'publish');
  if (previousAttempt?.status === 'running' && isRunning(previousAttempt.pid)) {
    throw new Error(`Run ${runId} is already publishing. Check status or retry when the current attempt exits.`);
  }

  resolveInstructions(stateDir, runId);
  const target = publishingTarget(run.worktree, remote, base);
  if (base === run.branch) throw new Error('Choose a PR base other than the run branch.');
  if (run.publication && run.publication.repository !== target.repository) {
    throw new Error('The configured GitHub repository changed after publication was reserved.');
  }
  if (run.stage === 'built' && checkoutChanges(run.worktree).some((change) => change.index !== ' ' && change.index !== '?')) {
    throw new Error('Publish requires an unstaged build result. Inspect the worktree index.');
  }

  const attempts = run.attempts.map((attempt) => attempt === previousAttempt && attempt.status === 'running'
    ? { ...attempt, status: 'interrupted' } : attempt);
  const attempt = { stage: 'publish', number: (previousAttempt?.number ?? 0) + 1, pid: process.pid };
  run = saveRun(stateDir, {
    ...run,
    stage: 'publishing',
    publication: run.publication ?? target,
    attempts: [...attempts, { ...attempt, status: 'running' }],
    blockedReason: null,
  });

  let pullRequest;
  try {
    let existing = findPullRequest(run, target);
    verifyRemoteBase(run, target);
    let revision = git(run.worktree, ['rev-parse', 'HEAD'], 'Could not read the run branch revision.').trim();
    if (revision === run.approval.baseRevision && !run.publication.revision) {
      const tree = stageResult(run);
      run = saveRun(stateDir, { ...run, publication: { ...run.publication, tree } });
      git(run.worktree, ['commit', '-m', titleFor(run), '-m', `Factory-Run: ${runId}`],
        'Could not commit the build result.');
      revision = git(run.worktree, ['rev-parse', 'HEAD'], 'Could not read the new run commit.').trim();
    }
    verifyCommit(run, revision);
    if (!run.publication.revision) run = saveRun(stateDir, { ...run, publication: { ...run.publication, revision } });

    if (existing) pullRequestRecord(existing, target, revision);
    pushCommit(run, target, revision);
    if (!existing) {
      try {
        createDraft(stateDir, run, target, titleFor(run), draftBody(run, target, revision));
      } catch (error) {
        existing = findPullRequest(run, target);
        if (!existing) throw error;
      }
      existing ??= findPullRequest(run, target);
    }
    pullRequest = pullRequestRecord(existing, target, revision);
  } catch (error) {
    saveRun(stateDir, { ...run, attempts: [...attempts, { ...attempt, status: 'failed', reason: error.message }], blockedReason: error.message });
    throw error;
  }

  return saveRun(stateDir, {
    ...run,
    stage: 'draft-published',
    pullRequest,
    attempts: [...attempts, { ...attempt, status: 'passed' }],
  });
}
