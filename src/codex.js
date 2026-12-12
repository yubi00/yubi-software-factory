import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function isFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile();
}

function codexCommand() {
  if (process.platform !== 'win32') return ['codex'];

  for (const path of (process.env.PATH ?? '').split(delimiter)) {
    const directory = path.trim().replace(/^"|"$/g, '');
    if (!isAbsolute(directory)) continue;
    const executable = join(directory, 'codex.exe');
    if (isFile(executable)) return [executable];

    // The npm installation exposes a .cmd shim. Launch its Node entry point without a shell.
    const npmEntry = join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (isFile(npmEntry)) return [process.execPath, npmEntry];
  }
  throw new Error('Could not find Codex CLI on PATH. Install the Codex CLI and sign in before dispatching an agent.');
}

export function normalizeCommand(command) {
  return command.replace(/\\+/g, '/').replace(/\s+/g, ' ').trim();
}

export function recordedCommand(commands, command) {
  const expected = typeof command === 'string' && normalizeCommand(command);
  return expected && commands.findLast((item) =>
    typeof item.command === 'string' && normalizeCommand(item.command).includes(expected));
}

export function executedCommand(display) {
  const wrapped = /^(?:"[^"]+"|\S+) (?:-Command|-lc|-c) (.+)$/is.exec(display)?.[1];
  if (!wrapped) return display.trim();

  // Codex renders the shell argument with adjacent single- and double-quoted segments.
  const parts = [...wrapped.matchAll(/'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|([^\s'"\\]+)/gs)];
  if (parts.map(([token]) => token).join('') !== wrapped) return display.trim();
  return parts.map(([, single, double, escaped, bare]) =>
    single ?? double?.replace(/\\(["\\$`])/g, '$1') ?? escaped ?? bare).join('').trim();
}

export async function runCodexSession({ cwd, prompt, schema }) {
  const [file, ...prefix] = codexCommand();
  const windowsSandbox = process.platform === 'win32' ? ['-c', 'windows.sandbox=unelevated'] : [];
  const args = [...prefix, '-a', 'never', 'exec', '--sandbox', 'workspace-write', '--ephemeral',
    '--ignore-user-config', '--ignore-rules', '--json', '--color', 'never',
    '-c', 'sandbox_workspace_write.network_access=false', ...windowsSandbox,
    '--output-schema', fileURLToPath(schema), '-'];
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;

  const output = await new Promise((resolve, reject) => {
    const child = execFile(file, args, { cwd, env, timeout: 300_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        if (error.killed) return reject(new Error('Codex session exceeded the five-minute limit.'));
        if (error.code === 'ENOENT') return reject(new Error('Could not find Codex CLI on PATH.'));
        const detail = stderr.trim() || stdout.trim() || error.message;
        const retryable = Number.isInteger(error.code)
          && /\b(?:502 Bad Gateway|503 Service Unavailable|504 Gateway Timeout|stream disconnected)\b/i.test(detail)
          && !/"type"\s*:\s*"(?:command_execution|file_change)"/.test(stdout);
        reject(Object.assign(new Error(`Codex session failed. ${detail.slice(-2000)}`), { retryable }));
      });
    // execFile reports launch and early-exit failures through its callback.
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });

  let events;
  try {
    events = output.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line));
  } catch (error) {
    throw new Error('Codex returned invalid JSONL.', { cause: error });
  }
  const completed = events.filter((event) => event.type === 'item.completed').map((event) => event.item);
  const response = completed.findLast((item) => item?.type === 'agent_message');
  if (!response) throw new Error('Codex finished without a structured report.');

  let report;
  try {
    report = JSON.parse(response.text);
  } catch (error) {
    throw new Error('Codex returned an invalid structured report.', { cause: error });
  }
  const commands = completed.filter((item) => item?.type === 'command_execution' && Number.isInteger(item.exit_code));
  return { report, commands };
}
