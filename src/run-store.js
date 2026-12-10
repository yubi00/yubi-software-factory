import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readState, writeState } from './state-files.js';

const schemaVersion = 1;

function recordPath(stateDir, runId) {
  if (!/^[0-9a-f]{64}$/.test(runId)) throw new Error('Invalid run ID. Use the ID printed by start.');
  return join(stateDir, 'runs', `${runId}.json`);
}

function findRun(stateDir, runId) {
  const path = recordPath(stateDir, runId);
  let record;
  try {
    record = readState(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  if (record?.schemaVersion !== schemaVersion || record.runId !== runId) {
    throw new Error(`Unrecognized run record at "${path}".`);
  }
  return record;
}

export function readRun(stateDir, runId) {
  const record = findRun(stateDir, runId);
  if (!record) throw new Error(`Run ${runId} was not found in "${stateDir}".`);
  return record;
}

function checkApproval(record, approval) {
  if (!isDeepStrictEqual(record.approval, approval)) {
    throw new Error(`Run ${record.runId} already exists with different approval details.`);
  }
  return record;
}

export function reserveRun(stateDir, approval) {
  const { repo, baseRevision, planPath, phase, bite } = approval;
  const identity = JSON.stringify([repo, baseRevision, planPath, phase, bite]);
  const runId = createHash('sha256').update(identity).digest('hex');
  const existing = findRun(stateDir, runId);
  if (existing) checkApproval(existing, approval);

  const activePath = join(stateDir, 'active.json');
  if (!writeState(activePath, { runId })) {
    const active = readState(activePath);
    if (active.runId !== runId) throw new Error(`Factory is busy with active run ${active.runId}.`);
  }

  if (existing) return existing;
  const path = recordPath(stateDir, runId);
  const timestamp = new Date().toISOString();
  const record = {
    schemaVersion,
    runId,
    approval,
    branch: null,
    worktree: null,
    stage: 'validated',
    attempts: [],
    evidence: [],
    pullRequest: null,
    blockedReason: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  if (writeState(path, record)) return record;
  return checkApproval(readRun(stateDir, runId), approval);
}

export function saveRun(stateDir, record) {
  const updated = { ...record, updatedAt: new Date().toISOString() };
  writeState(recordPath(stateDir, record.runId), updated, { replace: true });
  return updated;
}
