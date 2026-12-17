# Multi-Model Token & Strength Playbook

Every frontier model family bills and behaves differently. Real token savings come from matching each task to the model's billing economics and cognitive strengths — not treating every model identically.

## 1. Model Economics Cheat Sheet

| Model Family | Highest Cost Driver | Biggest Saving Lever | Best Role in a Multi-Model Workflow |
|---|---|---|---|
| **Claude** (Opus / Sonnet / Haiku) | Output tokens (~5× input) & uncached prefixes | Keep prefix static for **prompt caching (~90% off)**; ruthless output brevity; offload scans to **Haiku** | Architecture, nuanced code edits, deep code review (Sonnet/Opus); fast file triage & summaries (Haiku) |
| **Gemini** (Pro / Flash / Flash-Lite) | Context tier jumps (e.g. >200k) & bloated history | Offload bulk reading, repo mapping, and log digestion to **Flash / Flash-Lite**; keep threads focused | Large-context synthesis & multimodal/UI inspection (Pro); ultra-cheap parallel fan-out & extraction (Flash/Flash-Lite) |
| **OpenAI / Codex** (GPT-5 / o-series / mini) | **Reasoning tokens billed as output** | Tightly scoped prompts + strict **stop-at-2-failures** rule; prevent vague open-ended loops | Hard algorithmic debugging, formal verification, patch generation; fast utility/search tasks (mini) |
| **Open / Local Models** (Qwen, DeepSeek, Llama) | Context degradation past 16k–32k | Aggressive context pruning (`ats ctx`, `ats filter`, `ats map`) to keep working set tiny and sharp | Zero-marginal-cost drafting, linting triage, local test-log compression, boilerplate |

## 2. Universal Rules That Multiply Savings Across ALL Models

1. **Prefix Stability (Cache-Friendly Prompting):**
   - Put static instructions, repo maps, and schemas at the **start** of a session and never mutate them turn-to-turn.
   - Put dynamic inputs (diffs, errors, line ranges) at the **end**.
   - Don't inject timestamps or dynamic stats into always-on system rules — that invalidates prompt caches every turn.

2. **Output Discipline (The Hidden Multiplier):**
   - Output tokens cost **3× to 5×** input tokens across every major provider, AND every output token becomes an input token on every future turn!
   - Never reprint full files after editing; emit minimal diffs or concise summaries.
   - Use `[eco]` when you only need the answer or patch (<=4 lines).

3. **Tiered Delegation (Small Model Reads, Frontier Model Decides):**
   - **Wrong:** Frontier model opens 12 files sequentially (12× full-context re-bills at frontier rates).
   - **Right:** Small/fast model (Haiku / Flash-Lite / mini) reads or searches in parallel and returns a **<=15-line evidence brief** (file paths, line numbers, exact signatures), then the frontier model makes 1 surgical edit.

4. **Session Compaction & Hygiene:**
   - When switching from Feature A to Feature B, start a fresh session (or run `/compact` / summarize) so Feature A's dead tool outputs aren't re-billed on every turn of Feature B.
   - Audit always-on rules (`ats audit`) and keep global MCP server schemas lean/lazy-loaded so idle tools don't burn thousands of tokens per turn.
