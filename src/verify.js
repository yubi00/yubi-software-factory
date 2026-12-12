import { join } from 'node:path';
import { executedCommand, runCodexSession } from './codex.js';
import { git } from './git.js';
import { findPullRequest } from './github.js';
import { resolveInstructions } from './instructions.js';
import { acceptanceBaseline } from './qa.js';
import { readRun, saveRun } from './run-store.js';
import { collectComparisonBaseline, skillEvidence, workflowFor, workflowInstructions } from './skill-evidence.js';
import { writeState } from './state-files.js';
import { checkoutChanges } from './worktree.js';

const schema = new URL('./verify-report.schema.json', import.meta.url);
const stage = 'post-build-qa';

function checkPublishedHead(run) {
  const { pullRequest, publication } = run;
  if (pullRequest.headRevision !== publication?.revision) {
    throw new Error('The saved draft and publication revisions differ.');
  }
  const pr = findPullRequest(run, pullRequest);
  if (pr?.number !== pullRequest.number || pr.state !== 'OPEN' || !pr.isDraft ||
      pr.baseRefName !== pullRequest.base || pr.headRefOid !== pullRequest.headRevision) {
    throw new Error(`GitHub draft #${pullRequest.number} must be open at published commit ${pullRequest.headRevision}.`);
  }

  const branch = git(run.worktree, ['symbolic-ref', 'HEAD'], 'Could not identify the worktree branch.').trim();
  const revision = git(run.worktree, ['rev-parse', 'HEAD'], 'Could not identify the worktree revision.').trim();
  if (branch !== `refs/heads/${run.branch}` || revision !== pr.headRefOid || checkoutChanges(run.worktree).length) {
    throw new Error(`Verification requires a clean run worktree at draft commit ${pr.headRefOid}.`);
  }
}

function promptFor(run, sources, baseline, workflow, comparison) {
  return `You are the independent post-build QA agent for this approved bite. Verify the published candidate in this checkout. Do not edit any committed files, tests, Git refs, or the index. Use isolated data and clean up temporary files.

First rerun the saved acceptance test command verbatim as a dedicated tool call with its original exit status. Then exercise the actual project entry point directly against a fresh fixture in separate tool calls. Follow the project's instructions for any applicable build or regression commands and use the freshly built executable for CLI-visible changes when the project calls for it. Verify the approved behavior and inspect relevant persisted effects across calls. Preserve the exit status of each command, including expected nonzero cases.

In checks, list the exact command typed for each direct exercise and any applicable project regression check in execution order. Include a command's expected exit code, expected behavior, and the behavior and persisted effects observed. The acceptance suite is recorded separately. Keep setup and inspection commands separate from the entry point commands so the exit status is visible. Report passed only if the saved acceptance suite and direct checks pass. Otherwise report failed or blocked with a specific summary of the failure or gap.

${workflowInstructions(workflow, comparison)}

Approved scope, instructions, and candidate:
${JSON.stringify({
    revision: run.pullRequest.headRevision,
    planItem: run.approval.planItem.text,
    expectedBehavior: run.approval.expectedBehavior,
    acceptanceCases: run.approval.acceptanceCases,
    projectInstructions: sources.instructions,
    selectedSkill: sources.skill,
    acceptanceCommand: baseline.command,
    baselineFailure: workflow === 'debug' ? { output: baseline.output, summary: baseline.summary } : undefined,
  }, null, 2)}
`;
}

function verifiedEvidence(run, baseline, { report, commands }, workflow, comparison) {
  const executed = commands.map((item) => executedCommand(item.command));
  const acceptanceIndex = executed.lastIndexOf(baseline.command);
  const acceptance = commands[acceptanceIndex];
  if (!acceptance || acceptance.exit_code !== 0) {
    throw new Error(acceptance
      ? `The saved acceptance suite exited ${acceptance.exit_code}. ${report?.summary ?? ''}`.trim()
      : 'QA did not run the saved acceptance command.');
  }
  if (report?.outcome !== 'passed' || !report.summary?.trim()) {
    throw new Error(report?.summary?.trim() || 'QA did not report successful entry point verification.');
  }
  const directChecks = report.checks?.filter((check) => check.command?.trim() !== baseline.command);
  if (!directChecks?.length) {
    throw new Error('QA must record a direct entry point exercise in addition to the acceptance suite.');
  }

  let previous = acceptanceIndex;
  const checks = directChecks.map(({ command, expectedExitCode, expected, observed, role }) => {
    const index = executed.indexOf(command?.trim(), previous + 1);
    const execution = commands[index];
    if (!execution || expectedExitCode !== execution.exit_code || !expected?.trim() || !observed?.trim()) {
      throw new Error(`QA check did not match a separate executed command with its expected status and observation. ${command}`);
    }
    previous = index;
    return { command: execution.command, role, expectedExitCode, exitCode: execution.exit_code,
      output: execution.aggregated_output, expected, observed };
  });
  return {
    stage,
    sourceRevision: run.pullRequest.headRevision,
    testFiles: baseline.testFiles,
    testCommand: baseline.command,
    command: acceptance.command,
    exitCode: acceptance.exit_code,
    output: acceptance.aggregated_output,
    checks,
    skillEvidence: skillEvidence(workflow, baseline, comparison, run.pullRequest.headRevision, checks, report.failurePathNotApplicable),
    summary: report.summary,
  };
}

export async function verifyRun(stateDir, runId) {
  const run = readRun(stateDir, runId);
  if (!run.pullRequest || !['draft-published', 'qa-verified'].includes(run.stage)) {
    throw new Error(`Run ${runId} is at ${run.stage}. Verification requires a published draft.`);
  }

  const sources = resolveInstructions(stateDir, runId);
  const workflow = workflowFor(sources.skill);
  checkPublishedHead(run);
  const previous = run.evidence.findLast((item) => item.stage === stage);
  if (run.stage === 'qa-verified' && previous?.sourceRevision === run.pullRequest.headRevision &&
      (!workflow || previous.skillEvidence?.workflow === workflow)) return run;

  const baseline = acceptanceBaseline(run);
  const attempt = {
    stage,
    number: run.attempts.filter((item) => item.stage === stage).length + 1,
    provider: 'codex-cli',
    sourceRevision: run.pullRequest.headRevision,
  };
  const running = saveRun(stateDir, {
    ...run,
    stage: 'qa-verifying',
    attempts: [...run.attempts, { ...attempt, status: 'running' }],
    blockedReason: null,
  });
  let evidence;
  try {
    let comparison;
    if (workflow === 'optimize' || workflow === 'refactor') {
      attempt.baselineReportPath = join(stateDir, 'verification-reports', runId, `${attempt.number}-baseline.json`);
      comparison = await collectComparisonBaseline(stateDir, run, sources, workflow, attempt.baselineReportPath);
      checkPublishedHead(run);
    }
    const session = await runCodexSession({ cwd: run.worktree, prompt: promptFor(run, sources, baseline, workflow, comparison), schema });
    const reportPath = join(stateDir, 'verification-reports', runId, `${attempt.number}.json`);
    if (!writeState(reportPath, session)) throw new Error('A verification report already exists for this QA attempt.');
    attempt.reportPath = reportPath;
    checkPublishedHead(run);
    evidence = verifiedEvidence(run, baseline, session, workflow, comparison);
  } catch (error) {
    saveRun(stateDir, {
      ...running,
      stage: 'draft-published',
      attempts: [...run.attempts, { ...attempt, status: 'failed', reason: error.message }],
      blockedReason: error.message,
    });
    throw error;
  }

  return saveRun(stateDir, {
    ...running,
    stage: 'qa-verified',
    attempts: [...run.attempts, { ...attempt, status: 'passed' }],
    evidence: [...run.evidence, evidence],
  });
}
