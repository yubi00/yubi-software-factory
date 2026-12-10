import { createHash, randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const schemaVersion = 1;

function recordPath(stateDir, runId) {
  if (!/^[0-9a-f]{64}$/.test(runId)) throw new Error('Invalid run ID. Use the ID printed by start.');
  return join(stateDir, 'runs', `${runId}.json`);
}

export function readRun(stateDir, runId) {
  const path = recordPath(stateDir, runId);
  let contents;
  try {
    contents = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Run ${runId} was not found in "${stateDir}".`);
    throw error;
  }

  let record;
  try {
    record = JSON.parse(contents);
  } catch (error) {
    throw new Error(`Could not parse the run record at "${path}".`, { cause: error });
  }
  if (record?.schemaVersion !== schemaVersion || record.runId !== runId) {
    throw new Error(`Unrecognized run record at "${path}".`);
  }
  return record;
}

export function createRun(stateDir, approval) {
  const { repo, baseRevision, planPath, phase, bite } = approval;
  const identity = JSON.stringify([repo, baseRevision, planPath, phase, bite]);
  const runId = createHash('sha256').update(identity).digest('hex');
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

  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const pending = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(pending, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
    // Publish a complete file without replacing an existing run, including after a concurrent start.
    linkSync(pending, path);
    return record;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const existing = readRun(stateDir, runId);
    if (!isDeepStrictEqual(existing.approval, approval)) {
      throw new Error(`Run ${runId} already exists with different approval details.`);
    }
    return existing;
  } finally {
    rmSync(pending, { force: true });
  }
}
