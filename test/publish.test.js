import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRun, saveRun } from '../src/run-store.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const githubFixture = new URL('../fixtures/publish/fake-github.mjs', import.meta.url).href;
const listCommand = "node todo.mjs --data \"$env:TEMP\\sample.json\" list";
const wrappedListCommand = "\"C:\\\\Windows\\\\powershell.exe\" -Command 'node todo.mjs --data \"$env:TEMP'\"\\\\sample.json\\\" list\"";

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

  const cli = (args, preload = [], env = {}) => spawnSync(process.execPath,
    ['--import', githubFixture, ...preload, 'src/cli.js', ...args, '--state-dir', state], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...env, FACTORY_TEST_GIT_REMOTE: remote, FACTORY_TEST_PR_STORE: store },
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
    evidence: [{
      stage: 'pre-build-qa', sourceRevision: run.approval.baseRevision, exitCode: 1,
      testFiles: ['test/complete.test.mjs'], testCommand: 'node test/complete.test.mjs',
    }, {
      stage: 'build', sourceRevision: run.approval.baseRevision, exitCode: 0,
      changedFiles: ['todo.mjs'], testFiles: ['test/complete.test.mjs'],
    }],
  });
  return { cli, run, repo, remote, scratch, state, store };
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

function verificationProvider(directory) {
  const path = process.platform === 'win32'
    ? join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    : join(directory, 'codex');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/usr/bin/env node
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { checks, acceptanceExitCode = 0, moveHeadTo } = JSON.parse(process.env.FACTORY_VERIFY_RESULT);
assert.match(readFileSync(0, 'utf8'), /independent post-build QA agent/);
const emit = (item) => console.log(JSON.stringify({ type: 'item.completed', item }));
emit({
  type: 'command_execution', command: 'node test/complete.test.mjs',
  exit_code: acceptanceExitCode, aggregated_output: 'Fixture acceptance result',
});
emit({
  type: 'command_execution', command: ${JSON.stringify(wrappedListCommand)},
  exit_code: 0, aggregated_output: 'No tasks.',
});
emit({
  type: 'command_execution', command: ${JSON.stringify(wrappedListCommand)},
  exit_code: 0, aggregated_output: '1 [x] Sample',
});
if (moveHeadTo) {
  const store = process.env.FACTORY_TEST_PR_STORE;
  const pr = JSON.parse(readFileSync(store, 'utf8'));
  writeFileSync(store, JSON.stringify({ ...pr, headRefOid: moveHeadTo }));
}
emit({ type: 'agent_message', text: JSON.stringify({
  outcome: 'passed', checks, summary: 'Verified fixture entry point.',
}) });
`, { mode: 0o755 });
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  return (checks, options = {}) => ({
    [pathKey]: `${directory}${delimiter}${process.env[pathKey] ?? ''}`,
    FACTORY_VERIFY_RESULT: JSON.stringify({ checks, ...options }),
  });
}

test('verify requires recorded acceptance and entry point checks for the unchanged draft head', (context) => {
  const { cli, run, scratch, state, store } = setup(context);
  const publish = ['publish', '--run', run.runId, '--base', 'main'];
  const result = cli(publish);
  assert.equal(result.status, 0, result.stderr);
  const published = JSON.parse(result.stdout);
  const verify = ['verify', '--run', run.runId];
  const checks = [
    { command: listCommand, expectedExitCode: 0, expected: 'No tasks on initial list.', observed: 'Listed no tasks.' },
    { command: listCommand, expectedExitCode: 0, expected: 'One completed task.', observed: 'Listed task 1 as complete.' },
  ];
  const provider = verificationProvider(join(scratch, 'provider'));

  const failed = cli(verify, [], provider(checks, { acceptanceExitCode: 1 }));
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /acceptance suite exited 1/);
  const failedRun = readRun(state, run.runId);
  assert.equal(failedRun.stage, 'draft-published');
  assert.equal(failedRun.attempts.at(-1).status, 'failed');
  assert.equal(JSON.parse(readFileSync(failedRun.attempts.at(-1).reportPath, 'utf8')).commands[0].exit_code, 1);

  const noDirectCheck = cli(verify, [], provider([{ ...checks[0], command: 'node test/complete.test.mjs' }]));
  assert.equal(noDirectCheck.status, 1);
  assert.match(noDirectCheck.stderr, /direct entry point exercise/);

  const draft = readFileSync(store, 'utf8');
  const moved = cli(verify, [], provider(checks, { moveHeadTo: run.approval.baseRevision }));
  assert.equal(moved.status, 1);
  assert.match(moved.stderr, /must be open at published commit/);
  assert.equal(readRun(state, run.runId).evidence.some((item) => item.stage === 'post-build-qa'), false);
  writeFileSync(store, draft);

  const verified = cli(verify, [], provider(checks));
  assert.equal(verified.status, 0, verified.stderr);
  const completed = JSON.parse(verified.stdout);
  assert.equal(completed.stage, 'qa-verified');
  assert.equal(completed.evidence.at(-1).sourceRevision, published.pullRequest.headRevision);
  assert.equal(completed.evidence.at(-1).exitCode, 0);
  assert.deepEqual(completed.evidence.at(-1).checks.map((check) => check.output), ['No tasks.', '1 [x] Sample']);
  assert.deepEqual(JSON.parse(cli(verify).stdout), completed);
  assert.deepEqual(JSON.parse(cli(publish).stdout), completed);

  writeFileSync(store, JSON.stringify({ ...JSON.parse(draft), headRefOid: run.approval.baseRevision }));
  const stale = cli(verify);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /must be open at published commit/);
});
