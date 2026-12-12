import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildRun } from './build.js';
import { resolveInstructions } from './instructions.js';
import { publishRun } from './publish.js';
import { prepareAcceptanceTests } from './qa.js';
import { readRun } from './run-store.js';
import { validateRequest } from './validate.js';
import { verifyRun } from './verify.js';
import { startRun } from './worktree.js';

const biteOptions = {
  plan: { type: 'string' },
  phase: { type: 'string' },
  bite: { type: 'string' },
  'expected-behavior': { type: 'string' },
  'acceptance-case': { type: 'string', multiple: true },
};

const approvalOptions = {
  repo: { type: 'string' },
  base: { type: 'string' },
  ...biteOptions,
  skill: { type: 'string' },
  spec: { type: 'string' },
};

function requiredApproval(values) {
  if (values.spec === undefined) return Object.keys(approvalOptions).filter((name) => name !== 'spec');

  const conflicts = Object.keys(biteOptions).filter((name) => Object.hasOwn(values, name));
  if (conflicts.length) {
    throw new Error(`Use --spec or individual bite flags. Remove ${conflicts.map((name) => `--${name}`).join(', ')} to use the spec.`);
  }
  return ['repo', 'base', 'spec', 'skill'];
}

const stateOption = { type: 'string' };
const runOptions = { run: { type: 'string' }, 'state-dir': stateOption };
const commands = {
  validate: {
    options: approvalOptions,
    required: requiredApproval,
    run: validateRequest,
  },
  start: {
    options: { ...approvalOptions, 'state-dir': stateOption },
    required: requiredApproval,
    run: (values) => startRun(stateDir(values), validateRequest(values)),
  },
  status: {
    options: runOptions,
    required: () => ['run'],
    run: (values) => readRun(stateDir(values), values.run),
  },
  instructions: {
    options: runOptions,
    required: () => ['run'],
    run: (values) => resolveInstructions(stateDir(values), values.run),
  },
  qa: {
    options: runOptions,
    required: () => ['run'],
    run: (values) => prepareAcceptanceTests(stateDir(values), values.run),
  },
  build: {
    options: runOptions,
    required: () => ['run'],
    run: (values) => buildRun(stateDir(values), values.run),
  },
  publish: {
    options: { ...runOptions, base: { type: 'string' }, remote: { type: 'string' } },
    required: () => ['run', 'base'],
    run: (values) => publishRun(stateDir(values), values.run, { remote: values.remote, base: values.base }),
  },
  verify: {
    options: runOptions,
    required: () => ['run'],
    run: (values) => verifyRun(stateDir(values), values.run),
  },
};

const usage = `Usage: node src/cli.js validate --repo <checkout> --base <revision>
  --plan <repo-relative path> --phase <id> --bite <id>
  --expected-behavior <text> --acceptance-case <text> [--acceptance-case <text> ...]
  --skill <feature|debug|optimize|refactor|repo-relative path>
  node src/cli.js validate --repo <checkout> --base <revision> --spec <repo-relative JSON path> --skill <skill>
  node src/cli.js start <same approval options> [--state-dir <directory>]
  node src/cli.js status --run <run-id> [--state-dir <directory>]
  node src/cli.js instructions --run <run-id> [--state-dir <directory>]
  node src/cli.js qa --run <run-id> [--state-dir <directory>]
  node src/cli.js build --run <run-id> [--state-dir <directory>]
  node src/cli.js publish --run <run-id> --base <branch> [--remote <name>] [--state-dir <directory>]
  node src/cli.js verify --run <run-id> [--state-dir <directory>]`;

function stateDir(values) {
  const path = values['state-dir'] ?? join(homedir(), '.yubi-software-factory');
  if (!path.trim()) throw new Error('--state-dir must be a nonblank path.');
  return resolve(path);
}

const [command, ...args] = process.argv.slice(2);

try {
  if (command === '--help' || (Object.hasOwn(commands, command) && args.length === 1 && args[0] === '--help')) {
    console.log(usage);
  } else {
    if (!Object.hasOwn(commands, command)) throw new Error(`Expected a factory command.\n${usage}`);
    const { options, required, run } = commands[command];

    const { values, tokens } = parseArgs({ args, options, tokens: true });
    const seen = new Set();
    for (const { kind, name } of tokens) {
      if (kind !== 'option' || options[name].multiple) continue;
      if (seen.has(name)) throw new Error(`Specify --${name} only once.`);
      seen.add(name);
    }

    const missing = required(values).filter((name) => {
      const value = values[name];
      return Array.isArray(value) ? value.some((item) => !item.trim()) : !value?.trim();
    });
    if (missing.length) {
      throw new Error(`Missing or blank required input: ${missing.map((name) => `--${name}`).join(', ')}.`);
    }

    const result = await run(values);
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
