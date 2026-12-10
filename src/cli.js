import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveInstructions } from './instructions.js';
import { readRun } from './run-store.js';
import { validateRequest } from './validate.js';
import { startRun } from './worktree.js';

const approvalOptions = {
  repo: { type: 'string' },
  base: { type: 'string' },
  plan: { type: 'string' },
  phase: { type: 'string' },
  bite: { type: 'string' },
  'expected-behavior': { type: 'string' },
  'acceptance-case': { type: 'string', multiple: true },
  skill: { type: 'string' },
};

const requiredApproval = Object.keys(approvalOptions);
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
    required: ['run'],
    run: (values) => readRun(stateDir(values), values.run),
  },
  instructions: {
    options: runOptions,
    required: ['run'],
    run: (values) => resolveInstructions(stateDir(values), values.run),
  },
};

const usage = `Usage: node src/cli.js validate --repo <checkout> --base <revision>
  --plan <repo-relative path> --phase <id> --bite <id>
  --expected-behavior <text> --acceptance-case <text> [--acceptance-case <text> ...]
  --skill <feature|debug|optimize|refactor|repo-relative path>
  node src/cli.js start <same approval options> [--state-dir <directory>]
  node src/cli.js status --run <run-id> [--state-dir <directory>]
  node src/cli.js instructions --run <run-id> [--state-dir <directory>]`;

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

    const missing = required.filter((name) => {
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
