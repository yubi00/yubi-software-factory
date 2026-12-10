import { parseArgs } from 'node:util';
import { validateRequest } from './validate.js';

const options = {
  repo: { type: 'string' },
  base: { type: 'string' },
  plan: { type: 'string' },
  phase: { type: 'string' },
  bite: { type: 'string' },
  'expected-behavior': { type: 'string' },
  'acceptance-case': { type: 'string', multiple: true },
  skill: { type: 'string' },
};

const usage = `Usage: node src/cli.js validate --repo <checkout> --base <revision>
  --plan <repo-relative path> --phase <id> --bite <id>
  --expected-behavior <text> --acceptance-case <text> [--acceptance-case <text> ...]
  --skill <repo-relative path>`;

const [command, ...args] = process.argv.slice(2);

try {
  if (command === '--help' || (command === 'validate' && args.length === 1 && args[0] === '--help')) {
    console.log(usage);
  } else {
    if (command !== 'validate') throw new Error(`Expected the validate command.\n${usage}`);

    const { values, tokens } = parseArgs({ args, options, tokens: true });
    const seen = new Set();
    for (const { kind, name } of tokens) {
      if (kind !== 'option' || options[name].multiple) continue;
      if (seen.has(name)) throw new Error(`Specify --${name} only once.`);
      seen.add(name);
    }

    const missing = Object.keys(options).filter((name) => {
      const value = values[name];
      return Array.isArray(value) ? value.some((item) => !item.trim()) : !value?.trim();
    });
    if (missing.length) {
      throw new Error(`Missing or blank required input: ${missing.map((name) => `--${name}`).join(', ')}.`);
    }

    const result = validateRequest(values);
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
