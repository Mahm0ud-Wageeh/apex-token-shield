# Real API Billing Proof (Reproducible Harness)

`npm run benchmark` runs 100% offline with zero network calls and separates measured tool output from modelled multi-turn session cost.

To verify real provider-billed `input_tokens`, `output_tokens`, and cache hits directly from **Anthropic**, **Google Gemini**, or **OpenAI** API responses, run the reproducible live harness:

```bash
# Pick any provider key you already have:
ANTHROPIC_API_KEY="sk-ant-..." npm run benchmark:api -- --write
GEMINI_API_KEY="AIza..."       npm run benchmark:api -- --write
OPENAI_API_KEY="sk-..."        npm run benchmark:api -- --write

# Optional: override the model
ATS_BENCH_MODEL="claude-sonnet-4-5" ANTHROPIC_API_KEY="..." npm run benchmark:api -- --write
```

## What the harness measures

1. **Baseline call:** sends the full `src/code-intel.mjs` module + 181-line test log + identical question.
2. **Shielded call:** sends one `ats ctx src/code-intel.mjs contextBundle,parseJsonSymbols` call + `ats filter` output + identical question.
3. **Output:** prints the provider's exact JSON `usage` token counts — never estimated, never blended — and appends the verified Markdown table below when `--write` is passed.

> **Honesty policy:** This repository never publishes fabricated API numbers. Run `npm run benchmark:api -- --write` with your own key to record verified live rows for your model tier.
