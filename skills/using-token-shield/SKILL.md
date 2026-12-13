---
name: using-token-shield
description: Use when starting multi-file tasks, exploring unfamiliar repositories, debugging noisy build or test failures, operating under tight context budgets, or handling [eco], [max], [map], or [audit] mode tags.
---

# Apex Token Shield

Cut 70%–95% of context waste from blind reads, noisy logs, and retry loops while enforcing first-pass precision across all model tiers.

**Violating the letter of these rules is violating the spirit of these rules.**

## Execution Contract

0. **Bootstrap:** If `ats` is missing, run `npx -y github:Mahm0ud-Wageeh/apex-token-shield`.
1. **Repo Map:** Read `.git/info/apex-map.md` (or `.agents/apex-map.md`); if absent, run `ats map`.
2. **Surgical I/O:** Never read full files >120L. Run `ats outline <file>` or `ats search "<pat>"`, then inspect exact bounds via `ats slice <file> <symbol>` or ranged `read_file`.
3. **4-Point Pre-Edit Gate:**
   - Confirm exact signature & bounds from source.
   - Check callers, types, null/empty inputs, and cross-platform edge cases.
   - Apply minimal diff (no full-file reprints in chat).
   - Run 1 check via `ats run "<cmd>"`.
4. **2-Strike Circuit Breaker:** After 2 identical failures, STOP editing. Query `ats vault grep "<err>"` or slice the failing frame before fix #3.
5. **Subagent Isolation:** Delegate >5-file discovery to an isolated subagent returning <=15 lines.

## Quick Reference (`ats`)

| Goal | Command |
|---|---|
| Repo memory (`<=60L`) | `ats map` |
| Symbol skeleton | `ats outline <file\|dir>` |
| Exact symbol block | `ats slice <file> <symbol\|start:end>` |
| Scoped search | `ats search "<pattern>" [dir]` |
| Filtered run + Vault | `ats run "<cmd>"` / `ats vault grep "<pat>"` |
| Lockfile-safe diff | `ats diff` |
| Bloat & savings report | `ats audit` / `ats gain` |

See `references/cli-playbook.md` for advanced recipes.

## Rationalization Counter-Table

| Excuse | Reality |
|---|---|
| "Read full file to be safe" | 1,500L pollutes every turn. `outline` + `slice` saves 95% tokens. |
| "Run test suite raw" | `ats run` keeps all failures and stores raw logs in Vault. |
| "One quick guess fix" | Retry #3 triples burn. Stop at strike 2 and trace root cause. |

## Red Flags — STOP
- Reading >120L without an outline or line range
- Reprinting full modified files in chat
- Editing before checking callers and edge cases
- Third edit on the same error without root-cause trace
