import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function readState(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`Could not parse the state file at "${path}".`, { cause: error });
    throw error;
  }
}

export function writeState(path, value, { replace = false } = {}) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const pending = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(pending, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
    if (replace) renameSync(pending, path);
    else linkSync(pending, path);
    return true;
  } catch (error) {
    if (!replace && error.code === 'EEXIST') return false;
    throw error;
  } finally {
    rmSync(pending, { force: true });
  }
}
