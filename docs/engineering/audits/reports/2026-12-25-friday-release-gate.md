# Friday Release Gate

- Version: 9.4.0
- Branch: codex/2026-12-25-release-940
- Upstream: origin/codex/2026-12-25-release-940
- Baseline: origin/main merge-base (7f673a3c)
- Risk Level: Low

## Files Changed
- README.md
- docs/releases/checked-9.4.0.md
- docs/releases/draft-for-release-9.4.0.md
- manifest.json
- package-lock.json
- package.json
- src/data/releaseNotesBundle.json
- src/manifest.json
- versions.json
- wiki/Publishing.md
- wiki/Writing-On-Several-Computers.md
- wiki/images/release-9-4-book-details.webp
- wiki/images/release-9-4-long-book.webp
- wiki/images/release-9-4-recommended-models.webp
- Major systems touched: root(5), wiki(5), docs(2), src(2)

## Recent Commits
- 794d6bfde 2026-12-25 Release version 9.4.0
- 81f576c58 2026-12-25 Document 9.4.0 author-file changes, review and final timeline checks
- 384401a3b 2026-12-25 Bring the reviewed hover repair into the 9.4.0 release candidate
- 7f673a3cf 2026-12-25 Merge pull request #311 from EricRhysTaylor/codex/2026-12-25-hover-pause-940
- d2bba4fc6 2026-12-25 Use the guarded rest timer so delayed pointer frames cannot extend a sweep
- cacd57533 2026-12-25 Include the release README and privacy wording from #303
- 6e1483c8a 2026-12-25 Start a new sweep from the visible titles after a reading pause
- 266d8b30a 2026-12-25 Include the prepared 9.4.0 notes and wiki for verification
- 397888eac 2026-12-25 Merge pull request #307 from EricRhysTaylor/codex/2026-12-24-ultradensity-release
- 56ce77064 2026-12-25 Uncover dense time references and stop Progress hover during subplot drags
- 10071b760 2026-12-25 Keep time reference and comparison outlines visible on dense scenes
- 970a3b0f4 2026-12-25 Reuse the muted fill for undated scenes and separate subplot color help from Time scale

## Validation Gates
- API feature audit: Pass (355ms)
- Model coverage: Pass (98ms)
- CSS duplicates: Pass (216ms)
- Shipped assets: Pass (122ms)
- Production build: Pass (18.6s)
  Build copied to: build
  Production build complete!
- Code quality: Pass (742ms)
  ✅ Code quality check passed!
  📖 See docs/engineering/standards/code-standards.md for full guidelines.
- Obsidian review: Pass (839ms)
  - Runtime network/platform/filesystem checks passed.
  - No eslint-disable directives in shipped source.
  - Release eyeball checklist is present.
- Obsidian lint baseline: Pass (20.8s)
    - obsidianmd/prefer-active-doc: 0 (baseline 0, delta 0)
    - obsidianmd/no-tfile-tfolder-cast: 0 (baseline 0, delta 0)
  [obsidian-lint-enforced] PASS: selected Obsidian lint debt did not increase.
- Obsidian lint (report-only): Pass (32.1s)
  [obsidian-lint] 0 problems (0 errors, 0 warnings) across 0 files — report-only
- CSS drift: Pass (756ms)
  [css-drift] 319 warnings (baseline 319), 0 failures · full list: .gate-logs/css-drift-report.txt
- Unused CSS ratchet: Pass (1.4s)
  distinct classes: 4129 | reviewed dynamic: 186 | host: 29 | unverified: 0
  unverified by file:
  ✅ Unused CSS ratchet held (0 <= baseline 0).
- Compliance: Pass (1.8s)
  [compliance] 90 errors (baseline 90), 357 warnings · full list: .gate-logs/compliance-report.txt
- Spec coverage: Pass (254ms)
  Allow-listed:  17/50
  Failures:      0/50
  ✅ Audit passed.
- Unit tests: Pass (40.4s)
        Tests  11827 passed | 2 expected fail | 56 skipped (11885)
     Start at  14:52:24
     Duration  39.80s (transform 18.42s, setup 3.75s, import 191.77s, tests 99.40s, environment 87ms)
- i18n release readiness: Pass (715ms)
  [i18n-release] th: 7953/8489 (93.7%), 536 in English
  [i18n-release] vi: 7953/8489 (93.7%), 536 in English
  [i18n-release] Locale source, stale-key, and release bundle checks passed.

## Changed-Code Scope
- 14 changed file(s) across: root(5), wiki(5), docs(2), src(2).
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
- None.
### Ignore
- No follow-up work surfaced from this audit.
