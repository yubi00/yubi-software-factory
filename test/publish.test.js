import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRun, saveRun } from '../src/run-store.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const githubFixture = new URL('../fixtures/publish/fake-github.mjs', import.meta.url).href;
const listCommand = "node todo.mjs --data \"$env:TEMP\\sample.json\" list";
const wrappedListCommand = "\"C:\\\\Windows\\\\powershell.exe\" -Command 'node todo.mjs --data \"$env:TEMP'\"\\\\sample.json\\\" list\"";

const missingCommand = 'node todo.mjs --data absent.json complete 99';
const comparisonCommand = 'git rev-parse HEAD; node compare.mjs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function setup(context, workflow = 'feature') {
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
  const skill = workflow === 'feature' ? 'feature' : 'workflows/selected.md';
  if (workflow !== 'feature') {
    mkdirSync(join(repo, 'workflows'));
    cpSync(join(root, 'templates', 'project', 'skills', workflow, 'SKILL.md'), join(repo, skill));
    git('-C', repo, 'add', '--', skill);
    git('-C', repo, 'commit', '-m', 'Select verification workflow');
  }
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
  const start = cli(['start', '--repo', repo, '--base', 'main', '--spec', 'bites/1.1.json', '--skill', skill]);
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
      output: 'Unknown command "complete".', summary: 'The approved completion command is missing.',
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
const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const { checks, acceptanceExitCode = 0, moveHeadTo, failurePathNotApplicable = '', comparison } =
  JSON.parse(process.env.FACTORY_VERIFY_RESULT);
const prompt = readFileSync(0, 'utf8');
const emit = (item) => console.log(JSON.stringify({ type: 'item.completed', item }));
if (prompt.startsWith('You are collecting the approved base')) {
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), comparison.baseRevision);
  emit({
    type: 'command_execution', command: ${JSON.stringify(comparisonCommand)},
    exit_code: 0, aggregated_output: comparison.baseRevision + '\\n' + comparison.baseline,
  });
  emit({ type: 'agent_message', text: JSON.stringify({
    outcome: 'captured', command: ${JSON.stringify(comparisonCommand)}, fixture: 'Two sample tasks.',
    metric: comparison.metric, direction: comparison.direction, summary: 'Captured the approved base.',
  }) });
  process.exit(0);
}
assert.match(prompt, /independent post-build QA agent/);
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
emit({
  type: 'command_execution', command: ${JSON.stringify(missingCommand)},
  exit_code: 1, aggregated_output: 'Task 99 not found.',
});
if (comparison) {
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), comparison.headRevision);
  emit({
    type: 'command_execution', command: ${JSON.stringify(comparisonCommand)},
    exit_code: 0, aggregated_output: (comparison.outputRevision ?? comparison.headRevision) + '\\n' + comparison.candidate,
  });
}
if (moveHeadTo) {
  const store = process.env.FACTORY_TEST_PR_STORE;
  const pr = JSON.parse(readFileSync(store, 'utf8'));
  writeFileSync(store, JSON.stringify({ ...pr, headRefOid: moveHeadTo }));
}
emit({ type: 'agent_message', text: JSON.stringify({
  outcome: 'passed', checks, failurePathNotApplicable, summary: 'Verified fixture entry point.',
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
    { command: listCommand, role: 'behavior', expectedExitCode: 0, expected: 'No tasks on initial list.', observed: 'Listed no tasks.' },
    { command: listCommand, role: 'behavior', expectedExitCode: 0, expected: 'One completed task.', observed: 'Listed task 1 as complete.' },
    { command: missingCommand, role: 'failure-path', expectedExitCode: 1, expected: 'Task 99 is missing.', observed: 'Reported the missing ID.' },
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

  const noFailurePath = cli(verify, [], provider(checks.slice(0, 2)));
  assert.equal(noFailurePath.status, 1);
  assert.match(noFailurePath.stderr, /failure-path check or a reason/);

  const draft = readFileSync(store, 'utf8');
  const moved = cli(verify, [], provider(checks, { moveHeadTo: run.approval.baseRevision }));
  assert.equal(moved.status, 1);
  assert.match(moved.stderr, /must be open at published commit/);
  assert.equal(readRun(state, run.runId).evidence.some((item) => item.stage === 'post-build-qa'), false);
  writeFileSync(store, draft);

  const legacy = readRun(state, run.runId);
  saveRun(state, { ...legacy, stage: 'qa-verified', evidence: [...legacy.evidence, {
    stage: 'post-build-qa', sourceRevision: published.pullRequest.headRevision, exitCode: 0,
  }] });
  const verified = cli(verify, [], provider(checks));
  assert.equal(verified.status, 0, verified.stderr);
  const completed = JSON.parse(verified.stdout);
  assert.equal(completed.stage, 'qa-verified');
  assert.equal(completed.evidence.at(-1).sourceRevision, published.pullRequest.headRevision);
  assert.equal(completed.evidence.at(-1).exitCode, 0);
  assert.deepEqual(completed.evidence.at(-1).checks.map((check) => check.output), ['No tasks.', '1 [x] Sample', 'Task 99 not found.']);
  assert.equal(completed.evidence.at(-1).skillEvidence.workflow, 'feature');
  assert.equal(completed.evidence.filter((item) => item.stage === 'post-build-qa').length, 2);
  assert.deepEqual(JSON.parse(cli(verify).stdout), completed);
  assert.deepEqual(JSON.parse(cli(publish).stdout), completed);

  writeFileSync(store, JSON.stringify({ ...JSON.parse(draft), headRefOid: run.approval.baseRevision }));
  const stale = cli(verify);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /must be open at published commit/);
});

test('debug verification saves the approved-base reproduction and passing regression', (context) => {
  const { cli, run, scratch } = setup(context, 'debug');
  const publish = cli(['publish', '--run', run.runId, '--base', 'main']);
  assert.equal(publish.status, 0, publish.stderr);
  const provider = verificationProvider(join(scratch, 'provider'));
  const checks = [{ command: listCommand, role: 'behavior', expectedExitCode: 0,
    expected: 'List tasks.', observed: 'Listed no tasks.' }];
  const result = cli(['verify', '--run', run.runId], [], provider(checks));
  assert.equal(result.status, 0, result.stderr);
  const evidence = JSON.parse(result.stdout).evidence.at(-1);
  assert.equal(evidence.skillEvidence.workflow, 'debug');
  assert.equal(evidence.skillEvidence.reproduction.sourceRevision, run.approval.baseRevision);
  assert.equal(evidence.skillEvidence.reproduction.exitCode, 1);
  assert.equal(evidence.exitCode, 0);
});

for (const [workflow, baseline, worse, improved, metric, direction] of [
  ['optimize', '12\n', '13\n', '8\n', 'duration in milliseconds', 'lower'],
  ['refactor', '1 [ ] Sample\n', '1 [x] Sample\n', '1 [ ] Sample\n', '', 'unchanged'],
]) {
  test(`${workflow} verification enforces comparable evidence on both revisions`, (context) => {
    const { cli, run, repo, scratch, state } = setup(context, workflow);
    const publish = cli(['publish', '--run', run.runId, '--base', 'main']);
    assert.equal(publish.status, 0, publish.stderr);
    const { headRevision } = JSON.parse(publish.stdout).pullRequest;
    const provider = verificationProvider(join(scratch, 'provider'));
    const checks = [
      { command: listCommand, role: 'behavior', expectedExitCode: 0, expected: 'List tasks.', observed: 'Listed no tasks.' },
      { command: comparisonCommand, role: 'comparison', expectedExitCode: 0, expected: 'Compare tasks.', observed: 'Comparison ran.' },
    ];
    const compare = (candidate, outputRevision) => cli(['verify', '--run', run.runId], [], provider(checks, {
      comparison: { baseRevision: run.approval.baseRevision, headRevision, baseline, candidate, metric, direction, outputRevision },
    }));
    const rejected = compare(worse);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, workflow === 'optimize' ? /did not improve/ : /output differs/);
    assert.equal(readRun(state, run.runId).stage, 'draft-published');

    const wrongCheckout = compare(improved, run.approval.baseRevision);
    assert.equal(wrongCheckout.status, 1);
    assert.match(wrongCheckout.stderr, /must record its checkout revision/);

    const accepted = compare(improved);
    assert.equal(accepted.status, 0, accepted.stderr);
    const evidence = JSON.parse(accepted.stdout).evidence.at(-1);
    assert.equal(evidence.sourceRevision, headRevision);
    assert.equal(evidence.skillEvidence.workflow, workflow);
    assert.equal(evidence.skillEvidence.baseline.sourceRevision, run.approval.baseRevision);
    assert.equal(evidence.skillEvidence.baseline.output, baseline);
    assert.equal(evidence.checks[1].output, `${headRevision}\n${improved}`);
    assert.equal(git('-C', repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length, 2);
  });
}
