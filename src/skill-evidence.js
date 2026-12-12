import { existsSync, mkdtempSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { executedCommand, runCodexSession } from './codex.js';
import { git } from './git.js';
import { skillPath } from './repository-files.js';
import { writeState } from './state-files.js';
import { checkoutChanges } from './worktree.js';

const schema = new URL('./comparison-report.schema.json', import.meta.url);
const workflows = ['feature', 'debug', 'optimize', 'refactor'];

export function workflowFor(skill) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(skill.contents)?.[1];
  const name = /^name:[ \t]*(\w+)[ \t]*$/m.exec(frontmatter ?? '')?.[1];
  return workflows.find((workflow) => skillPath(workflow) === skill.path) ??
    workflows.find((workflow) => workflow === name);
}

function baselinePrompt(run, sources, workflow) {
  const task = workflow === 'optimize'
    ? 'Use the agreed metric and direction. After the revision line, print only one finite number. Describe the metric and unit in metric and give the direction as lower or higher.'
    : 'After the revision line, print a stable representation of observable behavior including any relevant persisted effects. Remove incidental variation from the output while preserving meaningful results. Report an empty metric and direction unchanged.';
  return `You are collecting the approved base measurement for a ${workflow} bite. This detached checkout is at the approved base. Do not edit committed files, Git refs, or the index.

Choose a representative fixture and a self-contained command that runs from the repository root against isolated data. Start the command with git rev-parse HEAD so its first output line is the revision of the checkout executing the comparison. Invoke the project's entry point in that same command. The same command will run verbatim in the candidate checkout. Include all fixture setup in the command, use the same inputs on every run, clean up its temporary data, and preserve failure status. ${task}

Execute the command in a dedicated tool call and report captured only if it succeeded and produced the required output. Report the command exactly as entered and describe the fixture. If the task or project does not identify a representative workload or metric you can use, report blocked with a specific reason.

${JSON.stringify({
    revision: run.approval.baseRevision,
    planItem: run.approval.planItem.text,
    acceptanceCases: run.approval.acceptanceCases,
    instructions: sources.instructions,
    skill: sources.skill,
  }, null, 2)}
`;
}

function measurement(output) {
  const value = output?.trim();
  if (!value || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value))) {
    throw new Error('The optimization command must print one finite numeric measurement.');
  }
  return Number(value);
}

function comparisonOutput(output, revision) {
  const separator = output?.indexOf('\n') ?? -1;
  if (separator < 0 || output.slice(0, separator).trimEnd() !== revision) {
    throw new Error(`The comparison command must record its checkout revision ${revision} before its result.`);
  }
  const result = output.slice(separator + 1);
  if (!result.trim()) throw new Error('The comparison command must capture observable output.');
  return result;
}

export async function collectComparisonBaseline(stateDir, run, sources, workflow, reportPath) {
  const directory = mkdtempSync(join(stateDir, 'verify-base-'));
  const checkout = join(directory, 'checkout');
  const revision = run.approval.baseRevision;
  try {
    git(run.worktree, ['worktree', 'add', '--detach', '--', checkout, revision], 'Could not prepare the QA baseline checkout.');
    try {
      const session = await runCodexSession({ cwd: checkout, prompt: baselinePrompt(run, sources, workflow), schema });
      if (!writeState(reportPath, session)) throw new Error('A baseline QA report already exists.');
      if (git(checkout, ['rev-parse', 'HEAD'], 'Could not identify the QA baseline revision.').trim() !== revision ||
          checkoutChanges(checkout).length) {
        throw new Error('QA changed the approved baseline checkout.');
      }
      const { report, commands } = session;
      if (report?.outcome !== 'captured' || !report.command?.trim() || !report.fixture?.trim()) {
        throw new Error(report?.summary || 'QA did not capture a comparison baseline.');
      }
      const command = report.command.trim();
      const execution = commands.findLast((item) => executedCommand(item.command) === command);
      if (!execution || execution.exit_code !== 0 || !execution.aggregated_output?.trim()) {
        throw new Error('The comparison baseline requires a successful command and captured output.');
      }
      const baseline = { sourceRevision: revision, command, exitCode: execution.exit_code,
        output: comparisonOutput(execution.aggregated_output, revision), fixture: report.fixture };
      if (workflow === 'refactor') return baseline;
      if (!report.metric?.trim() || !['lower', 'higher'].includes(report.direction)) {
        throw new Error('The optimization baseline must specify a metric, unit, and direction of improvement.');
      }
      return { ...baseline, metric: report.metric, direction: report.direction, value: measurement(baseline.output) };
    } finally {
      git(run.worktree, ['worktree', 'remove', '--force', '--', checkout], 'Could not remove the disposable QA baseline checkout.');
    }
  } finally {
    if (!existsSync(checkout)) rmdirSync(directory);
  }
}

export function workflowInstructions(workflow, comparison) {
  if (workflow === 'feature') {
    return 'Use role behavior for direct checks of the requested feature and role failure-path for a separate direct exercise of each applicable error path. If there is no applicable failure path, explain why in failurePathNotApplicable. Otherwise leave it empty.';
  }
  if (workflow === 'debug') {
    return 'Inspect the saved failing baseline and confirm it shows the approved bug rather than a setup error. The acceptance rerun must pass, and a direct behavior check must exercise the repaired path. Leave failurePathNotApplicable empty.';
  }
  if (comparison) {
    return `Run the comparison command verbatim once from the root of this candidate checkout. The base result is already captured below. Give the candidate command role comparison in checks, and record a separate direct behavior check. Report failed if observable behavior changed for a refactor or the metric did not improve for an optimization. Leave failurePathNotApplicable empty.\nComparison baseline:\n${JSON.stringify(comparison, null, 2)}`;
  }
  return 'Use role behavior for direct behavior checks and leave failurePathNotApplicable empty.';
}

export function skillEvidence(workflow, baseline, comparison, revision, checks, failurePathNotApplicable) {
  if (!workflow) return undefined;
  if (!checks.some((check) => check.role === 'behavior')) {
    throw new Error(`The ${workflow} skill requires a direct behavior check.`);
  }
  if (workflow === 'feature') {
    if (checks.some((check) => check.role === 'failure-path')) return { workflow };
    if (!failurePathNotApplicable?.trim()) {
      throw new Error('The feature skill requires a direct failure-path check or a reason it does not apply.');
    }
    return { workflow, failurePathNotApplicable: failurePathNotApplicable.trim() };
  }
  if (workflow === 'debug') {
    if (!(baseline.exitCode > 0) || !baseline.output?.trim() || !baseline.summary?.trim()) {
      throw new Error('The debug skill requires a recorded reproduction at the approved base.');
    }
    return { workflow, reproduction: {
      sourceRevision: baseline.sourceRevision, command: baseline.command, exitCode: baseline.exitCode,
      output: baseline.output, summary: baseline.summary,
    } };
  }

  const comparisons = checks.filter((check) => check.role === 'comparison' && executedCommand(check.command) === comparison.command);
  if (comparisons.length !== 1 || comparisons[0].exitCode !== 0) {
    throw new Error(`The ${workflow} skill requires a successful rerun of the baseline command on the candidate.`);
  }
  const output = comparisonOutput(comparisons[0].output, revision);
  if (workflow === 'refactor') {
    if (output !== comparison.output) throw new Error('The refactor comparison output differs from the approved base.');
    return { workflow, baseline: comparison };
  }
  const candidateValue = measurement(output);
  const improved = comparison.direction === 'lower' ? candidateValue < comparison.value : candidateValue > comparison.value;
  if (!improved) throw new Error(`The optimization did not improve ${comparison.metric} (${comparison.value} to ${candidateValue}).`);
  return { workflow, baseline: comparison, candidateValue };
}
