import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const usage = 'Usage: node todo.mjs --data <file> add <title> | list';

function readTasks(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function saveTasks(path, tasks) {
  const pending = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(pending, `${JSON.stringify(tasks, null, 2)}\n`, { flag: 'wx' });
    renameSync(pending, path);
  } finally {
    rmSync(pending, { force: true });
  }
}

try {
  const { values, positionals } = parseArgs({
    options: { data: { type: 'string' } },
    allowPositionals: true,
  });
  const [command, ...args] = positionals;
  if (!values.data?.trim() || !command) throw new Error(usage);

  switch (command) {
    case 'add': {
      const title = args[0]?.trim();
      if (args.length !== 1 || !title) throw new Error('Supply one nonblank title to add.');

      const tasks = readTasks(values.data);
      const id = (tasks.at(-1)?.id ?? 0) + 1;
      tasks.push({ id, title, completed: false });
      saveTasks(values.data, tasks);
      console.log(`Added task ${id}`);
      break;
    }
    case 'list': {
      if (args.length) throw new Error('The list command takes no arguments.');

      const tasks = readTasks(values.data);
      if (!tasks.length) console.log('No tasks yet.');
      for (const task of tasks) {
        console.log(`${task.id} [${task.completed ? 'x' : ' '}] ${task.title}`);
      }
      break;
    }
    default:
      throw new Error(`Unknown command "${command}".\n${usage}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
