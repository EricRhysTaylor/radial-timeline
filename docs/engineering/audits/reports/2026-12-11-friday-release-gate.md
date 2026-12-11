# Friday Release Gate

- Version: 8.11.0
- Branch: main
- Upstream: origin/main
- Baseline: upstream merge-base (173e78c0)
- Risk Level: Low

## Files Changed
- src/data/releaseNotesBundle.json
- Major systems touched: src(1)

## Recent Commits
- 8a5da369 2026-12-11 docs: sync release notes for 8.11.0
- 173e78c0 2026-12-11 Release version 8.11.0
- ca034274 2026-12-11 8.11.0 check: the book Description commits and the Export wiki page
- 2af8401b 2026-12-11 Community: name a refused Description once per session
- da0af0fe 2026-12-11 Community: name the book when its Description can't be shown
- bb739aff 2026-12-11 Community: the book list sends each book's Description
- 4d356a10 2026-12-11 Wiki: name the export as it reads on screen
- 7bea2221 2026-12-11 8.11.0 notes: card-back links and Windows line endings
- df5ab9e5 2026-12-11 Inquiry: the Ask all finished card gets the start card's layout
- ebfebc52 2026-12-11 Card-back links with %20, Windows line endings, and closed pop-outs let go
- 740599d3 2026-12-11 8.11.0 release notes and check: today's fixes, OpenAI models, reviews
- 4c324ade 2026-12-11 Markers: Escape that closes a right-click menu keeps the typed note

## Validation Gates
- API feature audit: Pass (444ms)
- Model coverage: Pass (183ms)
- CSS duplicates: Pass (300ms)
- Shipped assets: Pass (307ms)
- Production build: Pass (17.1s)
  Build copied to: Author/New/Fresh/Sherlock Holmes/P&P/Model Onboarding/Timelapse/P&P Demo/Sherlock Demo/Faerie Queene Demo/Odyssey Demo/Miki Projects/Scrivener/release/build
  Production build complete!
- Code quality: Pass (589ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (800ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (13.1s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (29.0s)
  Obsidian lint (report-only): 6 problems total, 0 from obsidianmd rules — top: none. See .gate-logs/eslint-obsidian.json.
- CSS drift: Pass (672ms)
  [css-drift] 937 warnings (baseline 1002), 0 failures · full list: .gate-logs/css-drift-report.txt
- Unused CSS ratchet: Pass (26.3s)
      1 src/styles/legacy/rt-ui-legacy.css
      1 src/styles/settings.css
  ✅ Unused CSS ratchet held (234 <= baseline 243).
- Compliance: Pass (1.8s)
  [compliance] 101 errors (baseline 101), 222 warnings · full list: .gate-logs/compliance-report.txt
- Spec coverage: Pass (359ms)
  Allow-listed:  17/50
  Failures:      0/50
  ✅ Audit passed.
- Unit tests: Pass (28.9s)
        Tests  7619 passed | 2 expected fail | 56 skipped (7677)
     Start at  12:46:42
     Duration  28.28s (transform 18.45s, setup 2.97s, import 139.52s, tests 59.60s, environment 51ms)
- i18n release readiness: Pass (629ms)
  [i18n-release] th: 6313/7553 (83.6%), 1240 in English
  [i18n-release] vi: 6313/7553 (83.6%), 1240 in English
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
- Obsidian lint (report-only): 6 problems total, 0 from obsidianmd rules — top: none. See .gate-logs/eslint-obsidian.json.
### Ignore
- None.
