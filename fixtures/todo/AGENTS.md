# Working on the to-do fixture

Use Node.js 22 or later. The entry point is `node todo.mjs --data <file>`.
Use a fresh temporary data file when verifying a bite. Run the acceptance cases
through the CLI and check that `add` and `list` still work across processes.

Put acceptance tests in `test/`. Use Node's built-in test runner where it can
launch child processes. In the Windows Codex sandbox, use a PowerShell test
script that invokes `node todo.mjs` directly for each CLI call. Run that script
from PowerShell and preserve its failing exit status when a case fails.
