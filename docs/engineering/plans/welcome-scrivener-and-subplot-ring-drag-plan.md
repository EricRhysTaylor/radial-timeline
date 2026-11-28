# Welcome, Scrivener onboarding, and subplot ring drag

Date: 2026-10-06
Status: implementation plan; remaining product changes are not implemented by this document.

2026-10-08: the Scrivener import is now two steps (Choose → one-screen Review → Import), with authored multi-subplot memberships, mapped Act columns, and synonym mapping for diverging column names. See `docs/engineering/audits/reports/2026-10-08-scrivener-import-usability.md`. Planned empty subplots and editable act boundaries remain unbuilt.

2026-11-28: planned empty subplots are withdrawn. Eric approved a simpler design, **Visual subplot creation**, suggested by a new user (Devin), and it is built: see Phase 2. A subplot is still only the scenes that list it. Every requirement below that asked for stored subplot names, named empty rings or a planned-name registry is superseded and marked so. Editable act boundaries remain unbuilt.

## Intended experience

A writer can start a new book, import an existing manuscript, or explore a demo from Welcome. Scrivener imports preserve narrative order and author metadata without requiring AI or prior Book Manager setup. Onboarding proposes an initial act/subplot plan. Authors organize memberships afterward by dragging scenes between rings in the main timeline.

Normal drag moves one subplot membership. Shift-drag adds a membership. This is a move, not an exchange with another scene.

## Verified current baseline

Already landed on main through a2a6977d:

- Welcome opens import source selection without requiring a registered source book. Book Manager offers candidate discovery, automatically when no configured source folder exists on disk and manually otherwise.
- Candidates are suggestions, not certification. Authors confirm the folder and review before materialization registers the destination book.
- Structure-only is the default; AI is explicit per-run opt-in.
- A supplied Scrivener outline determines narrative order, ahead of filename numbering. Partial title coverage blocks import. Metadata matches by normalized document title; positional assignment was removed.
- The onboarding mapping table proposes canonical RT keys, supports keep/custom/ignore/subplot-flag choices, and shows sample values. Mappings apply once to imported notes and do not modify the Settings key remapper.
- Without structural acts, positional allocation uses the configured act count, three by default. This is currently automatic rather than a clearly selected author-facing suggestion.
- The timeline drag controller already changes subplots, acts, and numbering. Its current subplot handling can replace unrelated memberships; it does not implement the agreed move/add contract.
- Subplot Manager renames and removes existing subplots, and since 2026-11-28 creates one (**Create subplot**). The planned scene-assignment board is superseded by main-timeline ring interaction.

Existing test/gate success does not establish live Obsidian acceptance of the remaining work.

## Phase 1 — Author-facing onboarding defaults

Keep the existing new-book, import, and demo entry paths. Make the import sequence read clearly as Source → Structure and metadata → Preview → Create book. Reuse the existing checkpoints and Book Designer/demo routes rather than creating a second import pipeline.

### Acts

1. Preserve author-supplied acts from the export. Verify mapped CSV Act values as well as ACT folder structure: current proposal construction overwrites Act with structural/positional resolution, so mapped acts must not be silently lost.
2. If folder and mapped acts conflict, show the conflict and let the author choose the source; do not silently prefer an invented act.
3. If no act information exists, preselect “Divide into three acts by narrative position.” Show the proposed boundaries and allow changing act count/boundaries or placing all imported scenes in Act 1 initially. Respect the plugin's minimum configured act count.
4. Describe allocation as an editable starting structure, not inferred story meaning. Do not resplit prose merely to create equal act groups.

### Subplots

1. Prefill names from the confirmed mapped metadata, retaining all author-supplied memberships.
2. Let the author rename proposed names. ~~Add planned subplot names, including empty ones.~~ Superseded 2026-11-28: onboarding proposes only names that scenes list. After import, the author starts a new subplot on the timeline (Phase 2).
3. Unassigned scenes initially belong to Main Plot. Do not assign scenes to a newly named thread without an author decision.
4. Never use the AI onboarding one-subplot/singleton policy to prune authored metadata or manual memberships. Audit the existing vocabulary enforcement and singleton collapse before reusing that path.
5. ~~Store planned names in book-scoped plugin data, including a schema version for the new persisted shape.~~ Superseded 2026-11-28: no subplot name is stored anywhere but in scenes. Still true: do not create dummy scene notes or operational scene YAML fields.
6. ~~Distinguish an empty planned subplot from a populated subplot whose last scene was moved out. Keep both available until the author explicitly removes the name.~~ Superseded 2026-11-28: there is no empty subplot. A subplot whose last scene leaves ceases to exist, and the confirmation says so before the author agrees (Phase 2, "Ring lifecycle").

### Metadata and order review

- Show the selected CSV and document-to-file matches, with narrative sequence visible in preview.
- Keep the one-time mapping table and sample values. Flag multiple source fields mapping to one target rather than silently losing a value; let the author resolve the conflict or keep one as custom.
- Prioritize Title identity, narrative order, Act, Subplot, Synopsis, Character, Place, and author custom fields. Word Count is an optional internal completeness hint, not a required product statistic.
- For incomplete exports, name the unmatched documents and instruct the author to re-export Files and Outliner Contents from the same manuscript selection with Title and intended metadata columns visible.
- Preview output values before writing; source exports remain unchanged. Keep recheck/change-source controls.
- After creation, open the timeline and offer a short contextual hint for arranging subplot memberships. Do not require a separate command modal.

## Phase 2 — Visual subplot creation

**Built 2026-11-28.** This replaces "Planned rings on the main timeline". Eric's approved spec, from a suggestion by Devin, keeps the architecture the timeline already had: rings come from scene YAML and nothing else.

### What was withdrawn

- A book-scoped list of planned subplot names, and its schema version.
- Named empty rings and empty named drop targets.
- Any second source of ring names beside scene memberships (`masterSubplotOrder` stays derived in `computeCacheableValues`).
- Rename and remove for names no scene lists.

### The rule

A subplot exists only while at least one scene lists it in **Subplot**. So creating a subplot is one write to one scene, and there is nothing else to store, migrate or keep in step.

### Four ways in, one dialog

Every entry point opens `CreateSubplotModal` through `openCreateSubplotDialog` (`src/modals/CreateSubplotModal.ts`).

1. **Right-click an empty ring**: the menu has **Create new subplot…**.
2. **Hover an empty ring**: the ring highlights and shows a plus. Click or tap the ring. With the keyboard, Tab to the ring and press Enter or Space. On a touch screen the plus is always shown.
3. **Subplot Manager**: **Create subplot** is always there, however many rings the book has. A book with three or more populated rings has no empty ring, so this is its way in.
4. **A scene's menu**: **Create new subplot…** uses that scene as the first one. The wheel and the Timetable share this menu.

The empty rings are the existing placeholder rings (`renderer/components/PlaceholderRings.ts`). The renderer still draws them display-only, which is what an exported image gets. `view/interactions/PlaceholderRingController.ts` turns them into controls in the live view and adds the plus there. No new ring type.

### The dialog

- **Subplot name.** Blank is refused. So is a name another subplot of the book has, whatever its letter case, the main plot's name included. So are `Backdrop` and `MicroBackdrop`, which the timeline uses for its own rings.
- **First scene.** Either a scene already in the book, chosen from a list in manuscript order, or a new scene. One of the two is required.
- One sentence under the choices says what **Create subplot** will write.
- Opened from a scene's menu, the dialog asks for the name only.
- If the write fails, the dialog stays open and says why. Nothing has changed, and the author can try again.

### What gets written

- **An existing scene** gains the subplot through `applySubplotMembershipChange` with `{ kind: 'add' }`: the path Shift-drag uses. Every subplot the scene had stays. The notice carries **Undo**.
- **A new scene** comes from `SceneInsertService`, the path **Add scene** uses, so it gets the Core or Advanced template the book is set to. It goes after the book's last scene, in the new subplot only.
- **A book with no scenes** gets scene 1 through `planFirstScene` in the same service. That scene lists the main plot and the new subplot. Reason: in Narrative, ring 1 shows every scene in the first subplot's place, so a book whose only subplot is the new one would show no ring with its name.

### Ring lifecycle

Nothing here is new machinery; it is the renderer's existing behaviour, now stated.

- When a subplot's last scene leaves, the subplot is gone.
- With more than three rings, the ring closes up as it always did.
- With three or fewer, the placeholder renderer draws the missing ring. It is clickable again on that same redraw.
- **Undo** puts the scene's Subplot back exactly, and the ring returns with it.
- The drag confirmation warns when the move takes the last scene out of a subplot (`subplotLosingLastScene` in `SubplotMembership.ts`). The scene menu has no confirmation, so its notice says the ring is gone, beside **Undo**. The main plot is never named: it always exists.

### Left as it was

Drag and Shift-drag, scene order and numbering, subplot colors, the confirmation and Undo paths, and the Narrative, Chronologue and Progress contracts. A saga timeline spans books, so its empty rings stay display-only, as its drags are off. The scene menu offers **Create new subplot…** only for scenes of the active book, whose subplots the dialog checks the name against.

### Still true from the earlier plan

- Preserve saved ring order/color behavior and book isolation.
- Removing a populated subplot keeps its explicit confirmation and moves orphaned scenes to Main Plot.
- Never delete a scene note to remove a subplot.

## Phase 3 — Ring drag membership contract

**Built 2026-10-07** (src/services/SubplotMembership.ts, OuterRingDragController, SceneContextMenu). Decisions (Eric, 2026-10-07): membership drag runs in Narrative, Chronologue and Progress through its own controller (SubplotRingDragController). The All Scenes outer ring (Narrative, Chronologue) is neither source nor target; it keeps its reorder / re-date drag. In Progress the outer ring is Main Plot and takes part like any subplot ring. A scene with no Subplot field is in Main Plot, so a drag drops Main Plot and a Shift-drag keeps it. The existing confirmation dialog shows the membership change without rename impact and closes on Begin; the result Notice carries Undo, which restores the Subplot field exactly. Menu actions pick the subplot with a fuzzy picker. Phase 1 (onboarding defaults) is not built. Phase 2 was built on 2026-11-28 as Visual subplot creation, without planned empty rings.

The grabbed ring identifies the source membership. Do not infer it from the scene's first/dominant subplot. This matters when a scene appears on three or more rings.

For memberships A, B, C, dragging the A copy:

| Gesture | Destination | Result |
| --- | --- | --- |
| Drag | D | B, C, D |
| Shift-drag | D | A, B, C, D |
| Drag | C | B, C |
| Shift-drag | C | A, B, C; no change |
| Either | A | No change |

Rules:

- Normal drag removes only the grabbed source membership and adds the destination once. Preserve every other membership.
- Shift-drag adds the destination once and preserves all source memberships.
- Main Plot follows the same rules when it is an explicit membership. A scene with no remaining membership returns to Main Plot.
- Membership changes update only the author-facing Subplot field. They do not renumber filenames, reorder narrative sequence, change Act/When, or move another scene.
- Apply to Scene items only; beats are not reassigned to subplot rings.
- Same-ring drags retain the existing narrative-reorder interaction. Cross-ring drags are membership edits, even if the pointer crosses an act boundary. Outer-ring ordering representations must not be mistaken for explicit Main Plot membership.
- Escape/cancel and invalid targets make no changes. Releasing Shift changes the preview/result to move; read the modifier at drop and show matching feedback.
- An already-included destination is an add no-op. A normal move to an already-included destination removes only the source membership.

### Feedback and accessibility

Highlight the destination ring and preview “Move A → D” or “Add D,” including the resulting memberships when useful. Reuse existing confirmation/undo behavior; show only the actual membership change, without irrelevant renumbering impact.

Provide equivalent scene-menu actions for Move/Add/Remove subplot membership. Removing the last membership restores Main Plot. Keep drag and keyboard/menu actions on the same membership mutation path.

## Implementation boundaries

Likely surfaces:

- src/modals/OnboardingModal.ts and src/onboarding/OnboardingService.ts
- src/onboarding/adapters/scrivenerAdapter.ts and src/onboarding/extraction.ts
- src/view/WelcomeScreen.ts and src/settings/sections/GeneralSection.ts
- src/types/settings.ts and existing book settings normalization/persistence
- src/view/interactions/OuterRingDragController.ts and dragGeometry.ts
- Existing subplot label/ring renderer, scene update/history plumbing, and SubplotManagementService.ts

Before architectural changes, read engineering INDEX, code doctrine, inquiry critical-path rules, refactor playbook, and UI architecture standards. Reuse ERT controls and existing writer-owned YAML mutation paths. No worktrees or feature branches; no GitHub issues.

## Acceptance and verification

1. Export with filename numbering contrary to CSV order imports in CSV narrative order with metadata attached to the correct document.
2. Missing/mismatched titles block import; optional statistics do not become prerequisites. Mapping conflicts are visible and author-resolved.
3. Supplied acts survive; absent acts show a selected thirds suggestion with author-editable boundaries.
4. ~~Planned empty subplots survive modal dismissal, app restart, and book switching without dummy notes.~~ Replaced 2026-11-28. A subplot created from any of the four entry points has a scene, so it survives a restart and stays in its own book. A cancelled or failed creation changes nothing. Checked on 2026-11-28 in a test Obsidian copy: a book with no scenes, books with one, two, three and more than three rings, a scene in three subplots, last-scene removal and Undo, duplicate names, a second book, the saga timeline, the Timetable and the Writing Studio, light and dark themes, and a narrow window.
5. All move/add cases above pass, including three-plus memberships, destination already present, Main Plot, empty rings, modifier changes, cancelled drags, and beats.
6. Cross-ring membership edits leave filename, narrative number, Act, When, and source text unchanged. Undo restores exactly the previous memberships.
7. Rendering shows one scene membership per included ring without duplicates; unrelated memberships remain visible after a move.
8. Verify actual installed-vault import and timeline interactions on a disposable test vault, including keyboard/menu parity and computed ERT token scope. Do not use the authoritative Author vault as the test target.
9. Run focused tests, TypeScript, production build-only, required gates, and a report-first post-feature audit. Commit and push verified work to main, then reload the test-vault plugin and verify the installed build. Public release publication requires a separate release request.

Delivery so far: membership drag and menu behavior (2026-10-07), then visual subplot creation (2026-11-28). Onboarding defaults (Phase 1, without planned names) remain.
