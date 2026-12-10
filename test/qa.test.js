import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

const testSource = `import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('completes a task', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'factory-qa-stub-data-'));
  const data = join(directory, 'tasks.json');
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const todo = (...args) => spawnSync(process.execPath, ['todo.mjs', '--data', data, ...args], { encoding: 'utf8' });
  assert.equal(todo('add', 'Buy milk').status, 0);
  const result = todo('complete', '1');
  assert.equal(result.status, 0, result.stderr);
});
`;

const completion = `    case 'complete': {
      const tasks = readTasks(values.data);
      const task = tasks.find(({ id }) => String(id) === args[0]);
      if (!task) throw new Error('Unknown task ID ' + args[0]);
      task.completed = true;
      saveTasks(values.data, tasks);
      break;
    }
`;

function stubProvider(directory, mode) {
  const path = process.platform === 'win32'
    ? join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    : join(directory, 'codex');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/usr/bin/env node
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const prompt = readFileSync(0, 'utf8');
assert.match(prompt, /Completing task 1 marks only that task/);
assert.match(prompt, /An unknown ID exits 1/);
assert.match(prompt, /Working on the to-do fixture/);
assert.match(prompt, /Add a to-do feature/);
assert.ok(process.argv.includes('workspace-write'));
const path = 'test/complete.test.mjs';
const command = 'node --test ' + path;
const emit = (item) => console.log(JSON.stringify({ type: 'item.completed', item }));
const message = (report) => emit({ type: 'agent_message', text: JSON.stringify(report) });
const runTests = () => {
  const result = spawnSync(process.execPath, ['--test', path], { encoding: 'utf8' });
  emit({ type: 'command_execution', command, exit_code: result.status, aggregated_output: result.stdout });
};
const mode = ${JSON.stringify(mode)};
if (prompt.startsWith('You are the builder')) {
  assert.match(prompt, /qaBaseline/);
  assert.ok(prompt.includes(command));
  if (mode === 'needs-decision') {
    message({ outcome: 'needs-decision', command: '', summary: 'A persistent store requires a choice.',
      question: 'Should tasks use the existing JSON file or a hosted database?' });
    process.exit(0);
  }
  const marker = ${JSON.stringify(join(directory, 'attempted'))};
  if (mode === 'always-unavailable' || (mode === 'retry-build' && !existsSync(marker))) {
    writeFileSync(marker, 'attempted');
    console.error('503 Service Unavailable');
    process.exit(1);
  }
  const todo = readFileSync('todo.mjs', 'utf8');
  writeFileSync('todo.mjs', todo.replace('    default:', ${JSON.stringify(completion)} + '    default:'));
  if (mode === 'rewrite-tests') appendFileSync(path, ${JSON.stringify('\n// Unexpected test change\n')});
  runTests();
  message({ outcome: 'implemented', command, summary: 'Implemented complete by task ID.', question: '' });
} else {
  mkdirSync('test', { recursive: true });
  writeFileSync(path, ${JSON.stringify(testSource)}, { flag: 'wx' });
  if (mode === 'modify-app') appendFileSync('todo.mjs', ${JSON.stringify('\n// Unexpected change\n')});
  if (mode !== 'no-execution') runTests();
  message({ outcome: 'expected-failure', testFiles: [path], command,
    summary: 'The CLI reports that complete is an unknown command.' });
}
`, { mode: 0o755 });
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...process.env, [pathKey]: `${directory}${delimiter}${process.env[pathKey] ?? ''}` };
}

function fixture(context, mode = 'expected-failure') {
  const scratch = mkdtempSync(join(tmpdir(), 'factory-qa-test-'));
  const repo = execFileSync(process.execPath, ['fixtures/create-repo.js', 'todo'], { cwd: root, encoding: 'utf8' }).trim();
  context.after(() => {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  });
  const state = join(scratch, 'state');
  const env = stubProvider(join(scratch, 'provider'), mode);
  const cli = (...args) => spawnSync(process.execPath, ['src/cli.js', ...args, '--state-dir', state], {
    cwd: root, env, encoding: 'utf8',
  });
  const start = cli('start', '--repo', repo, '--base', 'main', '--spec', 'bites/1.1.json', '--skill', 'feature');
  assert.equal(start.status, 0, start.stderr);
  return { cli, run: JSON.parse(start.stdout) };
}

test('pre-build QA saves generated tests and the recorded failing command', (context) => {
  const { cli, run } = fixture(context);
  const result = cli('qa', '--run', run.runId);
  assert.equal(result.status, 0, result.stderr);
  const checked = JSON.parse(result.stdout);
  assert.equal(checked.stage, 'acceptance-tests-prepared');
  assert.equal(checked.attempts.at(-1).status, 'passed');
  assert.equal(checked.evidence[0].sourceRevision, run.approval.baseRevision);
  assert.deepEqual(checked.evidence[0].testFiles, ['test/complete.test.mjs']);
  assert.equal(checked.evidence[0].exitCode, 1);
  assert.match(checked.evidence[0].output, /Unknown command "complete"/);
  assert.equal(readFileSync(join(run.worktree, 'test', 'complete.test.mjs'), 'utf8'), testSource);

  for (const command of ['status', 'qa']) {
    const repeat = cli(command, '--run', run.runId);
    assert.equal(repeat.status, 0, repeat.stderr);
    assert.deepEqual(JSON.parse(repeat.stdout), checked);
  }
});

test('pre-build QA blocks if the agent modifies the application', (context) => {
  const { cli, run } = fixture(context, 'modify-app');
  const result = cli('qa', '--run', run.runId);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /QA changed existing files or the index/);
  const saved = JSON.parse(cli('status', '--run', run.runId).stdout);
  assert.equal(saved.stage, 'prepared');
  assert.equal(saved.attempts.at(-1).status, 'failed');
  assert.match(saved.blockedReason, /QA changed existing files/);
  assert.match(readFileSync(join(run.worktree, 'todo.mjs'), 'utf8'), /Unexpected change/);
});

test('pre-build QA blocks when the report has no matching command evidence', (context) => {
  const { cli, run } = fixture(context, 'no-execution');
  const result = cli('qa', '--run', run.runId);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /test command that ran and captured a failing baseline/);
  const saved = JSON.parse(cli('status', '--run', run.runId).stdout);
  assert.equal(saved.stage, 'prepared');
  assert.deepEqual(saved.evidence, []);
  assert.equal(existsSync(join(run.worktree, 'test', 'complete.test.mjs')), true);
});

function prepareForBuild(context, mode) {
  const { cli, run } = fixture(context, mode);
  const result = cli('qa', '--run', run.runId);
  assert.equal(result.status, 0, result.stderr);
  return { cli, run: JSON.parse(result.stdout) };
}

test('builder preserves the QA tests and records their passing result', (context) => {
  const { cli, run } = prepareForBuild(context);
  const result = cli('build', '--run', run.runId);
  assert.equal(result.status, 0, result.stderr);
  const built = JSON.parse(result.stdout);
  assert.equal(built.stage, 'built');
  assert.deepEqual(built.evidence.at(-1).changedFiles, ['todo.mjs']);
  assert.equal(built.evidence.at(-1).exitCode, 0);
  assert.equal(readFileSync(join(run.worktree, 'test', 'complete.test.mjs'), 'utf8'), testSource);
  assert.match(readFileSync(join(run.worktree, 'todo.mjs'), 'utf8'), /case 'complete'/);
  assert.deepEqual(JSON.parse(cli('build', '--run', run.runId).stdout), built);
});

test('builder saves the question when the agent needs a scope decision', (context) => {
  const { cli, run } = prepareForBuild(context, 'needs-decision');
  const result = cli('build', '--run', run.runId);
  assert.equal(result.status, 1);
  const saved = JSON.parse(cli('status', '--run', run.runId).stdout);
  assert.equal(saved.stage, 'build-blocked');
  assert.equal(saved.decision, 'Should tasks use the existing JSON file or a hosted database?');
  assert.doesNotMatch(readFileSync(join(run.worktree, 'todo.mjs'), 'utf8'), /case 'complete'/);
});

test('builder blocks when the agent rewrites the acceptance tests', (context) => {
  const { cli, run } = prepareForBuild(context, 'rewrite-tests');
  const result = cli('build', '--run', run.runId);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /builder changed the approved QA acceptance tests/);
  const saved = JSON.parse(cli('status', '--run', run.runId).stdout);
  assert.equal(saved.stage, 'build-blocked');
  assert.equal(saved.evidence.at(-1).stage, 'pre-build-qa');
});

test('builder retries a transient outage once and records a successful second attempt', (context) => {
  const { cli, run } = prepareForBuild(context, 'retry-build');
  const result = cli('build', '--run', run.runId);
  assert.equal(result.status, 0, result.stderr);
  const saved = JSON.parse(result.stdout);
  assert.equal(saved.stage, 'built');
  assert.deepEqual(saved.attempts.filter((attempt) => attempt.stage === 'build').map((attempt) => attempt.status), ['failed', 'passed']);
});

test('builder stops after two transient failures', (context) => {
  const { cli, run } = prepareForBuild(context, 'always-unavailable');
  const result = cli('build', '--run', run.runId);
  assert.equal(result.status, 1);
  const saved = JSON.parse(cli('status', '--run', run.runId).stdout);
  assert.equal(saved.stage, 'build-blocked');
  assert.deepEqual(saved.attempts.filter((attempt) => attempt.stage === 'build').map((attempt) => attempt.status), ['failed', 'failed']);
  assert.match(saved.blockedReason, /503 Service Unavailable/);
});
