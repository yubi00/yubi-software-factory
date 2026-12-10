import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sources = new Map([
  ['approved-bite', './approved-bite/'],
  ['todo', './todo/'],
  ['template', '../templates/project/'],
]);
const [fixture = 'approved-bite', ...extra] = process.argv.slice(2);
const source = sources.get(fixture);
if (extra.length || !source) {
  console.error(`Usage: node fixtures/create-repo.js [${[...sources.keys()].join('|')}]`);
  process.exit(1);
}

const repo = mkdtempSync(join(tmpdir(), `factory-${fixture}-`));
cpSync(fileURLToPath(new URL(source, import.meta.url)), repo, { recursive: true });

function git(...args) {
  execFileSync('git', ['-C', repo, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
}

git('-c', 'init.templateDir=', 'init', '--quiet', '--initial-branch=main');
git('-c', 'core.autocrlf=false', 'add', '--', '.');
git('-c', 'user.name=Factory Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=.git/no-hooks',
  'commit', '--quiet', '-m', 'Initialize factory test repository');

console.log(repo);
