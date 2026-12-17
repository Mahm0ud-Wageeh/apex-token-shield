---
name: using-token-shield
description: Use when working in any AI desktop app, IDE agent, or CLI under a token, quota, or context budget — covering bounded reads, MCP/native tools, noisy logs, multi-model routing, and [eco]/[max] tags.
---

# Apex Token Shield

Every turn re-bills the whole context: early bloat is paid on every remaining turn, and extra round-trips re-bill everything. Return less per call and batch parallel calls — never split one read into two.

**Substitute the call. Never add one.**

## Cheapest path by environment

| Environment | Best 1-call read | Logs / diffs |
|---|---|---|
| **Desktop / Chat App** (Claude, ChatGPT, Gemini) | MCP `ats_ctx`; else request target symbol/error lines only | MCP `ats_filter` / `ats_diff`; skip lockfiles & raw logs |
| **IDE / Native Agent** (Antigravity, Cursor, Windsurf, Claude Code) | Native line-range read, MCP `ats_ctx`, or `ats ctx` | `ats run "<cmd>"`, `ats diff`, `cmd 2>&1 \| ats filter` |
| **CLI Agent** | `ats ctx <file> [sym1,sym2\|s:e]` | `ats run`, `ats diff`, `ats vault`, `ats handoff`, `ats map` |

## Contract

1. **Bounded 1-call reads:** Use `ats ctx`, MCP `ats_ctx`, or native line-range reads. Full files only <150 lines.
2. **Parallel batching:** Run independent reads/searches in one turn.
3. **Prefix cache:** Keep rules/prefix static; use `ats handoff` (or MCP `ats_handoff`) to start a fresh thread cleanly when shifting tasks.
4. **Surgical edits:** Check callers/edges first, apply minimal diffs, never reprint unchanged files.
5. **Stop at two:** After 2 identical failures, stop editing and trace root cause (`ats vault grep "<err>"`).
6. **Delegate >5-file discovery:** Use a fast/cheap subagent; cap summary at 15 lines.

## Multi-model strengths

- **Claude:** Output bills ~5× input (be terse); keep prefix static (90% cache hit); offload scans to Haiku.
- **Gemini:** Offload bulk scans/digests to Flash/Flash-Lite; avoid unnecessary bloat past 200k.
- **OpenAI / Codex:** Reasoning bills as output — scope tightly, stop at 2 failures, delegate boilerplate to mini.

## Tags
`[eco]` <=4 lines, zero filler. `[max]` exhaustive edge-case check, surgical I/O.

## Rationalization counter-table

| Excuse | Reality |
|---|---|
| "Outline then slice" | Two calls re-bill full context twice. One `ats ctx` wins. |
| "No terminal here" | Prefix caching, MCP `ats_*`, brevity, and bounded pastes still cut burn. |
| "Read it all" | Past 150 lines it re-bills every remaining turn. |
| "One more retry" | Attempt 3 costs more than 1+2. Stop at two and trace. |

## Red Flags — STOP
- Two sequential calls where one call or parallel batch works
- Reading >150 lines or lockfiles without a target
- Reprinting unchanged files after an edit
- A third edit on the same error without root-cause trace

Refs: `references/cli-playbook.md`, `references/model-routing.md`, `references/desktop-prompt-pack.md`.
