import { join } from 'node:path';
import { recordedCommand, runCodexSession } from './codex.js';
import { resolveInstructions } from './instructions.js';
import { readRun, saveRun } from './run-store.js';
import { readState, writeState } from './state-files.js';
import { assertAtBase, checkoutChanges, fileHashes } from './worktree.js';

const schema = new URL('./qa-report.schema.json', import.meta.url);

export function acceptanceBaseline(run) {
  const evidence = run.evidence.findLast((item) => item.stage === 'pre-build-qa');
  if (!evidence?.testFiles?.length || evidence.sourceRevision !== run.approval.baseRevision) {
    throw new Error('This stage requires pre-build QA evidence for the approved base.');
  }

  let command = evidence.testCommand;
  if (!command) {
    const attempt = run.attempts.findLast((item) => item.stage === 'pre-build-qa' && item.status === 'passed');
    if (attempt?.reportPath) command = readState(attempt.reportPath).report?.command;
  }
  if (typeof command !== 'string' || !command.trim()) throw new Error('The QA baseline is missing its test command.');
  return { ...evidence, command: command.trim() };
}

function promptFor(run, sources) {
  const context = {
    planItem: run.approval.planItem.text,
    expectedBehavior: run.approval.expectedBehavior,
    acceptanceCases: run.approval.acceptanceCases,
    projectInstructions: sources.instructions,
    selectedSkill: sources.skill,
  };
  return `You are the pre-build QA agent for this approved bite.
Create new acceptance test files in this worktree using the project's existing tools and conventions. Verify every approved case through the real entry point with isolated test data. Leave existing files, application code, Git history and the index intact. Use the selected skill as context for the expected evidence. Implementation belongs to a later stage.

Run the new tests against the starting code in a dedicated command that preserves the test runner's exit status. Follow the project's verification instructions, including any sandbox-compatible entry point. Check the intended diagnostic for error cases that specify one. Verify that the failures point to the approved missing behavior. A setup error or tests that already pass cannot establish this baseline. If you cannot run the tests or need a decision, report outcome "blocked" with a specific reason.

If you reproduced the expected failure, report outcome "expected-failure", list every new test file as a repository-relative path, give the exact test command as entered, and summarize which cases failed and why. Keep temporary data out of the worktree or clean it up after testing.

Approved bite and repository instructions:
${JSON.stringify(context, null, 2)}
`;
}

function verifyEvidence(run, { report, commands }) {
  assertAtBase(run);
  const changes = checkoutChanges(run.worktree);
  if (changes.some((change) => change.index !== '?' || change.status !== '?')) {
    throw new Error('QA changed existing files or the index. Inspect the worktree before proceeding.');
  }
  if (report?.outcome !== 'expected-failure') {
    const reason = typeof report?.summary === 'string' && report.summary.trim();
    throw new Error(reason ? `QA could not establish the baseline. ${reason}` : 'QA did not report an expected failure.');
  }
  const files = changes.map((change) => change.path).sort();
  const reportedFiles = Array.isArray(report.testFiles) && report.testFiles.every((path) => typeof path === 'string')
    ? report.testFiles.map((path) => path.replaceAll('\\', '/').replace(/^\.\//, '')).sort()
    : [];
  if (!files.length || files.length !== reportedFiles.length || files.some((path, index) => path !== reportedFiles[index])) {
    throw new Error('The QA report must identify every new acceptance test file in the worktree.');
  }

  const execution = recordedCommand(commands, report.command);
  if (!execution || execution.exit_code <= 0 || typeof execution.aggregated_output !== 'string' || !execution.aggregated_output.trim()) {
    throw new Error('QA must report a test command that ran and captured a failing baseline.');
  }
  if (typeof report.summary !== 'string' || !report.summary.trim()) throw new Error('QA must explain the expected test failures.');
  return {
    stage: 'pre-build-qa',
    sourceRevision: run.approval.baseRevision,
    testFiles: files,
    testFileHashes: fileHashes(run.worktree, files),
    testCommand: report.command.trim(),
    command: execution.command,
    exitCode: execution.exit_code,
    output: execution.aggregated_output,
    summary: report.summary,
  };
}

export async function prepareAcceptanceTests(stateDir, runId) {
  const run = readRun(stateDir, runId);
  if (run.stage === 'acceptance-tests-prepared') return run;
  if (run.stage !== 'prepared') throw new Error(`Run ${runId} is at ${run.stage}. QA requires a prepared checkout.`);

  const sources = resolveInstructions(stateDir, runId);
  assertAtBase(run);
  if (checkoutChanges(run.worktree).length) throw new Error('Pre-build QA requires a clean prepared worktree.');

  const attempt = {
    stage: 'pre-build-qa',
    number: run.attempts.filter((item) => item.stage === 'pre-build-qa').length + 1,
    provider: 'codex-cli',
  };
  const running = saveRun(stateDir, {
    ...run,
    stage: 'qa-running',
    attempts: [...run.attempts, { ...attempt, status: 'running' }],
    blockedReason: null,
  });

  let evidence;
  try {
    const session = await runCodexSession({ cwd: run.worktree, prompt: promptFor(run, sources), schema });
    const reportPath = join(stateDir, 'qa-reports', runId, `${attempt.number}.json`);
    if (!writeState(reportPath, session)) throw new Error('A QA session report already exists for this attempt.');
    attempt.reportPath = reportPath;
    evidence = verifyEvidence(run, session);
  } catch (error) {
    saveRun(stateDir, {
      ...running,
      stage: 'prepared',
      attempts: [...run.attempts, { ...attempt, status: 'failed' }],
      blockedReason: error.message,
    });
    throw error;
  }

  return saveRun(stateDir, {
    ...running,
    stage: 'acceptance-tests-prepared',
    attempts: [...run.attempts, { ...attempt, status: 'passed' }],
    evidence: [...run.evidence, evidence],
  });
}
