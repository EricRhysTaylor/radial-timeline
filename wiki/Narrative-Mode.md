**Keyboard Shortcut**: `2`

Narrative Mode is your primary manuscript-order workspace. It displays all scenes from all subplots on the outer ring, organized by **act divisions** (default 3 acts, configurable in **Settings → Core → Acts**). Each act spans an equal segment of the 360° circle. This view emphasizes **Narrative time** (the order readers will experience the story). Subplot colors show story structure and balance.

<p align="center"><img src="images/mode-narrative.jpeg" alt="Narrative Mode Timeline" width="300"></p>

## Key Features

*   **Structure**: Scenes are distributed across Act 1..Act N. Each book has its own number of acts, set in **Settings → Core → Acts → Act count**.
*   **Book or Saga scope**: Switch between one active book and a combined Saga view.
*   **Subplot Colors**: The outer ring segments are colored by their subplot. This lets you quickly visualize which plot threads are dominant in each section of the book.
*   **Publishing markers**: Optional outer-ring placards show the part and chapter markers you have placed on scenes.
*   **Story Beats**: Displays story beats (like Save the Cat) along the timeline, helping you pace your narrative structure. Place each beat's note right after the scene where it happens. Hover a beat to light its scenes on every ring. A beat is either a moment or a run, as its template places it:
    *   **A moment** has one place in the book, such as Catalyst at 10%. It lights its own scene.
    *   **A run** covers a stretch of the book, such as Debate at 10–20%. It lights its own scene and every scene after it, up to the next run's scene, across acts. Moments inside it, such as Theme Stated inside Setup, don't end it.

    A beat in a custom beat system is a moment.
*   **Beat names in your book's terms**: Hold **Shift** to swap the beat labels to each beat's [In This Book](YAML-Frontmatter#beat-notes-yaml) name — "Debate" becomes "The Flight from Detection". Shift also shows the subplot ring key.
*   **Interactive Reordering**: You can drag scenes on the outer ring to reorder them. See [Reorder Scenes](How-to#reorder-scenes) for details.
*   **Scene right-click menu**: Add a scene after the current one, set a chapter marker, change Status, change Publish Stage, or flag it for Pulse — see below.
*   **Recent moves overlay**: Narrative Mode can show a top-left list of recent committed scene and beat moves. Toggle it in [Settings → Advanced → Timeline display](Settings-Advanced#timeline-display).
*   **Runtime view**: Click **RT** to see how long each scene runs and the running time of the book in reading order. See [Runtime view](#runtime-view).
*   **Heatmap**: Click **Heatmap** to color each scene by its Pulse grade. See [Heatmap](#heatmap).

<p align="center"><img src="images/mode-narrative-beats.png" alt="Narrative Mode with Save the Cat beats around the outer ring and the recent moves overlay at top left" width="480"></p>
<p align="center"><sub>Save the Cat beats around the outer ring, with the recent moves overlay at top left</sub></p>

## Pin Scene Details

Hover a scene to see its synopsis and other details on the wheel. The reading side of the wheel dims, and solid backgrounds behind the preview and both shortcut hints keep the text readable. Press **P** with focus on the timeline, or right-click the scene and choose **Pin scene details**, to keep the preview open. The **Scene details** button in the title bar opens the panel for the current scene.

A slanted pushpin marks the scene held in the panel. Hovering another scene highlights its wedge. **Settings → Advanced → Auto-expand clipped scene titles** also lets that wedge widen on hover. Press **P** over another scene to pin its details, or open that scene in the editor while the panel stays on the first one. Use the arrows to move through the manuscript, **Move to right** or **Move to left** to switch sides, and **Swap with editor** to exchange the pinned scene with the one open beside the timeline. Press **Escape** or click **Close scene details** to dismiss the panel.

<p align="center"><img src="images/release-9-0-scene-details.webp" alt="Pinned Scene Details for Bingley Arrives, including synopsis, cast and Pulse notes" width="499"></p>

## Subplot Alignment: Fill vs Sequence

The **alignment chip** at the left of the mode row switches how subplot rings lay out their scenes. It applies in Narrative, Chronologue, and Gossamer modes.

*   **Fill** (default) — subplot scenes spread evenly across each act, so every ring uses its full arc. Best for reading each thread on its own.
*   **Sequence** — every subplot scene sits at its true position in the full manuscript, aligned with the outer ring. Empty cells mark where a thread is dormant, so you can see at a glance where each subplot is active, where it disappears, and how the threads interleave across acts.

<p align="center"><img src="images/mode-sequence.webp" alt="Sequence alignment: subplot rings aligned to manuscript position with dormant stretches left empty" width="640"></p>
<p align="center"><sub>Sequence alignment — each subplot ring aligned to manuscript position; empty cells show where a thread is dormant</sub></p>

<a name="runtime-view"></a>
<a name="runtime-mode-pro"></a>
## Runtime View

Runtime follows **narrative order** — the order a reader, listener, or audience meets your scenes. The Runtime view shows how long each scene runs and how the minutes add up across the book.

- Turn it on with the `RT` keycap at the top left of the timeline, or the **Runtime** chip beside **Narrative** in the mode row. Click either again to turn it off.
- Every scene keeps its equal slice of the ring. Inside each slice, a blue arc grows with that scene's runtime, measured against the longest scene, with the scene's runtime at the arc's tip.
- A scene with no `Runtime` value shows a short red stub, so you can see which scenes still need an estimate.
- Around the perimeter, each tick shows the running time when that scene begins: `0:00` at the first scene, and the book's total at the end of the last.
- Click any two scenes to see the runtime from the first through the second, both scenes included. Click a selected scene again to release it.
- The book's total runtime appears at the center of the timeline.

<p align="center"><img src="images/runtime-narrative.webp" alt="The Runtime view in Narrative mode: a blue runtime arc in every scene, running times around the perimeter, and the book's total of 13:30:34 at the center" width="600"></p>
<p align="center"><sub>Runtime view — each scene's arc and the running time around the book</sub></p>

While the Runtime view is on, clicks select scenes for comparison; turn it off to open scenes or drag them into a new order. Act labels, beat labels, and chapter placards rest while the running totals use the perimeter.

**Use cases:**
- **Screenplay pacing** — Check act timing and scene balance in screen time
- **Audiobook planning** — See where each chapter starts in the listening time
- **Podcast structure** — Plan episode segments with time awareness

**How to use:**
1. Enable Runtime Estimation in **Settings → Core**
2. Configure a runtime profile matching your content type (Novel or Screenplay)
3. Run **Runtime estimator** from the command palette to fill each scene's `Runtime`
4. Switch to Narrative mode (`2`) and click `RT`

> [!NOTE]
> Runtime estimates appear in scene hover tooltips when Runtime Estimation is enabled. See [Settings → Runtime estimation](Settings-Core#runtime-estimation) for configuration and [Runtime estimator](Commands#runtime-estimator) for the estimate. With a [Timetable](Timetable) open, the Runtime view adds a **Running time** column.

<a name="heatmap"></a>
## Heatmap

Heatmap shows where your book is strong and where it needs work, in one look. It colors each scene by the grade it got from [Scene pulse analysis](AI-Pulse-Analysis).

Click **Heatmap** beside **Runtime** in the mode row. Click it again to get your subplot colors back.

*   **Green**: grade A.
*   **Amber**: grade B.
*   **Red**: grade C.
*   **Gray**: a scene with no grade yet.
*   **White**: a beat note. Beats have no grade.

Each scene’s number square takes the same color as its scene. On a long book, where the timeline shows round numbers only, each scene’s small mark takes that color.

<p align="center"><img src="images/release-8-8-graded-number-squares.webp" alt="Pride and Prejudice in Narrative mode with Heatmap on, dark theme: the Heatmap chip beside Runtime in the mode row, scenes in green, amber and red by Pulse grade, scenes with no grade in gray, white beat notes, and each number square in its scene's color" width="640"></p>
<p align="center"><sub>Heatmap on: each scene in the color of its Pulse grade</sub></p>

**Heatmap** appears in Narrative mode.

## Scene Right-Click Menu

Right-click any scene on the timeline to open a context menu that lets you add a scene or update scene frontmatter without opening the note. The current value in each group is marked with a checkmark.

**Add scene** — inserts a new scene after the selected one, using that scene as the anchor for placement and context.

**Set chapter** — adds, edits, or clears the `Chapter:` marker on the selected scene. The panel previews current chapter containers so you can see how the marker affects the manuscript structure.

**Status** — set `Status` to **Todo**, **Working**, or **Complete**. When you mark a scene **Complete**, the `Due` date is automatically set to today, keeping the [Progress Mode](Progress-Mode) completion estimate and pace tracker accurate.

**Publish Stage** — set `Publish Stage` to **Zero**, **Author**, **House**, or **Press**. Useful for moving scenes through revision tiers without leaving the timeline.

**Flag Triplet Pulse** — sets `Pulse Update: Yes` on the scene so the next [Scene pulse analysis](Commands#scene-pulse-analysis-manuscript-order) run will reprocess it.

**File actions** — Obsidian's own menu for the scene's note: **Open in new tab**, **Open to the right**, rename the note, move it to another folder and more. It needs Obsidian 1.16.1 or newer.

**Remove from timeline** — takes the scene off the timeline and out of the manuscript without moving or deleting the note. Only its `Class` property is removed; the note stays in its folder with its text, ID and every other property. The [Timetable](Timetable) keeps listing it in place as a note with no Class, and **Promote to scene** puts it back as the same scene.

The timeline refreshes immediately to reflect the change.

## Book and Saga Scope

The title-bar book selector controls which manuscript the timeline shows.

*   Choose a book to inspect one Book Manager profile.
*   Choose **Saga** to combine all configured books into one multi-book Narrative timeline.
*   Saga scope is available when more than one Book Manager profile is configured.
*   Saga scope displays the combined manuscript order in Narrative Mode.

<p align="center"><img src="images/feature-saga.png" alt="Narrative Mode saga view across multiple books" width="560"></p>
<p align="center"><sub>Saga view in Narrative Mode — multiple books combined into one manuscript-order timeline</sub></p>

## Chapter and Part Placards

Narrative Mode can show publishing-aware placards on the outside of the scene ring:

*   **C** — a `Chapter:` field starts a chapter at that scene.
*   **P** — a `Part:` field starts a part at that scene.
*   **P/C** — a scene that opens both.

Placards show the markers you place on scene notes. Set them from the scene right-click menu (**Set part…**, **Set chapter…**) or by editing the field directly.

Placards appear whether or not the selected PDF layout prints them — the marker is your structure, and the layout only decides what reaches the page. Hovering a **P** tells you what the current layout will do with it, including when that layout prints no Parts at all.

Turn placards on with **Settings → Advanced → Chapters & scene notes → Show part and chapter markers**.

<p align="center"><img src="images/feature-parts-chapters.png" alt="Narrative Mode chapter and part markers around the perimeter" width="560"></p>
<p align="center"><sub>Publishing markers on the perimeter — chapter starts, part boundaries, and combined Part/Chapter breaks</sub></p>

## Character Lanes

Character lanes follow the main characters through the book, in the order a reader meets the scenes. Up to four thin lanes sit just inside the outer ring, one per character, each in its own color.

<p align="center"><img src="images/character-lanes.webp" alt="Pride and Prejudice in Narrative mode with four character lanes inside the outer ring, and the ring key open listing the six rings and the lanes for Elizabeth Bennet, Mr. Bennet, Jane Bennet and Mrs. Bennet, their names also shown on the wheel" width="600"></p>
<p align="center"><sub>Character lanes with the ring key open — titles across the bottom of the wheel read upright</sub></p>

*   **Who gets a lane**: the four characters who are POV in the most scenes. If fewer than four characters ever hold POV, the remaining lanes go to the characters who appear in the most scenes.
*   **Tall mark**: a scene told from that character's point of view.
*   **Short mark**: a scene the character is in.
*   **No mark**: the character is absent, so a run of empty lane shows how long they are gone.

A scene's characters come from its `Character:` list. The first name is the POV character, or the first several when the scene's `Narration:` names a count such as `two`, marked by the book's narration. Hover a mark to outline it, light its scene and show the character's name right beside it.

The names are in the **ring key**: hover or click the layers icon in the title bar, or hold **Shift**. The key lists the lanes below the rings, each beside its color, and while it is open the names also appear on the wheel, stepped back from 12 o'clock along their lanes. Hover a character in the key to light every scene they're in, across all the rings. The eye button beside **Character lanes** in the key shows or hides the lanes.

The lanes take a little room from the rings. Turn them on with the eye button in the ring key, or with **Settings → Core → Narration → Character lanes**.

## Dominant Subplots

When a scene belongs to multiple subplots, the outer All Scenes ring must choose one color. You control which subplot wins:

*   Click a scene in a subplot ring to use that subplot's color for all its shared scenes on the outer ring.
*   To restore Main Plot for scenes it shares with other subplots, click a Main Plot colored scene on **All Scenes**. Opening a beat or a scene in another color on that ring leaves your choices unchanged.
*   If every Main Plot scene has another color, right-click a shared scene and choose **Restore default subplot color**. This restores that scene alone. Click its Main Plot color on **All Scenes** to restore the others.
*   **Folded corner indicator**: Each subplot ring shows a small folded corner motif at its start. The corner has three states:
    *   **Missing** — the subplot is not assigned to this scene.
    *   **Gray** — the subplot is assigned but is not dominant.
    *   **Darker hue** of the subplot ring color — this subplot is dominant and expressed on the outer ring above all others.
