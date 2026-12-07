# Daily Control Tower

- Version: 8.7.0
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (312cab98)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 5ccd5e80 2026-12-06 docs: sync release notes for 8.7.0
- 312cab98 2026-12-06 Release version 8.7.0
- e69df1ab 2026-12-06 Merge pull request #108 from EricRhysTaylor/revert/pr-107-for-8.7.0
- d0cf5f5f 2026-12-06 Revert PR 107 until 8.7.0 is tagged
- a36bd6c1 2026-12-06 Merge pull request #107 from EricRhysTaylor/feat/local-model-list
- 32c55fe0 2026-12-06 fix: read the Mac's memory through Obsidian's Platform check
- 6e47f82f 2026-12-06 feat: Recommended models for Local LLM, with a Developer country filter
- 40bcb5b0 2026-12-06 docs: 8.7.0 draft release notes and checked file

## Validation Gates
- CSS duplicates: Pass (138ms)
- Production build: Pass (14.5s)
  Build copied to: build
  Production build complete!
- Code quality: Pass (653ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (828ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (12.5s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (26.3s)
  Obsidian lint (report-only): 1 problems total, 0 from obsidianmd rules — top: none. See .gate-logs/eslint-obsidian.json.
- Unit tests: Pass (19.7s)
        Tests  7286 passed | 2 expected fail | 56 skipped (7344)
     Start at  21:42:54
     Duration  19.20s (transform 15.27s, setup 2.28s, import 103.02s, tests 25.66s, environment 40ms)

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
- Obsidian lint (report-only): 1 problems total, 0 from obsidianmd rules — top: none. See .gate-logs/eslint-obsidian.json.
### Ignore
- None.
