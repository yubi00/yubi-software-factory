import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRun, saveRun } from '../src/run-store.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const githubFixture = new URL('../fixtures/publish/fake-github.mjs', import.meta.url).href;

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function setup(context) {
  const scratch = mkdtempSync(join(tmpdir(), 'factory-publish-test-'));
  const repo = execFileSync(process.execPath, ['fixtures/create-repo.js', 'todo'], { cwd: root, encoding: 'utf8' }).trim();
  context.after(() => {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  const state = join(scratch, 'state');
  const remote = join(scratch, 'remote.git');
  const store = join(scratch, 'github-pr.json');
  git('init', '--quiet', '--bare', '--initial-branch=main', remote);
  git('-C', repo, 'config', 'user.name', 'Factory Fixture');
  git('-C', repo, 'config', 'user.email', 'fixture@example.invalid');
  const gitHubUrl = 'https://github.com/factory-fixtures/todo.git';
  git('-C', repo, 'remote', 'add', 'origin', gitHubUrl);
  git('-C', repo, 'config', `url.${pathToFileURL(remote).href}.insteadOf`, gitHubUrl);
  git('-C', repo, 'push', 'origin', 'main');

  const cli = (args, preload = []) => spawnSync(process.execPath,
    ['--import', githubFixture, ...preload, 'src/cli.js', ...args, '--state-dir', state], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, FACTORY_TEST_GIT_REMOTE: remote, FACTORY_TEST_PR_STORE: store },
    });
  const start = cli(['start', '--repo', repo, '--base', 'main', '--spec', 'bites/1.1.json', '--skill', 'feature']);
  assert.equal(start.status, 0, start.stderr);
  const run = readRun(state, JSON.parse(start.stdout).runId);
  appendFileSync(join(run.worktree, 'todo.mjs'), '\n// Built fixture change\n');
  mkdirSync(join(run.worktree, 'test'));
  writeFileSync(join(run.worktree, 'test', 'complete.test.mjs'), '// Acceptance test fixture\n');
  saveRun(state, {
    ...run,
    stage: 'built',
    evidence: [{ stage: 'pre-build-qa', exitCode: 1 }, {
      stage: 'build', sourceRevision: run.approval.baseRevision, exitCode: 0,
      changedFiles: ['todo.mjs'], testFiles: ['test/complete.test.mjs'],
    }],
  });
  return { cli, run, repo, remote, state, store };
}

test('publish recovers a draft created before the PR number was saved', (context) => {
  const { cli, run, repo, remote, state, store } = setup(context);
  const args = ['publish', '--run', run.runId, '--base', 'main'];
  const stopBeforeSaving = encodeURIComponent(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const link = fs.linkSync;
    fs.linkSync = (source, destination) => {
      if (JSON.parse(fs.readFileSync(source, 'utf8')).stage === 'draft-published') process.exit(73);
      link(source, destination);
    };
    syncBuiltinESMExports();
  `);
  const interrupted = cli(args, ['--import', `data:text/javascript,${stopBeforeSaving}`]);
  assert.equal(interrupted.status, 73, interrupted.stderr);
  const partial = readRun(state, run.runId);
  const draft = JSON.parse(readFileSync(store, 'utf8'));
  assert.equal(partial.stage, 'publishing');
  assert.equal(partial.pullRequest, null);
  assert.equal(partial.publication.revision, draft.headRefOid);
  assert.equal(draft.isDraft, true);
  assert.match(draft.body, /Phase 1, bite 1\.1/);
  assert.match(draft.body, /DEV_PLAN\.md#L5/);
  assert.match(draft.body, /test\/complete\.test\.mjs/);
  assert.match(draft.body, /Builder acceptance checks exited with status 0/);

  const retried = cli(args);
  assert.equal(retried.status, 0, retried.stderr);
  const published = JSON.parse(retried.stdout);
  assert.equal(published.stage, 'draft-published');
  assert.equal(published.pullRequest.number, draft.number);
  assert.equal(published.pullRequest.headRevision, draft.headRefOid);
  assert.deepEqual(published.attempts.slice(-2).map((attempt) => attempt.status), ['interrupted', 'passed']);
  assert.equal(git('--git-dir', remote, 'rev-list', '--count', `main..${run.branch}`), '1');
  assert.equal(git('-C', repo, 'status', '--porcelain=v1', '--branch'), '## main');
  assert.deepEqual(JSON.parse(cli(args).stdout), published);
});

test('publish protects a remote branch with a different revision', (context) => {
  const { cli, run, remote, store } = setup(context);
  git('--git-dir', remote, 'update-ref', `refs/heads/${run.branch}`, run.approval.baseRevision);
  const result = cli(['publish', '--run', run.runId, '--base', 'main']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /remote run branch has a different revision/);
  assert.equal(git('--git-dir', remote, 'rev-parse', `refs/heads/${run.branch}`), run.approval.baseRevision);
  assert.equal(existsSync(store), false);
});
