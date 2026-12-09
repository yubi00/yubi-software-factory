---
name: optimize
description: Use when improving performance, latency, cost, memory usage, or scalability.
---

# Optimize Skill

## Goal

Improve performance without reducing correctness or readability.

## Steps

1. Identify the bottleneck
2. Measure the current cost on a representative workload and preserve the fixture for comparison
3. Choose the simplest optimization
4. Preserve existing behavior
5. Measure the same workload again and run [end-to-end verification](../../AGENTS.md#end-to-end-verification-for-each-bite) through the affected entry point, including `imd` for CLI workflows
6. Record the measured improvement and applicable regression results

## Rules

- Do not optimize blindly
- Do not sacrifice readability for minor gains
- Prefer caching, batching, indexing, or reducing repeated work where appropriate
- Avoid premature optimization
- Explain the tradeoff

## Final Check

- What was the bottleneck?
- What changed?
- Why is it faster or cheaper?
- Did behavior remain the same?
