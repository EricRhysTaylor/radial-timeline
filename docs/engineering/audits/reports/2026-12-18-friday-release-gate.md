# Friday Release Gate

- Version: 9.1.0
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (0cc5ca12)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 199ded5f6 2026-12-18 docs: sync release notes for 9.1.0
- 0cc5ca128 2026-12-18 Release version 9.1.0
- 891fbda4f 2026-12-18 9.1.0 checklist: Eric's approvals of the release, the four doors and the Sync gap
- e92b7354e 2026-12-18 9.1.0 notes: mention the settings copy kept when another computer's arrive
- 166378f88 2026-12-18 Merge pull request #215 from EricRhysTaylor/claude/2026-12-17-ai-spend-meter
- c87c83c9f 2026-12-18 Record combined 9.1.0 verification and explain daily AI estimates
- aa75a9ed8 2026-12-18 Keep Stop still on the first estimate and exclude locally rejected missing keys
- 6cef2e14b 2026-12-18 Merge #217 into the spend meter and charge only the sending job
- 054f64f16 2026-12-18 Merge pull request #217 from EricRhysTaylor/codex/2026-12-17-finish-910
- 4fd51db6a 2026-12-17 AI spend meter: fixes to today's bar from the second fresh review
- d58d9de39 2026-12-17 Record 9.1.0 follow-up checks and document saga and chapter safeguards
- bb5410ec0 2026-12-17 Keep paid work on Stop and attribute provider calls to the sending job

## Validation Gates
- API feature audit: Pass (186ms)
- Model coverage: Pass (95ms)
- CSS duplicates: Pass (109ms)
- Shipped assets: Pass (105ms)
- Production build: Pass (15.6s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (622ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (829ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (13.4s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (29.5s)
  [obsidian-lint] 0 problems (0 errors, 0 warnings) across 0 files — report-only
- CSS drift: Pass (699ms)
  [css-drift] 437 warnings (baseline 437), 0 failures · full list: .gate-logs/css-drift-report.txt
- Unused CSS ratchet: Pass (1.6s)
  distinct classes: 4015 | no exact TS producer: 208 | dynamic-prefix producer: 194 | obsidian-core-looking: 14 | HARD UNUSED (non-core): 0
  hard-unused by file:
  ✅ Unused CSS ratchet held (0 <= baseline 0).
- Compliance: Pass (1.8s)
  Compliance: 12 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
- Spec coverage: Pass (242ms)
  Allow-listed:  17/50
  Failures:      0/50
  ✅ Audit passed.
- Unit tests: Pass (28.1s)
        Tests  9153 passed | 2 expected fail | 56 skipped (9211)
     Start at  03:10:36
     Duration  27.65s (transform 17.57s, setup 2.58s, import 146.29s, tests 49.43s, environment 53ms)
- i18n release readiness: Pass (663ms)
  [i18n-release] th: 7967/8327 (95.7%), 360 in English
  [i18n-release] vi: 7967/8327 (95.7%), 360 in English
  [i18n-release] Locale source, stale-key, and release bundle checks passed.

## Changed-Code Scope
- 1 changed file(s) across: src(1).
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
