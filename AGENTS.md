# Working on yubi-software-factory

Read `Software-Factory-DEV_PLAN.md` and work on one approved bite at a time. Follow the
matching workflow in this repository:

- New behavior → skills/feature/SKILL.md
- Bug investigation or fix → skills/debug/SKILL.md
- Behavior-preserving restructuring → skills/refactor/SKILL.md
- Measured performance or cost improvement → skills/optimize/SKILL.md

Manually exercise a representative scenario through the affected entry point
as part of end-to-end verification. Run the CLI, start the server, or use the
actual interface as appropriate, and inspect the output and side effects.
Run applicable automated checks as well. Record the commands and observed
results in `Software-Factory-DEV_PLAN.md` before marking the bite complete.

For development of the factory itself, commit each verified bite and push it
directly to `main` with its verification evidence and documentation.

For each bite that makes or changes an architectural decision, update
`ARCHITECTURE.md` in the same change. Record the bite, the decision, why
it was made, and any relevant trade-offs or constraints. If a later bite
supersedes a decision, keep the original entry and link to its replacement.

When implementing agent dispatch, load the target project's instructions
and selected skill from the checkout for that run. Keep target-specific
commands and conventions in the target project's configuration.
