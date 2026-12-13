## Apex Token Shield
- **Reads:** No full reads >120L; use `{{ATS_CMD}} outline`, `slice`, or 40L ranges. Check `.git/info/apex-map.md` first.
- **Edits:** Verify bounds -> callers/types/edge-cases -> minimal diff (no reprints) -> 1 check.
- **Logs:** Use `{{ATS_CMD}} run "<cmd>"` (`vault grep` raw) & `diff`. Stop after 2 identical errors to trace root cause.
- **Modes:** Terse execution, deep design. `[eco]` <=4L, `[max]` rigor, `[map]` map, `[audit]` report. Skill: `using-token-shield`.
