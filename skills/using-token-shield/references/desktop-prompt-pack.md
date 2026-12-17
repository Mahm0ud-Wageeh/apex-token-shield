# Desktop & Non-CLI App Setup Guide

Apex Token Shield works everywhere — even when you never open a terminal. Pick the setup that matches your desktop app:

## Option A — Native MCP Tools in Desktop Apps (Zero Terminal Needed)

Register the built-in zero-dependency MCP server (`ats mcp`) automatically:

```bash
npx -y github:Mahm0ud-Wageeh/apex-token-shield --all --with-mcp
```

Or add this snippet manually to your desktop app's MCP config (`claude_desktop_config.json`, `~/.cursor/mcp.json`, `~/.codeium/windsurf/mcp_config.json`, or `~/.gemini/antigravity/mcp_config.json`):

```json
{
  "mcpServers": {
    "apex-token-shield": {
      "command": "node",
      "args": ["<PATH_TO_HOME>/.apex-token-shield/bin/ats.mjs", "mcp"]
    }
  }
}
```

Once connected, your desktop app gets 8 native surgical tools with zero shell spawning:
- `ats_ctx` — 1-call file/symbol(s)/range(s) read + index (code, JSON, YAML, SQL, CSS, HTML/Vue/Svelte)
- `ats_search` — symbol-annotated search skipping lockfiles & build dirs
- `ats_diff` — compact git diff suppressing lockfile noise
- `ats_map` — compact <=60-line repo map
- `ats_filter` — compress pasted build/test logs (auto-vaults full raw log when truncated)
- `ats_vault` — query the saved raw log (`info`, `grep`, `tail`, `head`) without re-running
- `ats_handoff` — generate a <=250-token handoff brief to reset a bloated chat cleanly
- `ats_cost` — honest multi-turn billed-token cost check

## Option B — Pure Chat / Desktop Apps (ChatGPT, Claude Web/Projects, Gemini App/Gems)

Copy the ultra-compact block (<120 tokens) from `templates/desktop-custom-instructions.md` into your app's **Custom Instructions / Project Instructions / Gem Instructions**:

```markdown
- Minimize billed tokens: keep replies crisp, structured, and free of filler; never repeat my prompt or reprint unchanged files/code.
- When MCP `ats_*` tools are available, use `ats_ctx` (1 call) for code reads, `ats_search` for lookup, `ats_diff` for diffs, and `ats_filter` for logs.
- Ask for only the target function or error lines instead of full files (>150L) or lockfiles.
- Stop after 2 failed attempts on the same issue and ask for the exact root-cause trace before retrying.
- Tags: `[eco]` <=4 lines, direct answer only. `[max]` exhaustive edge-case check, still zero filler.
```

## Desktop Habits That Cut Quota Burn Immediately

1. **Never paste whole files or lockfiles** into chat — paste only the target function + error stack trace (or let MCP `ats_ctx` fetch it).
2. **Start a fresh chat when switching tasks** — old attachments are re-billed on every single follow-up message.
3. **Batch questions** — ask 3 related questions in 1 message instead of 3 sequential turns (cuts context re-billing by ~3×).
4. **Use `[eco]`** for quick lookups, translations, and shell/code one-liners.
