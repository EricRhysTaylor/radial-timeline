# Chronologue time references

Status: manual prototype implemented 2026-10-14; interior connectors and
primary-date-only range implemented 2026-10-15. Native acceptance uses isolated
synthetic vaults. Automatic extraction remains subsequent work; no public release
is implied.

## Purpose

A scene has one primary `When`, but its prose can enact, recall, mention, or
imagine events in other periods. Let an author declare those references and
inspect their chronological relationships without splitting the manuscript.

One scene remains one manuscript scene. A reference is an author declaration
attached to that scene, with one or more rendered occurrences.

## Agreed interaction and geometry

- A reference ends in a hollow arrowhead at the clockwise interior corner of its
  date position (2026-11-10, chosen by Eric over chevrons). The arrowhead points
  along the ring the way the date lies from its scene: counter-clockwise for a
  date before the scene, clockwise for one after it. Dates before the timeline's
  start or after its end (the Earlier and Later groups at the seam) take a double
  arrowhead. A marker whose references point both ways, or a span around the
  scene's own time, takes a diamond, the two arrowheads joined. Marks are sized
  from the ring's reference size (up to 10 SVG units): two sizes across the ring,
  one and a half along it. They overlay scene geometry and never receive a scene
  slot. Marker centers sit a size and a half above the inner edge, so a mark and
  its casing sit wholly on the scene, clear of the backdrop ring. Only Later
  markers lift another six units to clear the subplot dominance triangle.
- References paint in their own layer after the Chronologue overlays (backdrops,
  micro-backdrops, seam dates) and before the synopses, so nothing but a hover
  synopsis covers a mark or its line.
- The route runs along the marks' own radius (2026-11-10, Eric: the line "should
  not move up then down but align with the icon radius"). The arc runs at the
  date mark's radius from the source to the mark. A radial step appears only
  where the source circle had to step out past a nearby mark, and where a
  selected stack entry sits above the first. The source caption sits one mark
  size outside that lane; the Earlier and Later labels sit level with their
  marks, centered on the mark radius on the side away from the seam, where the
  route never runs. It reads as a callout (2026-11-09):
  a 3.5 px line and 2.5 px mark strokes in the theme text color, each on a
  casing in the background color 1 px wider on each side. The casing keeps 3:1
  contrast (WCAG 1.4.11) over every subplot fill in both themes; the earlier
  source hue blended with the text color fell to about 1:1 over pale fills.
  Text retains its readability outline. The arc clears the scene center's
  question icon.
- Connectors never cross the central status grid or travel through another ring.
  A coincident date produces a radial connection rather than an artificial arc.
- Same-date references stack radially at the same angle, with at most three
  visible marks. A selectable `+N` retains overflow. Narrow rings and different
  dates too close together use an explicit selectable count cluster.
- Nothing in the marks' lane overlaps (2026-12-21, after Eric saw text over the
  marks on the iPad and the Mac). The rules, in order:
  - Two dates of the same kind whose marks would sit nearer than their click
    targets (center to center, measured on the lane the marks are drawn in)
    share one mark with a count. Every existing mark is a candidate, not only
    the one placed just before: a period that starts before the story sorts
    between two Earlier dates, and used to split them into two groups on one
    spot.
  - The stretch from an Earlier or Later group to the seam carries that group's
    route and seam mark. A date in range that would sit there, or touch the
    group, steps to the group's far side.
  - A source circle takes the nearest place on the baseline in its own scene
    that is clear of every mark and of a shown Earlier or Later label.
  - A count sits across the ring from its mark, toward the ring's middle, never
    beside it in the lane (Eric approved 2026-12-21). It used to sit to the
    right of the mark on screen wherever the mark was on the ring. It is sized
    to its mark, 2.2 times the mark (2026-12-22, Eric: the numbers were too
    small). On a thin ring it shrinks to stay under the scene titles, never
    below 13 units.
  - An Earlier or Later label shows only where its stretch of the lane is free
    of marks and source circles (Eric approved 2026-12-21).
    Otherwise it is left out, the group shows its count like any other mark,
    and its popover's title bar still says both (11 dates; Earlier · 1807 – 1811).
- Reference relationships appear once on All Scenes. Subplot memberships still
  belong to the source scene; references do not create subplot copies or imply
  that another scene at the referenced date participates in the relationship.
- A hollow circle, one size in radius so its core stays open, marks the source
  near the middle of its inner edge, offset beside the Question icon. When a date
  mark is too close, it steps out past the marks' span (at most 60% of the ring
  thickness). Its selected scene caption follows the ring on a text path. The
  selected date mark grows to 135% of its normal size; other reference marks and
  unrelated date labels dim to 25%. Scenes the reference neither comes from nor
  lands on dim to 28%, with their number squares and titles (titles since
  2026-12-22). The Timeline key shows the route and the four kinds of mark.
- Source, Earlier and Later labels follow circular text paths; lower-half paths
  reverse to stay upright. Guide paths live in SVG definitions and do not
  enlarge hit bounds.
- Selecting a same-date stack entry moves the shared route's final leg to that
  entry's marker. Its date label stays readable; the sibling marks dim.
  Referenced-date details name the owning scene.
- Ordinary scene/ring and parent Timetable-row hovers do not reveal routes.
  Direct reference hover/focus previews one connection. Clicking pins that
  connection until another reference or the timeline background is clicked;
  subsequent hovering cannot displace it. Sibling routes remain hidden.
- The source circle is a button too (2026-11-10, for books where many scenes
  carry references; no color coding, which fails contrast over subplot fills and
  competes with the subplot palette). Hovering or focusing it selects the whole
  scene (`key: null` in the shared selection): every route from that scene draws
  at once, each of its date marks grows, other marks and source circles dim to
  25%, its Timetable reference rows highlight, and a popover titled with the
  scene ("35 · Darcy's Letter", and "5 references" on the right) lists its
  references in declared order. Clicking it opens the same popover with each reference as a button; a
  scene with a single reference opens that reference directly.
- The Timetable has one parent scene row, a reference count/disclosure, and one
  set of nested reference rows. Hover does not force expansion or scroll jumps.
  Activation holds selection, expands references and opens an exact passage.
- Kind and date precision remain explicit in reference details and nested rows.
  Reference marks keep the theme colors in every ring and column coloring; a
  lens or color-key pick filters them, it does not recolor them.
- Opening a reference scrolls its passage to the middle of the editor after the
  note shows (`revealHighlight`). Obsidian's own jump to a match does nothing
  when the note shows a long Properties block.

The local interactive concept is under `build/concept-previews/` and is ignored
by Git. It demonstrates behavior; its schematic angles and illustrative prose
are not production geometry or manuscript content.

## First usable scope

Manual creation, editing, removal, passage navigation, Chronologue markers and
connectors, one All Scenes relationship per reference, and nested Timetable rows.

Existing scene numbering, primary-date dragging, counts, author progress,
Duration/Runtime, manuscript export, and other timeline modes retain their
scene-based semantics. A reference cannot be selected as a scene for bulk edits,
promotion, narrative reordering, or manuscript export.

Automatic scanning, AI extraction, reference-specific subplot overrides,
cross-scene event deduplication, alternate-history branches, and standalone
linear timeline development are subsequent work. Do not introduce their
persistence or service scaffolding in the first implementation.

## Author data

An optional advanced author property, `Time References`, contains
declarations such as this synthetic example:

```yaml
When: "2026-10-14"
Time References:
  - Label: The station fire
    When: "1952"
    Kind: recollection
    Passage: "She remembered the fire of 1952."
  - Label: The years of letters
    When: "1986"
    End: "1989"
    Kind: mention
  - Label: The proposed departure
    When: "2040"
    Kind: possibility
```

- Required: human-readable Label, When, and Kind. Kinds: `enacted`,
  `recollection`, `mention`, `possibility`.
- Optional: End for an actual period, Passage for an exact prose excerpt.
- Date strings remain strings, retaining year/month/day/clock precision.
  The absence of End means a date at the stated precision, not an event lasting
  throughout that year/month. An explicit period is a different semantic case.
- Year/month boundary values used for ordering are internal bounds, never
  presented as a known January 1 date or clock time.
- Validate calendar components and range order explicitly. Do not accept a
  rolled-over invalid date merely because JavaScript constructed a Date.
- Unsupported dates and unresolved relative expressions remain visible in the
  editor with an explanation; they receive no invented chronological position.
  A valid, dated reference may be displayed even when its parent is undated.

Field enrollment must follow the advanced YAML manager contract. Do not silently
adopt, normalize, or overwrite a pre-existing custom property with this name.
Make field selection/enrollment explicit in the feature's setup. Do not add an
empty reference property to all scenes or replace user-customized templates.
Preserve unrelated scene fields and unrecognized entry properties on edits.

No operational IDs, confidence, provenance, review flags, or view state in YAML.
The first manual version needs no new persisted operational store. If later
work requires one, use a schema-stamped vault-local sidecar, not duplicate
accepted declarations.

## Identity and ownership

1. Parse the author array once through a shared typed boundary. Wheel, table,
   editor, and navigation consume the same normalized result and diagnostics.
2. Keep a reference separate from `TimelineItem` scene records. Do not create
   fake scene items or rely on their exclusion from every downstream counter.
3. Use the parent scene identity plus a declaration locator for in-session
   reference selection. Rendered occurrence identity additionally includes the
   ring. Labels are not unique identifiers.
4. A locator based on array position is only valid for the captured document
   revision. Revalidate the expected declaration before writing; invalidate
   selection after structural changes instead of editing the wrong reference.
   Reuse existing scene IDs; do not introduce another frontmatter ID scheme.
5. Resolve an optional Passage against current prose. A unique exact match can
   navigate/highlight it. Missing or repeated text is explicitly detached or
   ambiguous; retain the declaration and offer reattachment. No fuzzy relocation.

## Chronological placement

Primary `When` dates alone determine the displayed domain. References do not
expand that domain, shrink scenes, alter numbering, or move perimeter ticks.
The existing primary positions are returned unchanged even for dense references.

- In-range references interpolate between dated scene corners on All Scenes.
  Fill and Sequence affect subplot scene geometry, not reference placement.
- A wholly earlier date travels backward across the 12 o'clock seam, ending in
  an Earlier terminal just left of the seam. A wholly later date travels forward
  across it to a Later terminal on the right. A real connector gap and a small
  Lucide Activity icon mark the discontinuity; terminal labels include the actual date.
  The terminal is categorical and does not encode the omitted time distance.
  Terminals use a fixed four-degree angular offset from the seam across all
  rings, so horizontal clearance grows naturally with radius. Labels remain
  at scene bottoms; Earlier overflow text aligns its right edge away from the
  seam, preventing counts from being painted over by the adjacent scene. Only
  the Later side receives a small radial lift. Labels use 13-unit text, active
  connectors use one 3 px line, and the 18-unit Activity icon uses a 1.5 px line.
- Several off-range dates share an explicit date-count cluster at that terminal,
  with all declarations available in its popover and Timetable. They are never
  misrepresented as multiple references at one date.
- A date mark's details are a popover, not a one-line tooltip (2026-11-10, Eric:
  "The tooltip is not readable"). It opens on hover or focus, level with the
  mark and just outside the timeline on the mark's side, so it covers no scenes
  and leaves the route in view. It is an Instrument Panel (2026-12-22, Eric).
  The title bar names the date or the date count (Nov 27, 1811; 3 dates), with
  a readout on the right: the side, then the years, the number of references on
  one date, or a lone reference's kind (Earlier · 1807 – 1811; Earlier · 1194 BCE
  – 1184 BCE). A long readout wraps. Each reference
  has a ruled zone: its date and kind on one line, its label, source scene, and
  passage (two lines at most). A date or kind that the title bar already shows
  is left out of the zone. It doubles as a key to the timeline's symbols
  (2026-12-22, Eric): in a column down its left edge each date carries its own
  arrowhead, double arrowhead or diamond, each scene its circle, and the title
  the symbol the popover opened from. They are drawn as they stand at the top of
  the ring, so back points left and forward right. Notes for an overlap with the displayed period or
  the Earth calendar sit in the footer. A long list scrolls between the two
  bars. Clicking a group opens the same popover with each
  reference as a button; it stays open until a choice, Escape, a click outside,
  or a scroll. No "choose a reference" prompt. A finger has no hover, so its
  first tap on a lone reference opens the same popover, and a tap on the
  reference or a second tap on its mark opens the scene (2026-12-22), as scenes
  already do.
- Precision bounds classify wholly off-range dates. A year-only reference that
  overlaps a one-week manuscript remains in range with an overlap explanation;
  its year is never presented as a known January 1 date. Periods keep their full
  declared start/end in details; marker width is not duration.
- Without dated primary anchors in a ring, in-range references use their source
  corners and say No dated scenes in this ring. Without any primary dates in
  the manuscript, no earlier/later relation or calendar scale is invented.
- Connectors and their seam marks do not intercept pointer events. Small marker
  targets, labels and normal keyboard button activation support selection.

Primary elapsed gaps, overlap warnings, Duration and Runtime continue to use
primary scenes only. References never enter the primary re-date controller.

Earth dates remain the stored chronology anchor. Preserve the established
planetary-display contract and source precision; do not reinterpret a year-only
Earth reference as an exact planetary date. Runtime view must not assign a
reference its parent's reading time.

## Existing integration points, inspected 2026-10-14

| Responsibility | Existing implementation | Planned change |
| --- | --- | --- |
| Scene metadata | `src/services/SceneDataService.ts`, `src/types/timeline.ts` | Shared typed reference parsing; keep primary scene identity and counts |
| Managed field boundary | `src/sceneProperties/scenePropertyAdapter.ts`, `src/sceneProperties/scenePropertyPolicy.ts`, `src/utils/frontmatter.ts` | Explicit optional field enrollment, safe targeted writes |
| Scene chronological order | `src/utils/sceneHelpers.ts` (`buildChronologueSceneSequence`) | Preserve primary order; overlay references without changing scene/label positions |
| Angular slots | `src/renderer/utils/SceneLayout.ts` | Reference overlays on unchanged primary positions; existing modes keep their contract |
| Ring rendering and metadata | `src/renderer/renderers/RingRenderer.ts`, `src/renderer/components/Scenes.ts`, `src/renderer/components/SceneArcs.ts` | Directional arrowhead terminals and concentric interior tracks with seam discontinuities |
| Chronologue orchestration and labels | `src/renderer/TimelineRenderer.ts`, `src/renderer/utils/Chronologue.ts` | Consume shared positions; preserve primary-only duration/overlap overlays |
| Wheel/table hover | `src/view/interactions/TimetableLink.ts`, `src/timetable/timetableRegistry.ts` | Select one reference on All Scenes, retaining scene-path API behavior |
| Parent and child rows | `src/timetable/TimetableView.ts`, `src/timetable/timetableModel.ts` | Dedicated reference subrows outside file-row/bulk-selection maps |
| Passage review/navigation patterns | `src/sceneTime/manualTime.ts`, `src/services/SceneBodyIndex.ts` | Reuse suitable exact-prose primitives, preserving ambiguity checks; keep elapsed-time decisions distinct |
| Date display | `src/utils/date.ts`, `src/utils/whenFormat.ts` | One precision-aware reference boundary and formatter; do not globally change existing When interpretation |

The Timetable currently keys file rows, Gap, and Running time by scene path.
Reference subrows must not overwrite those maps or count as additional Bases
files. A Bases filter excluding a parent also excludes its references. Parent
sorting/grouping continues to determine where the child list is tucked in.

The existing lens, active column coloring, subplot spotlight, and multi-book
scope must apply through the parent scene. Reference hover reuses a computed
snapshot; it does not scan vault text or rebuild the timeline.

## Implementation sequence

1. **Contract and geometry spike.** Typed parser/diagnostics, precision rules,
   revision-safe locators, bounded overlay clustering, and circular connector
   geometry. Synthetic cases cover one scene in two subplots and All Scenes.
   Exit: real scene boundaries and reference positions agree without fabricating
   scenes or dates; density behavior and Fill/Sequence are demonstrated.
2. **Read-only vertical integration.** Manually declared references render in
   Chronologue and nested Timetable rows, with linked hover/selection and exact
   passage navigation. No author-vault fixtures or manuscript edits.
3. **Author controls.** Visible Add time reference action from selected prose,
   optional scene-level reference entry, targeted edit/remove, Undo, ERT/i18n
   controls, and actionable field-enrollment/validation states. Keep established
   keyboard bindings; no new global shortcuts.
4. **Native acceptance and feature audit.** Test the complete flow in a controlled
   test vault, then run the required report-first post-feature audit. Record any
   audit findings in the session and request approval only for cleanup edits
   that the audit playbook explicitly gates. Commit and push verified work per
   repository rules. A public release is separate work.

## Acceptance cases

- One dated scene, three references: a year-only recollection, a stated period,
  and a possible future. One scene belongs to two subplots: one rendered
  relationship per reference on All Scenes, one Timetable child list.
- Exact dates, day-only/year-only/month-only precision, invalid leap dates,
  reversed periods, unsupported expressions, and equal dates across scenes.
- Missing parent When, rename, deletion, reference reorder/edit, duplicate
  labels, stale dialog writes, deleted/repeated passage text, and scene scope.
- Outer/inner rings, Fill/Sequence, circle seam, small viewport/zoom, dense
  entries, dark/light appearance, CSS token resolution, keyboard focus and touch.
- Wheel-to-table and table-to-wheel hover, persistent selection, collapsed
  reference rows, Bases filters, spotlight, and active column coloring.
- Scene count, word totals, Runtime, elapsed gaps, overlap detection, manuscript
  export and Chronologue drag behave as before with the same primary scenes.
  Existing books without declarations produce unchanged geometry and behavior.

Meaningful tests target these behaviors and shared geometry, not source-shaped
assertions that merely restate implementation. Verification for runtime work:
`npx tsc --noEmit`, relevant Vitest suites, `npm run build-only`, and the native
acceptance flow. `build-only` avoids the auto-backup behavior of `npm run build`.

## Current delivery state

The manual prototype is implemented in `src/chronologue/timeReferences/`.
Right-click a Scene file to manage its references, or select prose and use the
editor menu's Add time reference action. First use explicitly enrolls the field
in the advanced Scene template; it does not populate existing scenes.

Native acceptance in the isolated **Chronologue References QA** vault covered
three primary scenes, three references on one scene across three visible rings,
Fill/Sequence, nested rows, linked selection, exact passage highlighting,
creation, Undo, and a rejected stale write. The status count stayed at three.
Source dates and surrounding prose were preserved. Native inspector checks
confirmed that the reference chrome's CSS tokens resolve to values.

No author manuscript or installed author-vault plugin was changed. Only the QA
vault received the build. Automatic extraction, native large-manuscript density
and performance, mobile/touch, and complete alternate-calendar acceptance remain
outside this prototype's native evidence. See the [feature audit](../audits/2026-10-14-chronologue-time-references.md) for
verification results and remaining concerns.


The 2026-10-15 seam revision is tested in **Chronologue Seam QA**, a disposable
copy under `Demo Vaults/Testing Vaults/2026-10-15 Chronologue reference seam/Working/`.
Its three primary scenes span June 1–7, 2026. Five same-date references to 1952,
one in-range date and one possible future in 2040 exercise seam routing, stacks,
overflow, linked selection and the existing question icon. The preserved Baseline
is outside the active vault. Only this Working copy receives the revision build.


The 2026-10-16 clarity correction renders references only on All Scenes. The
source marker and its selected scene caption identify ownership; only the
selected reference route appears. Ordinary scene hover does not reveal routes,
and a clicked reference remains pinned across hover activity. Chronologue Seam
QA now has four primary scenes, including the author's New Scene; all seven
reference declarations and the three source-scene subplot occurrences remain.
