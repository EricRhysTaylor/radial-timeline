# Friday Release Gate

- Version: 9.0.1
- Branch: codex/2026-12-18-spend-910
- Upstream: (none)
- Baseline: origin/main merge-base (054f64f1)
- Risk Level: Low

## Files Changed
- src/ai/activity/AiActivityStatusBar.test.ts
- src/ai/activity/AiActivityStatusBar.ts
- src/ai/activity/aiActivity.ts
- src/ai/activity/aiActivityText.ts
- src/ai/activity/aiSpend.test.ts
- src/ai/activity/aiSpend.ts
- src/ai/runtime/aiClient.activity.test.ts
- src/ai/runtime/aiClient.ts
- src/i18n/locales/en.ts
- src/main.ts
- src/styles/ai-activity.css
- Major systems touched: src(11)

## Recent Commits
- aa75a9ed8 2026-12-18 Keep Stop still on the first estimate and exclude locally rejected missing keys
- 6cef2e14b 2026-12-18 Merge #217 into the spend meter and charge only the sending job
- 054f64f16 2026-12-18 Merge pull request #217 from EricRhysTaylor/codex/2026-12-17-finish-910
- 4fd51db6a 2026-12-17 AI spend meter: fixes to today's bar from the second fresh review
- d58d9de39 2026-12-17 Record 9.1.0 follow-up checks and document saga and chapter safeguards
- bb5410ec0 2026-12-17 Keep paid work on Stop and attribute provider calls to the sending job
- 9477dd318 2026-12-17 Resolve mapped classes and saga callbacks and protect existing scenes from chapter inheritance
- 3a87da208 2026-12-17 Merge main (9.1.0 verification, PR 216) into the AI spend meter
- baf28d4ec 2026-12-17 AI spend meter: today's total as a bar, with the run as a part of the day
- 8eaa32b5b 2026-12-17 Merge pull request #216 from EricRhysTaylor/codex/2026-12-17-verify-910
- d70410abe 2026-12-17 AI spend meter: fixes from the fresh review
- 3994dcc18 2026-12-17 Record 9.1.0 verification and separate Saga and AI activity in release notes

## Validation Gates
- API feature audit: Pass (182ms)
- Model coverage: Pass (93ms)
- CSS duplicates: Pass (105ms)
- Shipped assets: Pass (103ms)
- Production build: Pass (15.6s)
  Build copied to: build
  Production build complete!
- Code quality: Pass (600ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (785ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (13.5s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (30.9s)
  [obsidian-lint] 0 problems (0 errors, 0 warnings) across 0 files — report-only
- CSS drift: Pass (699ms)
  [css-drift] 437 warnings (baseline 437), 0 failures · full list: .gate-logs/css-drift-report.txt
- Unused CSS ratchet: Pass (1.6s)
  distinct classes: 4015 | no exact TS producer: 208 | dynamic-prefix producer: 194 | obsidian-core-looking: 14 | HARD UNUSED (non-core): 0
  hard-unused by file:
  ✅ Unused CSS ratchet held (0 <= baseline 0).
- Compliance: Pass (1.8s)
  Compliance: 12 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
- Spec coverage: Pass (254ms)
  Allow-listed:  17/50
  Failures:      0/50
  ✅ Audit passed.
- Unit tests: Pass (28.5s)
        Tests  9153 passed | 2 expected fail | 56 skipped (9211)
     Start at  02:21:58
     Duration  28.00s (transform 16.13s, setup 2.68s, import 147.73s, tests 49.99s, environment 50ms)
- i18n release readiness: Pass (692ms)
  [i18n-release] th: 7967/8327 (95.7%), 360 in English
  [i18n-release] vi: 7967/8327 (95.7%), 360 in English
  [i18n-release] Locale source, stale-key, and release bundle checks passed.

## Changed-Code Scope
- 11 changed file(s) across: src(11).
- Scope only. This audit does not perform automated changed-code defect analysis; see Validation Gates above for pass/fail.

## Critical Risks
- None.

## Notices
- None.

- Overall Repository Health: Excellent
- Ship Readiness: Ship

## Recommended Actions
### Do Now
- None.
### Schedule Later
- Compliance: 12 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
### Ignore
- None.
