# Daily Control Tower

- Version: 8.6.1
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (bf71c623)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 858eec66 2026-12-01 docs: sync release notes for 8.6.1
- bf71c623 2026-12-01 Release version 8.6.1
- c882f2cb 2026-12-01 Release notes draft 8.6.1 (a fix round), its Obsidian Test checks, and the checker reads ## headings
- ba9ba790 2026-12-01 8.6.1 screenshots: panel back, drop mark, scene clock, Assign scene time, a Studio draft in the vault
- 1e53ba12 2026-12-01 New book from Community: the drafts figure reads Studio drafts, on one line with the others
- 81b00011 2026-12-01 Dependencies: cross-spawn 7.1.2 and minimatch 11.0.10 (Dependabot #9, #10, #12)
- 926a94c6 2026-12-01 Book from Community writes each scene's Writing Studio draft into its note
- 989a44a7 2026-12-01 Scene time strip in the editor: a time key lines up with its tick and clock

## Validation Gates
- CSS duplicates: Pass (169ms)
- Production build: Pass (17.1s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (712ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (854ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (14.1s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (31.6s)
  Obsidian lint (report-only): 3 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
- Unit tests: Pass (26.4s)
        Tests  7092 passed | 2 expected fail | 56 skipped (7150)
     Start at  16:13:43
     Duration  25.64s (transform 19.43s, setup 3.00s, import 146.43s, tests 27.97s, environment 47ms)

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
- Obsidian lint (report-only): 3 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
### Ignore
- None.
