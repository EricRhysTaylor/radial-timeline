# Biweekly Deep Audit

- Version: 8.10.0
- Branch: main
- Upstream: origin/main
- Baseline: HEAD~1 (971d1b82)
- Risk Level: High

## Files Changed
- docs/engineering/audits/reports/2026-12-09-daily-control-tower.md
- Major systems touched: docs(1)

## Recent Commits
- d9d410e4 2026-12-09 [backup] 2026-12-09 21:18 — docs — docs(1) — Daily Control Tower — 1 files — +65/-0
- 971d1b82 2026-12-09 docs: sync release notes for 8.10.0
- 559230be 2026-12-09 Release version 8.10.0
- 4f09d44c 2026-12-09 Draft release notes and evidence for 8.10.0
- 60adff5e 2026-12-09 Markers wheel: release review fixes
- 735436f7 2026-12-09 Release pictures for 8.10.0: Markers wheel and spoken clock times
- 226b3f22 2026-12-09 Clock times: review fixes; Local LLM Advanced summary and fold
- 5f0b08a0 2026-12-09 Markers wheel: mute the other markers while one is selected
- d846bd8d 2026-12-09 Markers wheel: every marker in its own color
- 91eb41b0 2026-12-09 Markers wheel: circles at both ends, side by side, filled empty cells
- 0506328a 2026-12-09 Show markers on a small wheel in Whole book
- 1f6720ca 2026-12-09 Scene time reads spoken clock times, as Community does
- c971a1ce 2026-12-09 Merge pull request #119 from EricRhysTaylor/codex/2026-12-08-manuscript-markers
- 20b2263e 2026-12-09 Prepare Radial Timeline 8.9.0
- 44433bfc 2026-12-09 Merge remote-tracking branch 'origin/main' into codex/2026-12-08-manuscript-markers
- d9b991a4 2026-12-09 docs: the Monday Models check now covers the local model list
- dcd6dbd9 2026-12-09 Trim local settings notes and record 8.9.0 approval
- c4e207a4 2026-12-09 Show how manuscript markers pay off across genres
- bd1e7191 2026-12-09 Draft the 8.9.0 release notes and record review evidence
- d55f5dc0 2026-12-09 Add Obsidian Test screenshots for the 8.9 release draft

## Validation Gates
- API feature audit: Pass (362ms)
- Model coverage: Pass (116ms)
- CSS duplicates: Pass (141ms)
- Shipped assets: Pass (127ms)
- Production build: Pass (14.4s)
  > tsc --noEmit -p tsconfig.scripts.json
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (555ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (755ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (12.4s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (26.6s)
  Obsidian lint (report-only): 3 problems total, 0 from obsidianmd rules — top: none. See .gate-logs/eslint-obsidian.json.
- CSS drift: Pass (638ms)
  > radial-timeline@8.10.0 css-drift
  > node scripts/css-drift-check.mjs --maintenance
  [css-drift] 938 warnings (baseline 1002), 0 failures · full list: .gate-logs/css-drift-report.txt
- Unused CSS ratchet: Pass (24.6s)
      1 src/styles/legacy/rt-ui-legacy.css
      1 src/styles/settings.css
  ✅ Unused CSS ratchet held (237 <= baseline 243).
- Compliance: Pass (1.6s)
  Compliance: 2 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
- Spec coverage: Pass (286ms)
  Allow-listed:  17/50
  Failures:      0/50
  ✅ Audit passed.
- Unit tests: Pass (21.1s)
        Tests  7543 passed | 2 expected fail | 56 skipped (7601)
     Start at  07:53:08
     Duration  20.58s (transform 15.14s, setup 2.27s, import 97.89s, tests 43.39s, environment 42ms)
- i18n release readiness: Pass (588ms)
  [i18n-release] th: 6348/7534 (84.3%), 1186 in English
  [i18n-release] vi: 6348/7534 (84.3%), 1186 in English
  [i18n-release] Locale source, stale-key, and release bundle checks passed.
- Fallback debt: Fail (1.3s)
  - total: 2111
    - silent-catch: 17
    - or-chain-3: 1
    - nullish-literal: 1094
    - or-literal: 976
    - switch-default-return: 23
  Baseline: /Users/ericrhystaylor/Developer/radial-timeline/scripts/fallback-baseline.json (key: maintenance)
  - baseline total: 2081
  - current total:  2111
  - delta: +30
  Fallback gate failed.
    - total: 2111 > baseline 2081 (delta +30)
    - silent-catch: 17 > baseline 16 (delta +1)
    - or-chain-3: 1 > baseline 0 (delta +1)
    - nullish-literal: 1094 > baseline 1064 (delta +30)
  See docs/engineering/standards/fallback-policy.md for the policy and how to fix.
- Pricing drift: Fail (118ms)
  Pricing drift: [check-pricing-drift] age 23d / 30d
- Obsidian version watch: Pass (252ms)
  Obsidian version watch: 🔍 Checking for Obsidian updates...

## Changed-Code Scope
- 1 changed file(s) across: docs(1).
- Scope only. This audit does not perform automated changed-code defect analysis; see Validation Gates above for pass/fail.

## Critical Risks
- Fallback debt failed.
- Pricing drift failed.

## Notices
- Pricing drift: [check-pricing-drift] age 23d / 30d
- Obsidian version watch: 🔍 Checking for Obsidian updates...

- Overall Repository Health: Needs Attention
- Ship Readiness: Do Not Ship

## Recommended Actions
### Do Now
- Fix failing gate: Fallback debt.
- Fix failing gate: Pricing drift.
### Schedule Later
- Obsidian lint (report-only): 3 problems total, 0 from obsidianmd rules — top: none. See .gate-logs/eslint-obsidian.json.
- Compliance: 2 below the baseline; lock it in with npm run check-compliance -- --update-baseline.
### Ignore
- None.
