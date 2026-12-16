# Daily Control Tower

- Version: 9.0.0
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (6da980c3)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 9e1d6ec0a 2026-12-15 docs: sync release notes for 9.0.0
- 6da980c35 2026-12-15 Release version 9.0.0
- 8be5d337a 2026-12-15 Merge pull request #186 from EricRhysTaylor/claude/2026-12-15-release-9-layout-fixes
- 4599ab7c4 2026-12-15 Merge pull request #187 from EricRhysTaylor/claude/2026-12-15-release-9-ai-fixes
- bd77f2954 2026-12-15 Scene time map: Escape hides a tapped pin's card first; pins on one point share a hover area
- cf46c6f2a 2026-12-15 Review nits: Stop after the JSON retry; suggest the cheapest model that can
- 4f9a91628 2026-12-15 Merge pull request #185 from EricRhysTaylor/claude/2026-12-15-release-9-beats-backdrops
- 9923ce68a 2026-12-15 Test: every model that meets a feature runs it, as in 8.11.0

## Validation Gates
- CSS duplicates: Pass (135ms)
- Production build: Pass (15.3s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (733ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (856ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (13.2s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (29.3s)
  Obsidian lint (report-only): 12 problems total, 1 from obsidianmd rules — top: no-misused-promises(1). See .gate-logs/eslint-obsidian.json.
- Unit tests: Pass (24.5s)
        Tests  8521 passed | 2 expected fail | 56 skipped (8579)
     Start at  22:05:31
     Duration  23.97s (transform 16.31s, setup 2.33s, import 129.83s, tests 36.12s, environment 48ms)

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
- Obsidian lint (report-only): 12 problems total, 1 from obsidianmd rules — top: no-misused-promises(1). See .gate-logs/eslint-obsidian.json.
### Ignore
- None.
