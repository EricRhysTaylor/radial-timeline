# Radial Timeline 9.6.0 candidate

Integration build 3dd679d90 combines #320, #321, #322, #337, #338 and #339 with dd2b13d76. The manifest still says 9.5.0. No version bump, tag or publication.

Reviewed by: Claude and Gemini reviewed the individual source branches. Check the final board results before release. There is no separate approval of the combined build.

One-way doors: Test copies only. Cancelling a simulated touch drag cleared the source and left no modal. The settings recovery suite covers restoring in a clone, a missing or blank settings file, retention and writing across devices. Avoid treating a project recovery copy as a whole-vault backup. No author vault was used for these checks.

## Feature evidence

Evidence folder in Command Center is `Agent Runs/2026-12-28 Plugin readiness`. The matching physical iPad and desktop demo checks used The Odyssey in the dedicated Obsidian iPad vault and the RT960Smoke copy in Obsidian Test. Both rendered all four modes. Narrative showed 71, 67 and 59 titles in the three acts. Chronologue showed 215 scene title instances including the inner rings. These are rendered labels, not unique scenes.

- **Tablet and gestures.** ipad-final.json, ipad-narrative.png, ipad-chronologue.png, ipad-final-modes.json and ipad-cancel.json. Script and stylesheet hashes match the staged build. For the earlier #337 pointer routes and Markdown and Word checks see `Agent Runs/2026-12-27 Dispatch/337 iPad final`. No new hands-on Pencil save or real editor round trip on the combined build. — wiki: iPad-And-Tablets, Manuscript-Export, Writing-Studio
- **Quick Tour.** Automated coverage for both tours. Earlier tablet rotation confirmed by Eric. — wiki: Radial-Timeline-View, Inquiry
- **Scene numbers.** desktop.png, desktop-chronologue.png and desktop-final-modes.json, alongside the tablet screenshots. — wiki: Radial-Timeline-View
- **Review cast.** Import tests cover duplicate names, group exclusions and link previews. — wiki: Onboard-Existing-Manuscript
- **Model comparisons and routing.** Automated guide and cost preview checks. No paid provider run on the integration build. — wiki: Settings-AI
- **Local token report.** Local request and report tests, including missing counts, cancelled attempts and blocked requests. — wiki: Settings-AI
- **Project recovery.** 212 focused settings tests passed on #339. Restoration, retention, clone startup and Sync handling were checked with test files. — wiki: Backups, Settings-Advanced, Writing-On-Several-Computers

## Preflight

All 14 gates passed, including 12,544 tests. Report-only Obsidian lint found 28 issues. The four PDF layouts compiled. Source and bundle locale checks passed with English fallback for 927 keys per locale. Obsidian readiness and the release eyeball checklist ran separately.

The preflight's audit reported Ship, then its backup step refused a non-main branch. The local daily audit passed with --no-record. Rerun the standard preflight on main at release time. The checklist and these results are candidate evidence only.
