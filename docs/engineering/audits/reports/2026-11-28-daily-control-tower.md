# Daily Control Tower

- Version: 8.5.0
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (0c443c50)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 77834b7d 2026-11-28 docs: sync release notes for 8.5.0
- 0c443c50 2026-11-28 Release version 8.5.0
- 57bbc277 2026-11-28 8.5.0 notes: Devin's name first
- aad80953 2026-11-28 Draft notes for 8.5.0
- 6b5fabcb 2026-11-28 Release 8.5.0 screenshots
- df356d89 2026-11-28 Create subplot: the main button gets the accent colour
- 5dbc9ce6 2026-11-28 Word export: manuscript title page and # scene breaks with hidden scene IDs
- 5ca90b7e 2026-11-28 Visual subplot creation: start a subplot from an empty ring, the Subplot Manager or a scene

## Validation Gates
- CSS duplicates: Pass (149ms)
- Production build: Pass (15.6s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (586ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (849ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (13.4s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (29.3s)
  Obsidian lint (report-only): 2 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
- Unit tests: Pass (20.4s)
        Tests  6915 passed | 2 expected fail | 56 skipped (6973)
     Start at  13:48:10
     Duration  19.75s (transform 14.31s, setup 2.53s, import 107.67s, tests 22.63s, environment 43ms)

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
