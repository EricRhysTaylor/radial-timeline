Open the Obsidian Command Palette and type `Radial Timeline` to filter the list:
*   **Mac**: `Cmd + P`
*   **Windows/Linux**: `Ctrl + P`

<p align="center"><img src="images/ui-commands.png" alt="Radial Timeline Commands" width="600"></p>
<p align="center"><sub>Radial Timeline Commands in the palette</sub></p>

## Command Index

To browse alphabetically, leave the search box empty and scroll to **Radial Timeline**. Recently used commands appear at the top. Once you type, Obsidian ranks the results by how closely they match. Type a feature name like `Inquiry` or `Timetable` to narrow the list.

1. **[Author progress report (APR)](Author-Progress-Report)** ← standalone guide
2. **[Book Designer](Book-Designer)** opens your story workspace. **Book Manager** organizes books and folders. **[Scene Builder](Scene-Builder)** creates a starting outline.
3. **[Book renumber scene and beat notes](Settings-Advanced)**: renames scene and beat notes so their numbers run 1, 2, 3 in book order.
4. **[Canvas convert cards to scenes or sketches](#canvas-convert-cards-to-scenes-or-sketches)**
5. **[Canvas create subplot branches](#canvas-create-subplot-branches)**
6. **[Cast audit](#cast-audit)**
7. **[Date audit](#date-audit)**
8. **[Date scaffold](#date-scaffold)**
9. **[Edit scene time](Scene-Time#edit-scene-time)**
10. **[Export to PDF, Word, Markdown](Manuscript-Export)** ← standalone guide
11. **[Gossamer analysis](#gossamer-analysis)**
12. **[Gossamer score manager](#gossamer-score-manager)**
13. **[Import a manuscript](#import-a-manuscript)**
14. **[Inquiry ask all questions](#inquiry-ask-all-questions)**
15. **Inquiry open**: opens the [Inquiry View](Inquiry).
16. **[Manuscript import](#onboard-manuscript)**
17. **[Marker add](Manuscript-Markers)**: adds a marker to the scene you're editing.
18. **[Markers open](Manuscript-Markers)**: opens the Markers sidebar.
19. **[Note create](#create-note)**
20. **[Planetary time calculator](#planetary-time-calculator)**
21. **[Runtime estimator](#runtime-estimator)**
22. **[Scene promote note](#scene-promote-note)**
23. **[Scene pulse analysis (manuscript order)](#scene-pulse-analysis-manuscript-order)**
24. **[Scene pulse analysis (subplot order)](#scene-pulse-analysis-subplot-order)**
25. **[Scene time assignment](Scene-Time)** ← standalone guide
26. **[Subplot manager](#manage-subplots)**
27. **[Summary scene refresh](#summary-refresh)**
28. **Timeline open**: opens the [Radial Timeline View](Radial-Timeline-View).
29. **[Timeline search](#search-timeline)**
30. **[Timetable open](#timetable-open)**
31. **[Timetable reset columns to recommended](#timetable-reset-columns-to-recommended)**
32. **[Timetable restore a Radial Timetable view](#timetable-restore-a-radial-timetable-view)**
33. **[Welcome screen](#welcome-screen)**
34. **[Writing Studio open](Writing-Studio)** ← standalone guide

## Conditional Visibility

Some commands are hidden until their required feature is enabled. Others remain visible but stop with a setup message if prerequisites are missing:

*   **Scene pulse analysis**, **Summary scene refresh**, and **Gossamer analysis** appear only when **AI features** are enabled in [Settings → AI](Settings-AI).
*   **Inquiry open** stays listed and opens with AI off, so you can read saved sessions, including the Story Vaults', without an API key. Running a new question needs AI turned on and a provider. See [Inquiry](Inquiry).
*   **Gossamer analysis** also needs an active beat system, story beats, and scene content. To score by hand without AI, use **[Gossamer score manager](#gossamer-score-manager)**.
*   **Runtime estimator** configuration lives in [Settings → Core](Settings-Core#runtime-estimation).
*   With AI off, the **Date audit** AI scan and the runtime estimator's AI mode tell you AI is off instead of running.
*   **Planetary time calculator** is visible, but it needs at least one configured planetary profile before it can produce a conversion.
*   **Inquiry ask all questions** stays listed with AI off, and tells you why instead of opening its card.

---

<a name="create-note"></a>
## Note create

Opens the guided Radial Timeline note selector.

The selector is organized into three families:

*   **Scene** — Core scene, scene with advanced properties, screenplay scene, podcast scene.
*   **Manuscript matter** — Front matter, back matter, `BookMeta`.
*   **Story world** — Beat and Backdrop.

After you choose a subtype, the file is created in the active book folder and opened immediately. Scene creation includes built-in scaffolds: minimal properties for basic scenes, richer metadata for advanced scenes, screenplay/podcast body scaffolds plus runtime defaults for those types.

Related: [Scene Properties (Core + Advanced)](YAML-Frontmatter).

---

## Import a manuscript

Opens the drop screen. Drop in a Scrivener export, a Word file, or a folder of scenes, and see your book on the timeline before anything is made. Set its title, acts and subplots, then click **Import**.

See [Import a manuscript](Onboard-Existing-Manuscript).

---

<a name="onboard-manuscript"></a>
## Manuscript import

Opens the older import window. Use it to change where scenes split, get help from AI, review the cast, or make character and place notes. To bring in a book without those, use [Import a manuscript](#import-a-manuscript). **Structure only — no AI** is the default; AI assistance is an explicit choice.

Choose the source, check export readiness and narrative order, confirm scene boundaries and metadata mappings, then review before applying. Imports create a separate book folder and preserve the original source.

See [Import a manuscript](Onboard-Existing-Manuscript) for Scrivener export instructions and one-time metadata mapping.

---

<a name="timeline-order"></a>
<a name="date-scaffold"></a>
## Date scaffold

Opens **Date Scaffold**. It fills in a `When` date for each scene that has none. It uses no AI. You do not need it to use Chronologue, which already keeps an undated scene beside the scene before it.

<p align="center"><img src="images/panel-timeline-order.png" alt="Date Scaffold for Pride and Prejudice with 2 a day picked and Ripple on. The list shows scenes in book order with their dates. Jane's Admiration is marked needs review, Lucas Visit is marked edited after moving one day later, and the scenes after it are marked shifted" width="560"></p>

**Pick the spacing.** Choose **Daily**, **2 a day**, **3 a day**, **4 a day** or **Weekly**. Under each choice are the times of day it uses, such as Morning → Evening. Each new date continues from the dated scene before it. Scenes that already have a date keep it. A new date after a flashback continues from the main story.

A book with no dates at all also asks for the date and time of the first scene.

**Check the list.** Every scene is listed in book order with the date it will have. A scene marked **new** gets a date. On any row you can:

*   move the scene one day earlier or later with the arrows;
*   set morning, afternoon, evening or night;
*   open the clock icon to see the scene's earlier dates and put one back.

A scene dated before the scene ahead of it is marked **needs review**. Click **Needs review** to list only those.

**Ripple.** Turn on **Ripple** when a whole stretch of the story should move. Move one scene to another day, and every later scene moves by the same number of days. Each keeps its own time of day. Flashbacks stay where they are. Changing a time within the same day moves only that scene.

**Apply.** **Apply** writes the dates and saves a snapshot of the dates it replaced. **Restore Last Snapshot** puts them back. It skips a scene whose date you have changed since.

A date written as a day, such as `1811-11-16`, stays a day. The Scaffold adds a time only when you pick one.

Use [Date audit](#date-audit) to check the dates a book already has.

Related: [Chronologue Mode](Chronologue-Mode).

---

<a name="timeline-audit"></a>
<a name="date-audit"></a>
## Date audit

Opens **Date Audit**. It lists the scenes whose `When` date needs a look.

<p align="center"><img src="images/panel-timeline-audit.png" alt="Date Audit for Pride and Prejudice listing three scenes that need a look: Jane's Admiration and Easter at Rosings are dated before the scene ahead of them, and Wickham Introduced has a date Radial Timeline can't read" width="560"></p>

**Without AI, it reports three things:**

*   **A date it cannot read**, such as `sometime after the ball`.
*   **A scene dated before the scene ahead of it in the book.** A flashback is expected to jump, so it is left alone. A date with no time is a day: a scene later that same day is in order.
*   **A different full date in the scene's text.** If the text says "November 18, 1811" and `When` is another day, the audit quotes the line and suggests that date.

A scene with no `When` is counted in the header and is never a problem. You can audit a book that is only partly dated.

**The AI scan is optional.** It reads each scene's text and checks the date against the wording: "the next morning", a memory, a flashback. Choose **Scenes that need a look** or **Whole book**, then click **Check dates with AI**. **Stop scan** ends it and keeps nothing from it. It uses the AI provider in [Settings](Settings). With Anthropic and Auto, the scan uses Claude Haiku 5.5. A model you pin takes priority.

**Accept dates one scene at a time.** Open a scene's row to see what was found and the words it was found in. If the row has a suggested date, click **Use this date**. **Open scene** opens the note.

**Apply.** **Apply accepted dates** writes only the dates you accepted and saves a snapshot first. To put them back, use **Restore Last Snapshot** in [Date scaffold](#date-scaffold).

**Check again** runs the audit again after you edit your notes.

Related: [Date scaffold](#date-scaffold), [Chronologue Mode](Chronologue-Mode).

---

<a name="manage-subplots"></a>
## Subplot manager

Opens the subplot manager for bulk cleanup. Use it when subplot names have drifted.

The title bar names the active book and how many subplots it has. Each subplot shows its ring color and a bar for its scene count, with **Rename** and **Delete** buttons on its row:

*   **Rename** a subplot in the active book's scene files. Its own color, if it has one, and the Canvas cards given it go with the new name; renaming here rather than in each scene's properties is what keeps them.
*   **Delete** a subplot from the timeline. The row asks you to confirm before anything changes.
*   **Create subplot** at the bottom of the dialog starts a new one.

The main plot is marked with a map pin. It stays in ring 1 whatever it is called and includes any scene without a Subplot. Each book names its own main plot (**Main Plot** until you rename it): renaming it updates only the active book's scenes, the dialog says how many before anything is written, and a name another subplot already uses is refused. The main plot can't be deleted. Removing a subplot moves any scenes that only belonged to it back to the main plot.

Related: [Narrative Mode](Narrative-Mode).

---

<a name="summary-refresh"></a>
## Summary scene refresh

Regenerates scene summaries with AI. With Anthropic and Auto, Claude Haiku 5.5 writes both the Summary and the optional Synopsis. The word target guides the model and the saved text can vary in length.

Writes:

*   **Summary** — the longer corpus-oriented summary.
*   **Synopsis** — optional, if you enable `Also update Synopsis`.

Run modes: flagged scenes, missing summaries only, missing/weak/stale, or regenerate all. You can also set target summary length, weak-summary threshold, and optional Synopsis update length.

This command is separate from scene pulse analysis: **Pulse** writes short structured editorial feedback per scene; **Summary scene refresh** writes longer summary text for corpus-level use.

Related: [AI Pulse Triplet Analysis](AI-Pulse-Analysis), [Inquiry View](Inquiry).

---

<a name="search-timeline"></a>
## Timeline search

Opens the timeline search bar.

Choose **Timeline fields**, **Scene body**, or both in **Search options**. Press **Enter** for text search, or enable **Local LLM assist** for concept matching with verified evidence quotes. See [Search](How-to#search) for scope, highlighting, and local AI setup.

Related: [How to → Search](How-to#search).

---

<a name="gossamer-analysis"></a>
## Gossamer analysis

Click **Run Gossamer** to score the active signal with AI. Appears only when AI features are on; to score by hand, use [Gossamer score manager](#gossamer-score-manager).

Works against the active beat system and the active signal — Momentum, Tension, Activity, or Interiority. AI scores the supplied manuscript material independently of your visual Momentum ranges.

Related: [Gossamer Mode → AI Analysis](Gossamer-Mode#ai-analysis).

---

<a name="runtime-estimator"></a>
## Runtime estimator

Opens the runtime estimation panel. With Anthropic and Auto, AI estimates for novels, audiobooks and screenplays use Claude Haiku 5.5.

<p align="center"><img src="images/panel-runtime-estimator.png" alt="Runtime estimator panel" width="520"></p>

Used for novels, audiobooks, and screenplays. The panel works with runtime profiles and can estimate duration across different scopes and filters.

Related: [Settings → Core → Runtime estimation](Settings-Core#runtime-estimation), [Narrative Runtime view](Narrative-Mode#runtime-view).

---

<a name="inquiry-omnibus-pass"></a>
<a name="ask-every-inquiry-question"></a>
<a name="inquiry-ask-all-questions"></a>
## Inquiry ask all questions

Opens the Inquiry view with a card below the glyph, ready to ask every enabled question for the book or the saga. The **Ask all** button in the Inquiry title bar does the same.

The run asks one question at a time, Setup through Payoff, and saves a brief and a log for each. Click **Stop run** at any time, and **Resume** to ask the rest. At the end, an index note links every brief.

Related: [Ask every question](Inquiry#ask-every-question), [Running an Inquiry](Inquiry#running-an-inquiry).

---

<a name="gossamer-score-manager"></a>
## Gossamer score manager

Opens the manual score-entry panel for the active signal.

<p align="center"><img src="images/panel-gossamer-score-manager.png" alt="Gossamer score manager panel" width="560"></p>

Supports manual score entry, score justifications, run history cleanup and normalization, and working with saved beat runs. Create beat notes for the active beat system before opening the panel.

Related: [Gossamer Mode → Manual Entry](Gossamer-Mode#manual-entry).

---

<a name="planetary-time-calculator"></a>
## Planetary time calculator

Opens **Planet time**: the active book on Earth's clock and a world's clock, side by side.

*   **The book's span** shows two bars, Earth and the world, lined up by the real moment. Each scene is a dot on its bar. The two scenes the world is linked through are joined by a dashed line, with the distance between them.
*   **Link Mars to Earth** opens at the top when you choose **Link Mars through this scene…** on a scene's right-click menu. While you pick, the bars show the new link. **Link Mars** saves it, and **Cancel** keeps the old one. See [Scenes on other worlds](Chronologue-Mode#scenes-on-other-worlds).
*   **Drag the time bar** across either bar to read any moment. The bar lights up when the pointer is over the bars, and a small ↔ above it shows it moves. Click a dot to put the time bar on that scene. With the time bar focused, the arrow keys move it an hour and Page Up and Page Down move it a day.
*   **One day at the time bar** shows twelve Earth hours each side of the time bar, with a lane for each time zone the book uses: its **Setting time zone** first, then each city its scenes are in, then each of the world's zones its scenes use. Night is shaded. On Earth that is when the sun is down in the lane's city. On a world, it is the first and last quarter of each of its days.
*   **Each lane's time** sits in a tag on the time bar, where the bar crosses the lane. A tag also gives the day when that lane is on a different day from the date line under the lanes, such as "12:37 AM Tue" in Rome. That line gives the full date on Earth and on the world.
*   **Convert a date** converts between Earth and the world. **Convert** moves the time bar to that moment. The Earth date is read on the book's clock: its **Setting time zone**, or no time zone when the book has none, as the book's Whens are read. The copy button copies a YAML-friendly result block.

Pick the world in **Active profile** at the top. It uses the planetary profiles from [Settings → Core](Settings-Core).

Related: [Scenes on other worlds](Chronologue-Mode#scenes-on-other-worlds), [Planetary Calendar](Chronologue-Mode#alt-sub-mode).

---

<a name="scene-pulse-analysis-subplot-order"></a>
## Scene pulse analysis (subplot order)

Opens the subplot pulse selector first, then runs pulse analysis for a selected subplot.

The subplot selector shows flagged scenes, processable scenes, and total scenes. From there you can choose **Process flagged scenes**, **Process entire subplot**, or **Purge all pulse** for that subplot.

Related: [AI Pulse Triplet Analysis](AI-Pulse-Analysis), [Subplot manager](#manage-subplots).

---

<a name="scene-pulse-analysis-manuscript-order"></a>
## Scene pulse analysis (manuscript order)

Opens the pulse command panel for manuscript-order analysis.

Run modes: process open scenes, process flagged scenes, process unprocessed scenes, or reprocess all scenes.

Related: [AI Pulse Triplet Analysis](AI-Pulse-Analysis), [Summary scene refresh](#summary-refresh).

---

## Timetable open

**Radial Timeline: Timetable open** opens or focuses the Bases view for the timeline’s current book or saga. Enable the Bases core plugin first. See [Timetable](Timetable).

---

## Timetable reset columns to recommended

**Radial Timeline: Timetable reset columns to recommended** gives the active Timetable view the recommended columns for its scenes, after a confirm, and clears its saved column widths. Filters, sorts, grouping, and the file’s other views stay as they are. The same action is in the column header menu. See [Columns](Timetable#columns).

---

## Timetable restore a Radial Timetable view

**Radial Timeline: Timetable restore a Radial Timetable view** adds a fresh **Radial Timetable** view to the open `.base` file with the recommended settings, for when you have deleted or reshaped yours. Your other views, the Base filters and your notes stay as they are. The same action is in the `.base` file’s menu and under the **?** beside **Saved views**. See [Saved views](Timetable#saved-views).

---

## Scene promote note

**Radial Timeline: Scene promote note** reviews a sketch or unclassified note for conversion to a scene, preserving its text and existing properties. See [Promoting notes](Timetable#promote-a-note-to-a-scene).

---

## Cast audit

**Radial Timeline: Cast audit** compares character names, aliases and linked notes from the active book. The audit is read-only and makes no AI requests. See [Review cast](Onboard-Existing-Manuscript#review-cast).

## Canvas create subplot branches

**Radial Timeline: Canvas create subplot branches** builds a new Canvas of the book’s scenes, one branch per subplot. The same dialog opens from the timeline title bar and the Timetable’s **Canvas map** button. See [Canvas subplot branches](Timetable#canvas-subplot-branches).

---

## Canvas convert cards to scenes or sketches

**Radial Timeline: Canvas convert cards to scenes or sketches** turns text cards on the open Canvas into scenes or sketches in a book. See [Bring ideas from Canvas](Timetable#bring-ideas-from-canvas).

---

<a name="welcome-screen"></a>
## Welcome screen

**Radial Timeline: Welcome screen** shows the welcome screen in the timeline view, in any vault, even one with scenes. Close it with the **×** in its corner to return to the timeline as it was. A new vault shows the welcome once; after you close it, an empty book opens on the empty timeline, whose small **Welcome** link brings it back.
