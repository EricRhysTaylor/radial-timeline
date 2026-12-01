# Daily Control Tower

- Version: 8.6.0
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (a53c9016)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 996a7c85 2026-12-01 docs: sync release notes for 8.6.0
- a53c9016 2026-12-01 Sync test: mock gh release list as JSON tags
- 465fdcd2 2026-12-01 Release notes: a guide to writing them, and the sync reads tags, not titles
- 2d5574b7 2026-12-01 Release version 8.6.0
- 7d5ba9c2 2026-12-01 Release notes draft 8.6.0: each feature with its screenshot, shorter, plain words
- ae291580 2026-12-01 Word export: say plainly when to turn chapter headings off
- 77b5edd0 2026-12-01 Release notes draft 8.6.0 in the Editorialist format: several computers, Word scene marks, scene number check, scene reader rail
- 4e121884 2026-12-01 8.6.0 screenshots: a second computer, Word scene choices, scene number check, scene reader rail

## Validation Gates
- CSS duplicates: Pass (154ms)
- Production build: Pass (15.8s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (706ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (843ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (14.7s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (32.3s)
  Obsidian lint (report-only): 2 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
- Unit tests: Pass (23.2s)
        Tests  7055 passed | 2 expected fail | 56 skipped (7113)
     Start at  10:37:44
     Duration  22.45s (transform 17.71s, setup 2.71s, import 126.79s, tests 24.19s, environment 48ms)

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
- Obsidian lint (report-only): 2 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
### Ignore
- None.
