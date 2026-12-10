import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const { FACTORY_TEST_GIT_REMOTE: remote, FACTORY_TEST_PR_STORE: store } = process.env;
assert.ok(remote && store, 'The GitHub fixture needs its bare Git remote and PR store.');

const execFileSync = childProcess.execFileSync;
childProcess.execFileSync = function (file, args, options) {
  if (file !== 'gh') return execFileSync(file, args, options);
  assert.equal(args[0], 'pr');
  const flag = (name) => {
    assert.ok(args.includes(name), `Missing GitHub CLI option ${name}`);
    return args[args.indexOf(name) + 1];
  };
  const head = flag('--head');
  if (args[1] === 'list') {
    const request = existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : null;
    return JSON.stringify(request?.headRefName === head ? [request] : []);
  }

  assert.equal(args[1], 'create');
  assert.ok(args.includes('--draft'));
  const revision = (branch) => execFileSync('git', ['--git-dir', remote, 'rev-parse', `refs/heads/${branch}`], { encoding: 'utf8' }).trim();
  const base = flag('--base');
  revision(base);
  const request = {
    number: 1,
    url: `https://github.com/${flag('--repo')}/pull/1`,
    baseRefName: base,
    headRefName: head,
    headRefOid: revision(head),
    state: 'OPEN',
    isDraft: true,
    isCrossRepository: false,
    title: flag('--title'),
    body: readFileSync(flag('--body-file'), 'utf8'),
  };
  writeFileSync(store, JSON.stringify(request), { flag: 'wx' });
  return `${request.url}\n`;
};
syncBuiltinESMExports();
