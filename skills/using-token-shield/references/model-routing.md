# Model choice and measurement

Stay with the user's chosen model and data boundary. An agent may lack model selection, delegation or usage telemetry. State that limitation when it affects the answer.

## Decide by the cost of being wrong

| Task | Decision |
|---|---|
| Locate a symbol, count failures, remove duplicates | Use deterministic tools locally. |
| Classify many independent snippets | If permitted, pilot a cheaper model on a representative sample. Check missed cases and duplicate work before scaling. |
| Resolve conflicting evidence, change a contract, or diagnose intermittent failures | Keep the necessary context together. Verify against callers and tests. Escalate model capability only if available and justified. |
| Resume after context pressure | Preserve goal, constraints, file and line references, decisions, failed attempts and the next check. Revalidate stale state. |

When delegation is authorized and useful, give a bounded question with a stop condition. Ask for paths, line ranges, exact evidence and uncertainty. Include the delegate's input, output, and coordination in the comparison.

## Compare equivalent runs

1. Fix the task, revision, model, tools and acceptance checks. Compare against the existing workflow, including native range reads if already used.
2. Record completion, failed checks, retries, elapsed time, tool text, and available usage counters. Compare cold and warm runs separately. Reject apparent savings that lose required evidence.
3. Keep reusable instructions and schemas stable where practical. Put varying inputs later. Verify cache usage in the provider response.
4. For cost, use the selected model's current rates and disjoint usage categories. Avoid counting cached input or reasoning twice. Include cache writes, storage and tool charges where applicable. Report unknowns when counters are unavailable.

| Provider | Check before estimating |
|---|---|
| [OpenAI](https://platform.openai.com/docs/guides/prompt-caching) | Inspect cached input within prompt usage. A shared session alone cannot confirm a hit. |
| [Claude](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) | Separate cache creation, cache reads and uncached input. |
| [Gemini](https://ai.google.dev/gemini-api/docs/caching) | Check usage metadata for reuse and account for any explicit cache storage. |
| Local runtime | Compare prompt processing time, generation time and peak memory on the same hardware. |

`ats cost` assumes full history replay without caching. `ats gain` compares estimated tool text with a raw baseline. Neither observes provider billing or subscription quotas.
