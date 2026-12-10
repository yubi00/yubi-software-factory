import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = mkdtempSync(join(tmpdir(), 'factory-approved-bite-'));
const source = fileURLToPath(new URL('./approved-bite/', import.meta.url));
cpSync(source, repo, { recursive: true });

function git(...args) {
  execFileSync('git', ['-C', repo, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
}

git('-c', 'init.templateDir=', 'init', '--quiet', '--initial-branch=main');
git('-c', 'core.autocrlf=false', 'add', '--', 'DEV_PLAN.md', 'skills/feature/SKILL.md');
git('-c', 'user.name=Factory Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=.git/no-hooks',
  'commit', '--quiet', '-m', 'Add sample approved bite');

console.log(repo);
