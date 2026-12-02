# Daily Control Tower

- Version: 8.6.2
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (c9bff201)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- fc75ad1c 2026-12-01 docs: sync release notes for 8.6.2
- c9bff201 2026-12-01 Release version 8.6.2
- d1fe758c 2026-12-01 8.6.2 notes: a fix round, every item under Fixes, pictures pinned to e5889db7
- e5889db7 2026-12-01 8.6.2 notes: the pictures and lists named for 8.6.2 (Eric: a bug fix round)
- 7e79a8c1 2026-12-01 Release notes draft 8.7.0 and its Obsidian Test checks
- f72746cb 2026-12-01 8.7.0 notes: pictures of Which vault is this?, the same-book question and the time mark popover
- b3b29e06 2026-12-01 Compliance baseline: two listeners in the scene-time popover, on Eric's yes
- 8254b322 2026-12-01 Pick your vault: the vault list uses Obsidian's spacing sizes

## Validation Gates
- CSS duplicates: Pass (147ms)
- Production build: Pass (15.6s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (668ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (813ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (14.3s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (31.8s)
  Obsidian lint (report-only): 10 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
- Unit tests: Pass (22.2s)
        Tests  7111 passed | 2 expected fail | 56 skipped (7169)
     Start at  21:22:23
     Duration  21.45s (transform 16.48s, setup 2.31s, import 118.77s, tests 24.72s, environment 45ms)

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
- Obsidian lint (report-only): 10 problems total, 2 from obsidianmd rules — top: prefer-create-el(2). See .gate-logs/eslint-obsidian.json.
### Ignore
- None.
