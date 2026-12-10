import { execFileSync } from 'node:child_process';

export function git(repo, args, failureMessage) {
  try {
    return execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    const detail = error.stderr?.trim() || error.message;
    throw new Error(`${failureMessage}\n${detail}`, { cause: error });
  }
}
