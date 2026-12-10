import { git } from './git.js';
import { committedFile, readCommittedFile, skillPath } from './repository-files.js';

function readBiteSpec(repo, revision, path) {
  const contents = readCommittedFile(repo, revision, path, 'spec');
  const label = `Bite spec "${path}" at ${revision}`;
  let spec;
  try {
    spec = JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${label} has invalid JSON.`, { cause: error });
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error(`${label} must be a JSON object.`);

  const textFields = ['plan', 'phase', 'bite', 'expectedBehavior'];
  const unexpected = Object.keys(spec).filter((key) => !textFields.includes(key) && key !== 'acceptanceCases');
  if (unexpected.length) throw new Error(`${label} has unsupported fields: ${unexpected.join(', ')}.`);
  const nonblank = (text) => typeof text === 'string' && text.trim().length > 0;
  const invalid = textFields.filter((key) => !nonblank(spec[key]));
  if (invalid.length) throw new Error(`${label} needs nonblank strings for: ${invalid.join(', ')}.`);
  if (!Array.isArray(spec.acceptanceCases) || !spec.acceptanceCases.length || !spec.acceptanceCases.every(nonblank)) {
    throw new Error(`${label} needs a nonempty acceptanceCases array of nonblank strings.`);
  }
  return spec;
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
  const { plan, phase, bite, expectedBehavior, acceptanceCases } = request.spec === undefined ? {
    plan: request.plan,
    phase: request.phase,
    bite: request.bite,
    expectedBehavior: request['expected-behavior'],
    acceptanceCases: request['acceptance-case'],
  } : readBiteSpec(repo, baseRevision, request.spec);
  const markdown = readCommittedFile(repo, baseRevision, plan, 'plan');
  const planItem = findPlanItem(markdown, plan, phase, bite);
  const skill = skillPath(request.skill);
  committedFile(repo, baseRevision, skill, 'skill');

  return {
    repo,
    baseRevision,
    planPath: plan,
    phase,
    bite,
    planItem,
    expectedBehavior,
    acceptanceCases,
    skill,
  };
}
