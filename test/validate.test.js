import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const repo = execFileSync(process.execPath, ['fixtures/create-repo.js'], { cwd: root, encoding: 'utf8' }).trim();
after(() => rmSync(repo, { recursive: true, force: true }));

const approval = {
  repo,
  base: 'main',
  plan: 'DEV_PLAN.md',
  phase: '1',
  bite: '1.1',
  'expected-behavior': 'Print a greeting for the supplied name.',
  'acceptance-case': ['Ada receives Hello, Ada!', 'A missing name receives a usage error.'],
  skill: 'skills/feature/SKILL.md',
};

function validate(overrides = {}) {
  const flags = Object.entries({ ...approval, ...overrides }).flatMap(([name, value]) =>
    value === undefined ? [] : [value].flat().map((item) => `--${name}=${item}`));
  const result = spawnSync(process.execPath, ['src/cli.js', 'validate', ...flags], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return result;
}

function git(...args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
}

function checkoutState() {
  return {
    head: git('symbolic-ref', 'HEAD'),
    refs: git('show-ref'),
    worktrees: git('worktree', 'list', '--porcelain'),
    status: git('status', '--porcelain=v1', '--untracked-files=all'),
    index: readFileSync(join(repo, '.git', 'index')),
    plan: readFileSync(join(repo, 'DEV_PLAN.md')),
    skill: readFileSync(join(repo, approval.skill)),
  };
}

test('prints the full approval for exactly one bite and preserves the checkout', () => {
  const before = checkoutState();
  const result = validate();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    repo: git('rev-parse', '--show-toplevel').trim(),
    baseRevision: git('rev-parse', 'main').trim(),
    planPath: 'DEV_PLAN.md',
    phase: '1',
    bite: '1.1',
    planItem: {
      line: 5,
      text: '- [ ] **1.1 · Add a greeting.** Print a greeting for the supplied name.',
    },
    expectedBehavior: approval['expected-behavior'],
    acceptanceCases: approval['acceptance-case'],
    skill: approval.skill,
  });
  assert.deepEqual(checkoutState(), before);
});

test('reports missing inputs before consulting Git and preserves the checkout', () => {
  const before = checkoutState();
  const missingApproval = { 'expected-behavior': undefined, 'acceptance-case': undefined, skill: ' ' };
  for (const inputs of [missingApproval, { ...missingApproval, repo: join(repo, 'nonexistent') }]) {
    const result = validate(inputs);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^Missing or blank required input: --expected-behavior, --acceptance-case, --skill\./);
  }
  assert.deepEqual(checkoutState(), before);
});

test('reports a bite in the wrong phase and resolves a longer neighboring ID exactly', () => {
  const wrongPhase = validate({ phase: '2' });
  assert.equal(wrongPhase.status, 1);
  assert.match(wrongPhase.stderr, /Bite "1\.1" was not found under phase "2"/);

  const neighboringBite = validate({ bite: '1.10' });
  assert.equal(neighboringBite.status, 0, neighboringBite.stderr);
  assert.match(JSON.parse(neighboringBite.stdout).planItem.text, /1\.10 · Add a farewell/);
});

test('uses the plan at the requested commit with a dirty checkout', () => {
  const plan = join(repo, 'DEV_PLAN.md');
  const original = readFileSync(plan);
  try {
    writeFileSync(plan, '# Uncommitted plan\n');
    const result = validate();
    assert.equal(result.status, 0, result.stderr);
    assert.match(JSON.parse(result.stdout).planItem.text, /Add a greeting/);
    assert.equal(readFileSync(plan, 'utf8'), '# Uncommitted plan\n');
  } finally {
    writeFileSync(plan, original);
  }
});

test('reports unresolved repository, revision, plan, phase, and skill inputs', () => {
  const cases = [
    [{ repo: join(repo, 'nonexistent') }, /Could not resolve a local Git checkout/],
    [{ base: 'unknown-ref' }, /Could not resolve base revision "unknown-ref"/],
    [{ plan: 'unknown.md' }, /The plan "unknown\.md" is missing/],
    [{ plan: '../DEV_PLAN.md' }, /--plan must be a repository-relative file path/],
    [{ phase: '99' }, /Phase "99" was not found/],
    [{ skill: 'skills/unknown/SKILL.md' }, /The skill "skills\/unknown\/SKILL\.md" is missing/],
  ];
  for (const [inputs, diagnostic] of cases) {
    const result = validate(inputs);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, diagnostic);
  }
});
