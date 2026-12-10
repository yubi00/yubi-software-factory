import { execFileSync } from 'node:child_process';

function git(repo, args, failureMessage) {
  try {
    return execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    const detail = error.stderr?.trim() || error.message;
    throw new Error(`${failureMessage}\n${detail}`, { cause: error });
  }
}

function committedFile(repo, revision, path, label) {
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

function findPlanItem(markdown, plan, phase, bite) {
  let fence;
  let phaseLevel;
  let phaseCount = 0;
  const matches = [];

  for (const [index, line] of markdown.split(/\r?\n/).entries()) {
    const fenceLine = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (fenceLine?.[1].startsWith(fence) && !fenceLine[2].trim()) fence = undefined;
      continue;
    }
    if (fenceLine) {
      fence = fenceLine[1];
      continue;
    }

    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const phaseId = /^Phase\s+([^\s:]+)(?=\s|:|$)/i.exec(heading[2])?.[1];
      if (phaseId || (phaseLevel !== undefined && level <= phaseLevel)) phaseLevel = undefined;
      if (phaseId === phase) {
        phaseLevel = level;
        phaseCount += 1;
      }
      continue;
    }

    const item = /^ {0,3}[-+*]\s+\[[ xX]\]\s+\*\*(\S+)\s+·\s+.+?\*\*/.exec(line);
    if (phaseLevel !== undefined && item?.[1] === bite) {
      matches.push({ line: index + 1, text: line.trim() });
    }
  }

  if (phaseCount === 0) throw new Error(`Phase "${phase}" was not found in "${plan}".`);
  if (phaseCount > 1) throw new Error(`Phase "${phase}" appears more than once in "${plan}".`);
  if (matches.length !== 1) {
    const problem = matches.length ? 'appears more than once' : 'was not found';
    throw new Error(`Bite "${bite}" ${problem} under phase "${phase}" in "${plan}".`);
  }
  return matches[0];
}

export function validateRequest(request) {
  const repo = git(request.repo, ['rev-parse', '--show-toplevel'],
    `Could not resolve a local Git checkout from "${request.repo}".`).replace(/\r?\n$/, '');
  const baseRevision = git(repo, ['rev-parse', '--verify', '--end-of-options', `${request.base}^{commit}`],
    `Could not resolve base revision "${request.base}" to a commit in "${repo}".`).trim();
  const planBlob = committedFile(repo, baseRevision, request.plan, 'plan');
  const markdown = git(repo, ['cat-file', 'blob', planBlob], `Could not read plan "${request.plan}".`);
  const planItem = findPlanItem(markdown, request.plan, request.phase, request.bite);
  committedFile(repo, baseRevision, request.skill, 'skill');

  return {
    repo,
    baseRevision,
    planPath: request.plan,
    phase: request.phase,
    bite: request.bite,
    planItem,
    expectedBehavior: request['expected-behavior'],
    acceptanceCases: request['acceptance-case'],
    skill: request.skill,
  };
}
