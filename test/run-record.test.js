import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const stateRoot = mkdtempSync(join(tmpdir(), 'factory-state-test-'));
after(() => rmSync(stateRoot, { recursive: true, force: true }));

function fixture(context, name = 'approved-bite') {
  const repo = execFileSync(process.execPath, ['fixtures/create-repo.js', name], { cwd: root, encoding: 'utf8' }).trim();
  context.after(() => rmSync(repo, { recursive: true, force: true }));
  return repo;
}

function commitFixture(repo, message) {
  execFileSync('git', ['-C', repo, '-c', 'user.name=Fixture Test', '-c', 'user.email=fixture@example.invalid',
    '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '--no-gpg-sign', '-m', message]);
}

function cli(args, nodeArgs = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, 'src/cli.js', ...args], { cwd: root, encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

function startArgs(stateDir, repo, {
  bite = '1.1', behavior = 'Print a greeting.', acceptanceCase = 'Handle a supplied name.', skill = 'skills/feature/SKILL.md',
} = {}) {
  return ['start', '--state-dir', stateDir, '--repo', repo, '--base', 'main', '--plan', 'DEV_PLAN.md',
    '--phase', '1', '--bite', bite, '--expected-behavior', behavior, '--acceptance-case', acceptanceCase,
    '--skill', skill];
}

function json(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('a fresh CLI process reads the complete record and an identical start reuses it', (context) => {
  const repo = fixture(context);
  const stateDir = join(stateRoot, 'restart');
  const start = startArgs(stateDir, repo);
  const record = json(cli(start));
  assert.match(record.runId, /^[a-f0-9]{64}$/);
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.approval.bite, '1.1');
  assert.match(record.approval.baseRevision, /^[a-f0-9]{40,64}$/);
  assert.equal(record.stage, 'prepared');
  assert.equal(record.branch, `factory/${record.runId}`);
  assert.equal(record.worktree, join(stateDir, 'worktrees', record.runId));
  assert.deepEqual(record.attempts, [{ stage: 'prepare', number: 1, status: 'passed' }]);
  assert.deepEqual(record.evidence, []);
  assert.equal(record.pullRequest, null);
  assert.equal(record.blockedReason, null);

  const status = ['status', '--state-dir', stateDir, '--run', record.runId];
  assert.deepEqual(json(cli(status)), record);
  assert.deepEqual(json(cli(start)), record);
  assert.deepEqual(readdirSync(join(stateDir, 'runs')), [`${record.runId}.json`]);

  const changed = cli(startArgs(stateDir, repo, { behavior: 'Print a different greeting.' }));
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /already exists with different approval details/);
  assert.deepEqual(json(cli(status)), record);
});

test('an interruption after Git creates the worktree leaves a readable record and resumes the same worktree', (context) => {
  const repo = fixture(context);
  const stateDir = join(stateRoot, 'interruption');
  const start = startArgs(stateDir, repo);
  const stopBeforePublication = encodeURIComponent(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const link = fs.linkSync;
    fs.linkSync = (source, destination) => {
      if (JSON.parse(fs.readFileSync(source, 'utf8')).stage === 'prepared') process.exit(73);
      link(source, destination);
    };
    syncBuiltinESMExports();
  `);
  assert.equal(cli(start, ['--import', `data:text/javascript,${stopBeforePublication}`]).status, 73);

  const [recordFile] = readdirSync(join(stateDir, 'runs'));
  const snapshots = join(stateDir, 'snapshots', recordFile.replace(/\.json$/, ''));
  const pendingFiles = readdirSync(snapshots).filter((name) => name.endsWith('.tmp'));
  assert.equal(pendingFiles.length, 1);
  const pending = JSON.parse(readFileSync(join(snapshots, pendingFiles[0]), 'utf8'));
  assert.equal(pending.stage, 'prepared');
  const saved = json(cli(['status', '--state-dir', stateDir, '--run', pending.runId]));
  assert.equal(saved.stage, 'validated');
  assert.equal(saved.attempts[0].status, 'running');
  const resumed = json(cli(start));
  assert.equal(resumed.runId, pending.runId);
  assert.equal(resumed.worktree, pending.worktree);
  assert.equal(resumed.branch, pending.branch);
  assert.equal(resumed.stage, 'prepared');
  assert.deepEqual(resumed.attempts.map(({ status }) => status), ['interrupted', 'passed']);
});

test('record updates work when Windows denies replacing an existing file', (context) => {
  const repo = fixture(context);
  const stateDir = join(stateRoot, 'rename-denied');
  const denyRename = encodeURIComponent(`
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    fs.renameSync = () => {
      throw Object.assign(new Error('Simulated Windows sharing error'), { code: 'EPERM' });
    };
    syncBuiltinESMExports();
  `);
  const record = json(cli(startArgs(stateDir, repo), ['--import', `data:text/javascript,${denyRename}`]));
  assert.equal(record.stage, 'prepared');
  assert.deepEqual(json(cli(['status', '--state-dir', stateDir, '--run', record.runId])), record);
  assert.deepEqual(readdirSync(join(stateDir, 'runs')), [`${record.runId}.json`]);
});

test('invalid approvals and unknown status lookups leave the state directory untouched', (context) => {
  const repo = fixture(context);
  const stateDir = join(stateRoot, 'invalid');
  const invalid = cli(startArgs(stateDir, repo, { bite: '99' }));
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Bite "99" was not found/);

  const missing = cli(['status', '--state-dir', stateDir, '--run', '0'.repeat(64)]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /was not found/);
  assert.equal(existsSync(stateDir), false);
});

test('simultaneous starts converge on one branch and worktree and a second bite reports busy', async (context) => {
  const repo = fixture(context);
  const stateDir = join(stateRoot, 'concurrent starts');
  const localPlan = join(repo, 'DEV_PLAN.md');
  writeFileSync(localPlan, '# Local edits\n');
  const git = (checkout, ...args) => execFileSync('git', ['--no-optional-locks', '-C', checkout, ...args], { encoding: 'utf8' });
  const before = git(repo, 'status', '--porcelain=v1', '--branch');

  const start = ['src/cli.js', ...startArgs(stateDir, repo)];
  const runCLI = promisify(execFile);
  const [first, second] = await Promise.all([
    runCLI(process.execPath, start, { cwd: root }),
    runCLI(process.execPath, start, { cwd: root }),
  ]);
  const record = JSON.parse(first.stdout);
  assert.deepEqual(JSON.parse(second.stdout), record);
  assert.equal(git(record.worktree, 'rev-parse', 'HEAD').trim(), record.approval.baseRevision);
  assert.equal(git(repo, 'branch', '--list', 'factory/*', '--format=%(refname:short)').trim(), record.branch);
  assert.equal(git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length, 2);

  const other = cli(startArgs(stateDir, repo, { bite: '1.10' }));
  assert.equal(other.status, 1);
  assert.match(other.stderr, new RegExp(`busy with active run ${record.runId}`));
  assert.deepEqual(readdirSync(join(stateDir, 'runs')), [`${record.runId}.json`]);
  assert.equal(git(repo, 'status', '--porcelain=v1', '--branch'), before);
  assert.equal(readFileSync(localPlan, 'utf8'), '# Local edits\n');
});

for (const skill of ['feature', 'debug', 'optimize', 'refactor']) {
  test(`loads the committed target instructions and ${skill} skill from the run checkout`, (context) => {
    const repo = fixture(context);
    const stateDir = join(stateRoot, `instructions-${skill}`);
    const path = `skills/${skill}/SKILL.md`;
    writeFileSync(join(repo, 'AGENTS.md'), '# Uncommitted developer instructions\n');
    const run = json(cli(startArgs(stateDir, repo, { skill })));
    writeFileSync(join(run.worktree, path), '# Uncommitted skill in the worktree\n');

    const result = json(cli(['instructions', '--state-dir', stateDir, '--run', run.runId]));
    assert.equal(result.runId, run.runId);
    assert.equal(result.worktree, run.worktree);
    assert.equal(result.sourceRevision, run.approval.baseRevision);
    assert.equal(result.instructions.path, 'AGENTS.md');
    assert.match(result.instructions.contents, /^# Working on the greeting fixture/);
    assert.equal(result.skill.path, path);
    assert.match(result.skill.contents, new RegExp(`^---\\r?\\nname: ${skill}\\r?\\n`));
  });
}

test('a missing named skill reports its resolved path before reserving a run', (context) => {
  const repo = fixture(context);
  const stateDir = join(stateRoot, 'missing-skill');
  const path = 'skills/debug/SKILL.md';
  execFileSync('git', ['-C', repo, 'rm', '--', path]);
  commitFixture(repo, 'Remove the debug skill');

  const result = cli(startArgs(stateDir, repo, { skill: 'debug' }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /The skill "skills\/debug\/SKILL\.md" is missing/);
  assert.equal(existsSync(stateDir), false);
});

test('the to-do fixture persists tasks and prepares the incomplete feature as a factory run', (context) => {
  const repo = fixture(context, 'todo');
  const data = join(stateRoot, 'todo-data.json');
  const todo = (...args) => execFileSync(process.execPath, [join(repo, 'todo.mjs'), '--data', data, ...args], { encoding: 'utf8' });
  assert.equal(todo('add', 'Buy milk').trim(), 'Added task 1');
  assert.equal(todo('list').trim(), '1 [ ] Buy milk');

  const stateDir = join(stateRoot, 'todo-run');
  const specPath = 'bites/1.1.json';
  const specArgs = ['--repo', repo, '--base', 'main', '--spec', specPath, '--skill', 'feature'];
  const localSpec = join(repo, specPath);
  const spec = JSON.parse(readFileSync(localSpec, 'utf8'));
  writeFileSync(localSpec, 'Uncommitted change');

  const preview = json(cli(['validate', ...specArgs]));
  assert.equal(preview.expectedBehavior, spec.expectedBehavior);
  assert.deepEqual(preview.acceptanceCases, spec.acceptanceCases);

  const run = json(cli(['start', ...specArgs, '--state-dir', stateDir]));
  assert.equal(run.stage, 'prepared');
  assert.deepEqual(run.approval, preview);
  assert.match(run.approval.planItem.text, /1\.1 · Complete a task/);
  assert.equal(existsSync(join(run.worktree, 'todo.mjs')), true);
  assert.equal(readFileSync(localSpec, 'utf8'), 'Uncommitted change');

  const sameRun = json(cli(['start', '--repo', repo, '--base', 'main', '--skill', 'feature', '--state-dir', stateDir,
    '--plan', spec.plan, '--phase', spec.phase, '--bite', spec.bite, '--expected-behavior', spec.expectedBehavior,
    ...spec.acceptanceCases.flatMap((acceptanceCase) => ['--acceptance-case', acceptanceCase])]));
  assert.deepEqual(sameRun, run);

  const instructions = json(cli(['instructions', '--state-dir', stateDir, '--run', run.runId]));
  assert.equal(instructions.sourceRevision, run.approval.baseRevision);
  assert.match(instructions.instructions.contents, /Working on the to-do fixture/);
  assert.match(instructions.skill.contents, /Add a to-do feature/);
});

test('start rejects conflicting or incomplete spec inputs before creating state', (context) => {
  const repo = fixture(context, 'todo');
  const stateDir = join(stateRoot, 'bad-spec');
  const specPath = 'bites/1.1.json';
  const start = ['start', '--state-dir', stateDir, '--repo', repo, '--base', 'main', '--spec', specPath];

  const missingSkill = cli(start);
  assert.equal(missingSkill.status, 1);
  assert.match(missingSkill.stderr, /Missing or blank required input: --skill\./);

  const mixed = cli([...start, '--skill', 'feature', '--bite', '1.1']);
  assert.equal(mixed.status, 1);
  assert.match(mixed.stderr, /Use --spec or individual bite flags/);

  const path = join(repo, specPath);
  const spec = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, JSON.stringify({ ...spec, acceptanceCases: [] }));
  execFileSync('git', ['-C', repo, '-c', 'core.autocrlf=false', 'add', '--', specPath]);
  commitFixture(repo, 'Add an incomplete bite spec');
  const invalid = cli([...start, '--skill', 'feature']);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /needs a nonempty acceptanceCases array/);
  assert.equal(existsSync(stateDir), false);
});

test('the generic project starter waits for a committed plan item', (context) => {
  const repo = fixture(context, 'template');
  const stateDir = join(stateRoot, 'generic-project');
  const start = startArgs(stateDir, repo, {
    behavior: 'Add usage documentation.',
    acceptanceCase: 'A README explains how to run the project.',
    skill: 'feature',
  });
  assert.deepEqual(readdirSync(join(repo, 'skills')).sort(), ['debug', 'feature', 'optimize', 'refactor']);

  const example = cli(start);
  assert.equal(example.status, 1);
  assert.match(example.stderr, /Bite "1\.1" was not found under phase "1"/);
  assert.equal(existsSync(stateDir), false);

  writeFileSync(join(repo, 'DEV_PLAN.md'), '\n- [ ] **1.1 · Document usage.** Add a README that explains how to run the project.\n', { flag: 'a' });
  execFileSync('git', ['-C', repo, '-c', 'core.autocrlf=false', 'add', '--', 'DEV_PLAN.md']);
  commitFixture(repo, 'Add an approved plan item');

  const run = json(cli(start));
  assert.equal(run.stage, 'prepared');
  assert.match(run.approval.planItem.text, /Document usage/);
  const instructions = json(cli(['instructions', '--state-dir', stateDir, '--run', run.runId]));
  assert.match(instructions.instructions.contents, /# Working on this project/);
  assert.match(instructions.skill.contents, /Add an approved feature/);
});
