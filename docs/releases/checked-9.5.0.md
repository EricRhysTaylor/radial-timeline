# Radial Timeline 9.5.0

Reviewed by: Fresh Claude review of production changes from 9.4.0 through ab320f6d0 found no blockers. The chapter spacing change was reviewed separately in #327. The folder rename limitation is in the notes.

One-way doors: Obsidian Test used disposable copies of Thousand Scenes (1,000 scenes across 3 acts) for marker capture, Night Crossing (4 scenes in 1 populated act) for the time change, and Pride & Prejudice (61 scenes across 3 acts) for Studio. The marker test created a note under Research for scene 700 and checked recovery in a second copy. New marker notes use the chosen book folder. Scene Time saves a paragraph excerpt and backs up existing timing data before the format changes. Studio can save Word replies and AI feedback in its review file. See the paths below.

- **Scene titles.** wiki/images/release-9-5-titles.webp — compared with the unexpanded wheel and measured 72 badges against the prior clipped arc in the Thousand Scenes copy — wiki: Radial-Timeline-View
- **A change of place.** wiki/images/release-9-5-times.webp — compared with the scene timing and the change of place — wiki: Scene-Time
- **Feedback in Writing Studio.** wiki/images/release-9-5-studio.webp — compared with the Get feedback button and the passage comment in the Review sidebar for Bingley Arrives — wiki: Writing-Studio
- **Marker folder.** Command Center/Agent Runs/2026-12-25 Markers and numbers/marker-row.png, Command Center/Agent Runs/2026-12-25 Markers and numbers/marker-saved.png — compared with the book folder in Advanced and the saved destination — wiki: Manuscript-Markers
- **Inquiry.** Command Center/Agent Runs/2026-12-26 Release train/inquiry.webp — compared with the Inquiry guide and confirmed page 1 of 2 in the Thousand Scenes copy — wiki: Inquiry
- **Scene selection.** Command Center/Agent Runs/2026-12-25 Markers and numbers/desktop-1000-hover.png — compared with adjacent numbers and checked the click movement regression with automated tests in #326 — wiki: Radial-Timeline-View

## File checks and publication order

The copied Thousand Scenes book contained `Thousand Scenes/Research/Remember the second bell.md` and `Thousand Scenes/Markers/Keep the map.md`. The 1,507 files in the recovery comparison matched. Night Crossing used `Radial Timeline/Scene Time/decisions.json` and kept `Radial Timeline/Scene Time/decisions.schema-4.backup.json`. Studio used `Radial Timeline/Reviews/4d13ab9b-a25c-4ddc-95c4-f4420bf2874f.json` in the Pride & Prejudice copy.

Keep 9.4.0 on main until the reviewed 9.5.0 commit has its own tag, build, verified assets and public downloads. The release branch contains the version commit. Merge without squashing after verifying those downloads. Stop if the base or the reviewed commit changes.
