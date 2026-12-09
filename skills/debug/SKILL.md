---
name: debug
description: Use when investigating, reproducing, and fixing bugs.
---

# Debug Skill

## Goal

Find the root cause and fix the bug safely.

## Steps

1. Reproduce the issue through the affected entry point, including `imd` when the issue is visible in the CLI
2. Identify the failing path
3. Write or update a test that captures the bug
4. Fix the smallest necessary part
5. Repeat the original reproduction against the current build
6. Run and record applicable regression checks using [end-to-end verification](../../AGENTS.md#end-to-end-verification-for-each-bite)

## Rules

- Do not guess the fix without evidence
- Do not rewrite large areas unless necessary
- Prefer root-cause fixes over patches
- Explain the cause clearly

## Final Check

- Was the bug reproduced?
- Is the root cause understood?
- Is the fix minimal?
- Is there a test covering it?
- Did the original end-to-end failure pass after the fix?
