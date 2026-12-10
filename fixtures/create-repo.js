import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [fixture = 'approved-bite', ...extra] = process.argv.slice(2);
if (extra.length || !['approved-bite', 'todo'].includes(fixture)) {
  console.error('Usage: node fixtures/create-repo.js [approved-bite|todo]');
  process.exit(1);
}

const repo = mkdtempSync(join(tmpdir(), `factory-${fixture}-`));
const source = fileURLToPath(new URL(`./${fixture}/`, import.meta.url));
cpSync(source, repo, { recursive: true });

function git(...args) {
  execFileSync('git', ['-C', repo, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
}

git('-c', 'init.templateDir=', 'init', '--quiet', '--initial-branch=main');
git('-c', 'core.autocrlf=false', 'add', '--', '.');
git('-c', 'user.name=Factory Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=.git/no-hooks',
  'commit', '--quiet', '-m', 'Add sample approved bite');

console.log(repo);
