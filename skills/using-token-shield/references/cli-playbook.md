# Reading code and recovering evidence

Use the project's supplied command in place of `ats` if needed. These examples run from the Apex Token Shield checkout.

## Read what can change the decision

```sh
ats ctx src/tokens.mjs "estimateTokens,isIgnoredPath" --pad 0
ats pack "src/tokens.mjs#estimateTokens" "src/cost.mjs#compareStrategies" --budget 500
ats search "recordSavings" src --max 8
ats map --stdout
```

- `ctx` accepts comma-separated names and inclusive line ranges. It can match a partial name. Verify the header before editing. With no target it returns a digest or up to 40 leading lines if no symbols are detected.
- `pack` takes 1–12 quoted references. Use an exact symbol, an inclusive `start:end` range or `~literal` for a unique matching line and its neighbors. Names and literal anchors are case sensitive. A contained block references the earlier result. Send an array of the same strings as `refs` to `ats_pack`. The default budget is 1,200 estimated tokens, allowed range 128–32,000. The limit covers returned text including labels. Leave room for the host's tool wrapper and tokenizer differences.
- `#2 over budget` means the second block was omitted. Later smaller blocks may fit. Use the reported line span to narrow it. `ambiguous symbol` calls for an explicit range. Syntax detection is heuristic. Use a language-aware tool when exact scope matters.
- `search` uses case-insensitive regex, checks up to 250 files and skips generated files in directory traversal. Scope the directory before raising the match limit. Use a native targeted search for excluded files.
- `ats diff` previews tracked, unstaged changes. Check `git status --short` for new files. Use `ats diff --staged` for the index. Inspect relevant suppressed changes separately before approving a review.

## Recover a failing assertion

```sh
ats run "npm test" --max-lines 25 --budget 500
ats vault info
ats vault grep "AssertionError" 5
ats vault tail 15
```

`run` executes a shell command with CI enabled and returns its exit code. Use only commands within the task. It captures stdout then stderr, so apparent order can differ from event order. If saving succeeded, check the vault timestamp and command first. Another run can replace the latest log.

`ats filter` reads stdin without vaulting. Piping can mask the upstream exit code. MCP `ats_filter` attempts to save truncated input and cannot undo the cost of text already in chat. Avoid sending or storing sensitive logs. Query only the missing diagnostic.

Use `--private` on `run` or `filter` to skip ledger and vault writes. Add `--budget 500` to bound even one large line. A previous vault entry stays in place.

## Diagnose overhead

Use `ats doctor` for installation issues, `ats audit` to locate large rules, `ats gain` for local estimates and `ats cost FILE SYMBOL` for an uncached scenario. A short native read may be cheaper. Include extra calls, retries and missing evidence in any comparison.

For a new thread, `ats handoff --note "Recheck parser after range fix"` prints a draft. Review it against current changes and append the last verified result. Only add `--write` when a saved file is wanted.
