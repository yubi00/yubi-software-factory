import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = execFileSync(process.execPath, ['fixtures/create-repo.js'], { cwd: root, encoding: 'utf8' }).trim();
const stateRoot = mkdtempSync(join(tmpdir(), 'factory-state-test-'));
after(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(stateRoot, { recursive: true, force: true });
});

function cli(args, nodeArgs = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, 'src/cli.js', ...args], { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

function startArgs(stateDir, { bite = '1.1', behavior = 'Print a greeting.' } = {}) {
  return ['start', '--state-dir', stateDir, '--repo', repo, '--base', 'main', '--plan', 'DEV_PLAN.md',
    '--phase', '1', '--bite', bite, '--expected-behavior', behavior, '--acceptance-case', 'Handle a supplied name.',
    '--skill', 'skills/feature/SKILL.md'];
}

function json(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('a fresh CLI process reads the complete record and an identical start reuses it', () => {
  const stateDir = join(stateRoot, 'restart');
  const start = startArgs(stateDir);
  const record = json(cli(start));
  assert.match(record.runId, /^[a-f0-9]{64}$/);
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.approval.bite, '1.1');
  assert.match(record.approval.baseRevision, /^[a-f0-9]{40,64}$/);
  assert.equal(record.stage, 'validated');
  assert.equal(record.branch, null);
  assert.equal(record.worktree, null);
  assert.deepEqual(record.attempts, []);
  assert.deepEqual(record.evidence, []);
  assert.equal(record.pullRequest, null);
  assert.equal(record.blockedReason, null);

  const status = ['status', '--state-dir', stateDir, '--run', record.runId];
  assert.deepEqual(json(cli(status)), record);
  assert.deepEqual(json(cli(start)), record);
  assert.deepEqual(readdirSync(join(stateDir, 'runs')), [`${record.runId}.json`]);

  const changed = cli(startArgs(stateDir, { behavior: 'Print a different greeting.' }));
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /already exists with different approval details/);
  assert.deepEqual(json(cli(status)), record);
});

test('a process interrupted before publication leaves existing records readable and can retry', () => {
  const stateDir = join(stateRoot, 'interruption');
  const existing = json(cli(startArgs(stateDir)));
  const pendingApproval = startArgs(stateDir, { bite: '1.10', behavior: 'Print a farewell.' });
  const stopBeforeLink = encodeURIComponent(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    fs.linkSync = () => process.exit(73);
    syncBuiltinESMExports();
  `);
  assert.equal(cli(pendingApproval, ['--import', `data:text/javascript,${stopBeforeLink}`]).status, 73);

  const runs = join(stateDir, 'runs');
  const pendingFiles = readdirSync(runs).filter((name) => name.endsWith('.tmp'));
  assert.equal(pendingFiles.length, 1);
  const pending = JSON.parse(readFileSync(join(runs, pendingFiles[0]), 'utf8'));
  assert.equal(pending.approval.bite, '1.10');
  assert.equal(existsSync(join(runs, `${pending.runId}.json`)), false);
  assert.deepEqual(json(cli(['status', '--state-dir', stateDir, '--run', existing.runId])), existing);
  assert.equal(json(cli(pendingApproval)).runId, pending.runId);
});

test('invalid approvals and unknown status lookups leave the state directory untouched', () => {
  const stateDir = join(stateRoot, 'invalid');
  const invalid = cli(startArgs(stateDir, { bite: '99' }));
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Bite "99" was not found/);

  const missing = cli(['status', '--state-dir', stateDir, '--run', '0'.repeat(64)]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /was not found/);
  assert.equal(existsSync(stateDir), false);
});
