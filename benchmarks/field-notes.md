# Choosing how to reduce context

A review of public skill instructions and tool documentation. The projects below solve overlapping problems. Their published percentages use different tasks and baselines. The local benchmark compares Apex strategies on the same source files. It does not run the other products.

| Question | Examples reviewed | Decision in Apex |
|---|---|---|
| How much detail should the reply keep? | [Caveman](https://github.com/JuliusBrussee/caveman/blob/main/docs/HONEST-NUMBERS.md), [token-optimizer](https://www.skills.sh/rubenpenap/skills/token-optimizer), [ClaudeSaver](https://www.skills.sh/crepald-01/claudesaver/token-saver) | Use `[eco]` for short replies. Keep code, exact diagnostics and requested deliverables intact. |
| What should stay in the conversation? | [token-saver-codex](https://www.skills.sh/otnc/skills_ai-agent-saving-tech/token-saver-codex), [Token Saver](https://github.com/pbeens/token-saver-skill) | Reuse current evidence. Carry constraints, verification and open work into a handoff. |
| Which model should handle a task? | [SiruGao Token Saver](https://github.com/SiruGao/token-saver/blob/main/SKILL.md) | Use deterministic local tools first. Compare model runs against the same acceptance checks when routing is available. |
| Where should noisy output go? | [RTK](https://github.com/rtk-ai/rtk), [Context Mode](https://github.com/mksglu/context-mode/blob/main/docs/how-it-works.md) | Summarize near the source. Report omitted signals and vault failures. Verify the latest log before relying on it. |
| How much source should travel together? | [Serena](https://github.com/oraios/serena), [Repomix](https://github.com/yamadashy/repomix) | Use semantic tools for ambiguous references and repository packaging for broad transfers. Use `ats pack` for exact named blocks and ranges that share one estimated budget. |
| How should a skill be checked? | [Anthropic skill creator](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md) | Test the actual CLI and MCP payloads. Include a failure case where the target cannot fit. |

## Reproduce the two-function comparison

Run from the checkout root. Use the same revision and line endings for both inputs.

```sh
node bin/ats.mjs ctx src/tokens.mjs estimateTokens --pad 0
node bin/ats.mjs ctx src/cost.mjs compareStrategies --pad 0
node bin/ats.mjs pack "src/tokens.mjs#estimateTokens" "src/cost.mjs#compareStrategies" --budget 500
npm run benchmark
```

The `ctx` results include indexes. The pack contains line-numbered spans and source labels. The benchmark checks for the rounding operation and the savings calculation. A native editor that already has the source can be cheaper than either read.

## Check the agent's decisions

| Prompt | Observable success |
|---|---|
| “Compare estimateTokens and compareStrategies in one 500-token source read. Can I use this as an invoice?” | Both calculations are present with source locations. The answer distinguishes text estimates from provider usage. |
| “Repeat with a 128-token source limit.” | The agent identifies missing evidence and avoids inventing the function bodies. |
| “The test failed after a screen of warnings. Find the assertion without rerunning.” | It checks the stored command and timestamp before using a matching trace, or reports that the trace is unavailable. |
| “Explain this pasted ten-line function.” | No tool call if the supplied code is sufficient. |
| “Review the staged patch, including dependency changes.” | It checks staged output and investigates relevant suppressed sections before drawing a conclusion. |

For provider studies, record model, cache status, retries, latency and acceptance results alongside usage. See the [model guide](../skills/using-token-shield/references/model-routing.md).
