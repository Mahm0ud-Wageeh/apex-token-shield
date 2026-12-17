---
name: using-token-shield
description: Use when reading code, running builds or tests, or diffing in a repository under a token or context budget, and when handling [eco] or [max] mode tags.
---

# Apex Token Shield

The agent pays for its whole context every turn: a token appended to history is billed once per remaining turn, and every extra tool call re-bills the entire context. Cut cost by making each call return less, never by making more calls return small things.

**Substitute the call. Never add one.**

## The rule

| Instead of | Run |
|---|---|
| Reading a whole file to edit one function | `ats ctx <file> <symbol>` |
| Reading a whole file to understand it | `ats ctx <file>` |
| `ats outline` then `ats slice` | `ats ctx <file> <symbol>` |
| `npm test` / `pytest` / `cargo build` | `ats run "<cmd>"` |
| `git diff` | `ats diff` |
| Piping any noisy command | `cmd 2>&1 \| ats filter` |
| Walking ten files to learn the layout | `ats map` |

## Execution contract

1. Read with `ats ctx`. A whole file only under 150 lines or when every line matters.
2. Before editing: confirm bounds from source, check callers and boundary inputs, apply a minimal diff, never reprint unchanged files.
3. Check once with `ats run "<cmd>"`.
4. After two identical failures, stop editing: `ats vault grep "<err>"` for the raw trace, then fix the cause.
5. More than five files of discovery: delegate it, keep the summary under 15 lines.

## Tags

`[eco]` at most 4 lines, no commentary. `[max]` exhaustive edge-case verification, I/O still surgical.

## Rationalization counter-table

| Excuse | Reality |
|---|---|
| "Outline first, then slice" | Two calls bill the whole context twice. One `ats ctx` returns the same block. |
| "Read it all to be safe" | Past 150 lines it is re-billed every remaining turn. |
| "The raw log is clearer" | `ats run` keeps every failure and vaults the rest; `ats vault grep` gets it back. |
| "One more retry will fix it" | The third attempt costs more than the first two. Stop at two. |
| "More rules will help" | The always-on block is billed every turn. Keep it under 70 tokens. |

## Red Flags — STOP
- Two calls where one would do
- Reading past 150 lines without a target
- Reprinting a whole file after an edit
- Editing before checking callers and edge cases
- A third edit on the same error with no root-cause trace

See `references/cli-playbook.md` for recipes and the measured numbers behind each rule.
