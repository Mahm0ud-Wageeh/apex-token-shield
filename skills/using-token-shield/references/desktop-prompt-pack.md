# Desktop and chat

## Plain chat

Copy this block into project instructions or include it in one prompt.

```text
Use what I already provided. Ask for the smallest missing excerpt, with its path and line numbers if relevant. Preserve exact errors and code. Say which checks you ran and what remains uncertain. Avoid repeating unchanged text. [eco] aims for four lines. [max] checks edge cases.
```

For a bug report, include the expected result, actual result, failing assertion and nearby code. Remove private values. If only a summary is available, mark any inference and name the detail needed to confirm it.

## Local MCP

If the client supports stdio, point it at Node and the absolute path to the installed CLI. Example for clients using an `mcpServers` JSON object, using a placeholder path to replace.

```json
{
  "mcpServers": {
    "apex-token-shield": {
      "command": "node",
      "args": ["/absolute/path/to/bin/ats.mjs", "mcp"]
    }
  }
}
```

Use absolute source paths when the server starts outside your project. Check the client's available tools before calling them. No shell command runner is exposed by the server.

| Request | Tool and example arguments |
|---|---|
| Read a function | `ats_ctx` `{"path":"src/tokens.mjs","target":"estimateTokens","pad":0}` |
| Gather two blocks | `ats_pack` `{"refs":["src/tokens.mjs#estimateTokens","src/cost.mjs#compareStrategies"],"budget":500}` |
| Find callers | `ats_search` `{"pattern":"estimateTokens","dir":"src","max":6}` |
| Review staged edits | `ats_diff` `{"args":["--staged"]}` |
| Orient without saving | `ats_map` `{"write":false}` |
| Summarize supplied output | `ats_filter` `{"text":"FAIL checkout","maxLines":12,"budget":400,"private":true}` |
| Check latest saved log | `ats_vault` `{"action":"info"}` |
| Draft a handoff | `ats_handoff` `{"note":"Verify checkout","write":false}` |
| Model a read | `ats_cost` `{"path":"src/tokens.mjs","symbol":"estimateTokens"}` |

A truncated MCP filter result can store raw text locally. Check that a vault entry belongs to this task before quoting it or sharing a handoff.
