# Working on yubi-software-factory

Read DEV_PLAN.md and work on one approved bite at a time. Follow the
matching workflow in this repository:

- New behavior → skills/feature/SKILL.md
- Bug investigation or fix → skills/debug/SKILL.md
- Behavior-preserving restructuring → skills/refactor/SKILL.md
- Measured performance or cost improvement → skills/optimize/SKILL.md

Verify the bite through the factory's own entry point where applicable.
Record the commands and observed results in DEV_PLAN.md before marking
the bite complete.

When implementing agent dispatch, load the target project's instructions
and selected skill from the checkout for that run. Keep target-specific
commands and conventions in the target project's configuration.