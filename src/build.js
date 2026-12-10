import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { normalizeCommand, recordedCommand, runCodexSession } from './codex.js';
import { resolveInstructions } from './instructions.js';
import { readRun, saveRun } from './run-store.js';
import { readState, writeState } from './state-files.js';
import { assertAtBase, checkoutChanges, fileHashes } from './worktree.js';

const schema = new URL('./build-report.schema.json', import.meta.url);
const maxAttempts = 2;

function baselineFor(run) {
  const evidence = run.evidence.findLast((item) => item.stage === 'pre-build-qa');
  if (!evidence?.testFiles?.length || evidence.sourceRevision !== run.approval.baseRevision) {
    throw new Error('Build requires passing pre-build QA evidence for the approved base.');
  }

  let command = evidence.testCommand;
  if (!command) {
    const attempt = run.attempts.findLast((item) => item.stage === 'pre-build-qa' && item.status === 'passed');
    if (attempt?.reportPath) command = readState(attempt.reportPath).report?.command;
  }
  if (typeof command !== 'string' || !command.trim()) throw new Error('The QA baseline is missing its test command.');
  return { ...evidence, command: command.trim() };
}

function inspectBaseline(run, baseline) {
  assertAtBase(run);
  const changes = checkoutChanges(run.worktree);
  const files = changes.map((change) => change.path).sort();
  if (changes.some((change) => change.index !== '?' || change.status !== '?') || !isDeepStrictEqual(files, baseline.testFiles)) {
    throw new Error('Start the builder with only the recorded QA test files in the worktree.');
  }
  const hashes = fileHashes(run.worktree, files);
  if (baseline.testFileHashes && !isDeepStrictEqual(hashes, baseline.testFileHashes)) {
    throw new Error('The QA test files have changed since their failing baseline was recorded.');
  }
  return hashes;
}

function promptFor(run, sources, baseline) {
  const context = {
    planItem: run.approval.planItem.text,
    expectedBehavior: run.approval.expectedBehavior,
    acceptanceCases: run.approval.acceptanceCases,
    projectInstructions: sources.instructions,
    selectedSkill: sources.skill,
    qaBaseline: {
      testFiles: baseline.testFiles,
      command: baseline.command,
      observedFailure: baseline.summary,
    },
  };
  return `You are the builder for this approved bite. Implement the smallest scoped application change. Follow the project instructions and selected skill. Preserve the pre-build QA test files byte for byte, and leave the approved instructions, plan, bite spec, Git history, and index intact.

Choose routine libraries and implementation details within the approved scope. If the task needs a scope decision, a new provider, a persistent store, a shared cache, a paid service, or a change to the agreed architecture, stop before editing and report outcome "needs-decision" with a specific question. Summarize the need, alternatives and operational impact. Report outcome "blocked" with a specific reason if you cannot proceed.

After the implementation, rerun the exact QA baseline command below in a dedicated shell command. Keep its exit status and output visible. If the same acceptance checks pass, report outcome "implemented", the exact test command as entered, and a summary of the changes and results. Supply an empty question for an implemented change.

Approved bite, repository instructions, and QA baseline:
${JSON.stringify(context, null, 2)}
`;
}

function verifyBuild(run, baseline, { report, commands }) {
  assertAtBase(run);
  if (!isDeepStrictEqual(fileHashes(run.worktree, baseline.testFiles), baseline.testFileHashes)) {
    throw new Error('The builder changed the approved QA acceptance tests. Inspect the worktree before proceeding.');
  }

  const changes = checkoutChanges(run.worktree);
  if (changes.some((change) => change.index !== ' ' && change.index !== '?')) {
    throw new Error('The builder changed the Git index. Inspect the worktree before proceeding.');
  }
  const changedFiles = changes.map((change) => change.path).filter((path) => !baseline.testFiles.includes(path));
  const protectedPaths = [run.approval.planPath, run.approval.skill, 'AGENTS.md'];
  if (changedFiles.some((path) => protectedPaths.includes(path))) {
    throw new Error('The builder changed the approved plan or repository instructions.');
  }

  if (report?.outcome === 'needs-decision') {
    const question = typeof report.question === 'string' && report.question.trim();
    if (!question) throw new Error('The builder requested a decision without a specific question.');
    throw Object.assign(new Error(`The builder needs a decision. ${question}`), { decision: question });
  }
  if (report?.outcome !== 'implemented') {
    const reason = typeof report?.summary === 'string' && report.summary.trim();
    throw new Error(reason ? `Build is blocked. ${reason}` : 'The builder did not report a completed implementation.');
  }
  if (!changedFiles.length) throw new Error('The builder reported success without a worktree change.');
  if (typeof report.command !== 'string' || normalizeCommand(report.command) !== normalizeCommand(baseline.command)) {
    throw new Error('The builder must rerun the recorded QA acceptance test command.');
  }
  const execution = recordedCommand(commands, report.command);
  if (!execution || execution.exit_code !== 0 || typeof execution.aggregated_output !== 'string' || !execution.aggregated_output.trim()) {
    throw new Error('The builder must record a successful run of the QA acceptance tests.');
  }
  if (typeof report.summary !== 'string' || !report.summary.trim()) throw new Error('The builder must summarize the implementation.');

  return {
    stage: 'build',
    sourceRevision: run.approval.baseRevision,
    changedFiles,
    testFiles: baseline.testFiles,
    command: execution.command,
    exitCode: execution.exit_code,
    output: execution.aggregated_output,
    summary: report.summary,
  };
}

function canRetry(run, baseline, attempt, error) {
  if (!error.retryable || attempt.number >= maxAttempts) return false;
  try {
    inspectBaseline(run, baseline);
    return true;
  } catch {
    return false;
  }
}

export async function buildRun(stateDir, runId) {
  let run = readRun(stateDir, runId);
  if (run.stage === 'built') return run;
  if (run.stage !== 'acceptance-tests-prepared') {
    throw new Error(`Run ${runId} is at ${run.stage}. ${run.blockedReason ?? 'Build requires prepared acceptance tests.'}`);
  }

  const sources = resolveInstructions(stateDir, runId);
  const baseline = baselineFor(run);
  // Older QA records have a test file list and report, but no hashes.
  baseline.testFileHashes = inspectBaseline(run, baseline);
  const prompt = promptFor(run, sources, baseline);

  for (let number = 1; ; number += 1) {
    const attempt = { stage: 'build', number, provider: 'codex-cli' };
    const running = saveRun(stateDir, {
      ...run,
      stage: 'building',
      attempts: [...run.attempts, { ...attempt, status: 'running' }],
      blockedReason: null,
    });

    let evidence;
    try {
      const session = await runCodexSession({ cwd: run.worktree, prompt, schema });
      const reportPath = join(stateDir, 'build-reports', runId, `${attempt.number}.json`);
      if (!writeState(reportPath, session)) throw new Error('A builder report already exists for this attempt.');
      attempt.reportPath = reportPath;
      evidence = verifyBuild(run, baseline, session);
    } catch (error) {
      const retry = canRetry(run, baseline, attempt, error);
      run = saveRun(stateDir, {
        ...running,
        stage: retry ? 'building' : 'build-blocked',
        attempts: [...run.attempts, { ...attempt, status: 'failed', reason: error.message }],
        blockedReason: retry ? null : error.message,
        ...(error.decision ? { decision: error.decision } : {}),
      });
      if (retry) continue;
      throw error;
    }

    return saveRun(stateDir, {
      ...running,
      stage: 'built',
      attempts: [...run.attempts, { ...attempt, status: 'passed' }],
      evidence: [...run.evidence, evidence],
    });
  }
}
