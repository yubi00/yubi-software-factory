import { git } from './git.js';

const namedSkills = new Set(['feature', 'debug', 'optimize', 'refactor']);

export function skillPath(selection) {
  return namedSkills.has(selection) ? `skills/${selection}/SKILL.md` : selection;
}

export function committedFile(repo, revision, path, label) {
  const invalidPart = path.split('/').some((part) => !part || part === '.' || part === '..');
  if (invalidPart || path.includes('\\') || /^[a-z]:/i.test(path)) {
    throw new Error(`--${label} must be a repository-relative file path using forward slashes.`);
  }

  const entry = git(repo, ['--literal-pathspecs', 'ls-tree', '--full-tree', '-z', revision, '--', path],
    `Could not look up the ${label} at ${revision}.`);
  const file = /^100(?:644|755) blob ([0-9a-f]+)\t/.exec(entry);
  if (!file) throw new Error(`The ${label} "${path}" is missing or is not a regular file at ${revision}.`);
  return file[1];
}

export function readCommittedFile(repo, revision, path, label) {
  const blob = committedFile(repo, revision, path, label);
  return git(repo, ['cat-file', 'blob', blob], `Could not read ${label} "${path}".`);
}
