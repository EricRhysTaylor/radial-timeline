# Biweekly Deep Audit

## 9.1.0 candidate verification

Tested the merged plugin at `06329f9b6`, with version metadata still at 9.0.1. The generated changed-file list below covers the last merge. The gates scan the whole candidate. The separate comparison below uses the published 9.0.1 tag.

- The release build and CI build produced identical JavaScript. All four bundled PDF layouts compiled. No stranded draft releases were found.
- All 15 release-profile checks passed. Two additional deep checks failed. The audit command itself exited successfully, so read the individual results before deciding whether to ship.
- The same fallback scanner counted 2,044 occurrences on 9.0.1 and 2,068 on the candidate. Silent catches rose from 16 to 17, long OR chains from 1 to 2 and nullish literals from 1,112 to 1,129. The latter two categories already exceeded their respective limits on the tag. Inspect the new passage parsing catch and Scene Builder class lookup before changing defaults.
- The deterministic price check found no missing or orphaned model prices or promotion issues. The verification timestamp exceeded its 30-day limit. No paid calls or changes to prices or baselines were made.
- Local marker replay on two independent copies preserved both versions of the note, the original setup and the echo across two restarts. All 334 files in the manuscript, marker and continuity folders matched. A physical two-device sync run remains outstanding.

- Version: 9.0.1
- Branch: codex/2026-12-17-release-checks-910
- Upstream: (none)
- Baseline: HEAD~1 (94364ee8)
- Risk Level: High

## Files Changed
- src/modals/EnsureFirstBookModal.ts
- src/modals/ImportTemplateModal.ts
- src/modals/ManuscriptOptionsModal.ts
- src/settings/AiContextModal.ts
- src/settings/sections/RuntimeSection.ts
- src/styles/instrumentPanel.css.test.ts
- src/styles/modal.css
- src/styles/pulse.css
- src/styles/rt-ui.css
- src/styles/timetable.css
- src/ui/NamePromptModal.ts
- Major systems touched: src(11)

## Recent Commits
- 06329f9b6 2026-12-17 Merge pull request #206 from EricRhysTaylor/codex/2026-12-17-css-notices
- 3d62be411 2026-12-17 Share Instrument Panel stacks and footers across the PDF wizard and LaTeX preview
- 6b85f4415 2026-12-17 Share Manuscript source grids, PDF checks and export path styles
- 94364ee80 2026-12-17 Merge pull request #208 from EricRhysTaylor/codex/2026-12-17-scene-builder-910
- 92a4aa834 2026-12-17 Give Scene Builder optional chapter breaks and simplify the sketch wheel
- 883ecce32 2026-12-17 Share Instrument Panel styles for Manuscript splits, ranges and cleanup examples
- 6e641bb24 2026-12-17 Share Manuscript layout, proof and delivery styles and collapse empty PDF checks
- 0932c44c6 2026-12-17 Share Instrument Panel save rows, AI controls and name prompts
- 73e5578ff 2026-12-17 Use shared spacing tokens for the builder and empty Designer
- 843224bdc 2026-12-17 Build sketch or scene layouts and continue in the selected book’s Timetable Designer
- 2cea26a8b 2026-12-17 Share import, writing session and Zero Draft controls with Instrument Panel
- 24cfa3f67 2026-12-17 Share Chronologue cards, modal choice defaults and session allocation controls
- 8ba4b4821 2026-12-17 Merge pull request #207 from EricRhysTaylor/codex/2026-12-17-marker-sync-repair
- a70496153 2026-12-17 Explain missing and changed marker copies in plain language
- 68f2101d6 2026-12-17 Keep one Saga thread and recover extra synced marker copies without losing drafts
- 711560b03 2026-12-17 Share compact Timetable and Canvas notice styles and confirmation state colors
- 5e04b6ca5 2026-12-17 Merge pull request #191 from EricRhysTaylor/codex/2026-12-16-css-audit
- efb0deae4 2026-12-17 Share Canvas markers, sketch drawer layouts and move confirmation styles
- 800fd6d07 2026-12-17 Check the shared Timetable dropdown stays visible in compact panes
- e179c3785 2026-12-17 Merge main into the CSS audit and retain the compact Timetable layout menu

## Validation Gates
- API feature audit: Pass (959ms)
- Model coverage: Pass (225ms)
- CSS duplicates: Pass (490ms)
- Shipped assets: Pass (242ms)
- Production build: Pass (45.7s)
  > tsc --noEmit -p tsconfig.scripts.json
  Build copied to: build
  Production build complete!
- Code quality: Pass (2.1s)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (2.6s)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (65.3s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (98.6s)
  [obsidian-lint] 0 problems (0 errors, 0 warnings) across 0 files — report-only
- CSS drift: Pass (742ms)
  > radial-timeline@9.0.1 css-drift
  > node scripts/css-drift-check.mjs --maintenance
  [css-drift] 437 warnings (baseline 437), 0 failures · full list: .gate-logs/css-drift-report.txt
- Unused CSS ratchet: Pass (2.1s)
  distinct classes: 3975 | no exact TS producer: 207 | dynamic-prefix producer: 194 | obsidian-core-looking: 13 | HARD UNUSED (non-core): 0
  hard-unused by file:
  ✅ Unused CSS ratchet held (0 <= baseline 0).
- Compliance: Pass (2.7s)
  Compliance: 16 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
- Spec coverage: Pass (314ms)
  Allow-listed:  17/50
  Failures:      0/50
  ✅ Audit passed.
- Unit tests: Pass (64.9s)
        Tests  8913 passed | 2 expected fail | 56 skipped (8971)
     Start at  19:29:12
     Duration  63.45s (transform 37.07s, setup 6.92s, import 379.95s, tests 96.26s, environment 112ms)
- i18n release readiness: Pass (717ms)
  [i18n-release] th: 7972/8221 (97.0%), 249 in English
  [i18n-release] vi: 7972/8221 (97.0%), 249 in English
  [i18n-release] Locale source, stale-key, and release bundle checks passed.
- Fallback debt: Fail (1.5s)
  Fallback gate summary:
  - total: 2068
    - silent-catch: 17
    - or-chain-3: 2
    - nullish-literal: 1129
    - or-literal: 898
    - switch-default-return: 22
  Baseline: scripts/fallback-baseline.json (key: maintenance)
  - baseline total: 2075
  - current total:  2068
  - delta: -7
  Fallback gate failed.
    - silent-catch: 17 > baseline 16 (delta +1)
    - or-chain-3: 2 > baseline 0 (delta +2)
    - nullish-literal: 1129 > baseline 1061 (delta +68)
  See docs/engineering/standards/fallback-policy.md for the policy and how to fix.
- Pricing drift: Fail (104ms)
  Pricing drift: [check-pricing-drift] age 31d / 30d (STALE)
- Obsidian version watch: Pass (304ms)
  Obsidian version watch: 🔍 Checking for Obsidian updates...

## Changed-Code Scope
- 11 changed file(s) across: src(11).
- Scope only. This audit does not perform automated changed-code defect analysis; see Validation Gates above for pass/fail.

## Critical Risks
- Fallback debt failed.
- Pricing drift failed.

## Notices
- Pricing drift: [check-pricing-drift] age 31d / 30d (STALE)
- Obsidian version watch: 🔍 Checking for Obsidian updates...

- Overall Repository Health: Needs Attention
- Ship Readiness: Do Not Ship

## Recommended Actions
### Do Now
- Fix failing gate: Fallback debt.
- Fix failing gate: Pricing drift.
### Schedule Later
- Compliance: 16 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
### Ignore
- None.
