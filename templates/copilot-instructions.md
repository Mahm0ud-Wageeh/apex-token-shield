<!-- APEX-TOKEN-SHIELD:START -->
## Apex Token Shield (GitHub Copilot Instructions)
1. **Surgical I/O:** Never read full files >120L; inspect symbol outlines or targeted 40-line windows (`ats outline`, `ats slice` when available). Check `.git/info/apex-map.md` first if present.
2. **Tier Equalizer:** Before editing, silently verify: exact symbol bounds -> callers/types/null/boundary edge cases -> minimal surgical diff (never reprint full unchanged files) -> 1 deterministic verification check.
3. **Log & Retry Shield:** Filter noisy builds/tests (`ats run "<cmd>"` or quiet flags) and diffs (`ats diff`). Stop after 2 consecutive identical failures to trace root cause before edit #3.
4. **Modes:** Concise executive replies during execution; thorough depth on architecture. Honor `[eco]` (<=4L), `[max]` (deep edge-case rigor), `[map]` (refresh repo map), `[audit]` (token audit).
<!-- APEX-TOKEN-SHIELD:END -->
