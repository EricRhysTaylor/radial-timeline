<p align="center"><a href="https://youtu.be/5DsKdFLLeOU"><img src="https://i.ytimg.com/vi/5DsKdFLLeOU/maxresdefault.jpg" width="560" alt="Chronologue Mode walkthrough"></a></p>
<p align="center"><sub>Chronologue Mode walkthrough · Full video on YouTube</sub></p>

Chronologue arranges your scenes by story-world time, so you can build and check the chronological backbone of your story. It is particularly valuable for non-linear narratives, mysteries, thrillers, or any story where **when events happen** differs from **when you reveal them**. The palette matches Narrative mode (subplot colors only) so the timing comparisons stay clean while Progress mode retains the Todo/Working/Overdue and progress-stage overlays.


## Scenes in different time zones

Set **Where** in **Scene time** to put a scene on the clock where it happens. Chronologue orders Earth scenes by when they happen. A scene can also take its **Time zone** from its Place note or the book’s **Setting time zone**.

The **Setting time zone** is where the book mostly takes place. Scene times are read on that clock, never on your computer’s time zone. Set it in **Book setup** (Settings → Core → Books, the button on the book). In Chronologue, use **TZ** to choose a clock. **Setting** shows every scene on the book’s clock. **Scene** shows each scene on the clock of the place it happens. A book without a **Setting time zone** shows each scene on its own clock. See [Edit scene time](Scene-Time#edit-scene-time).

## Scenes on other worlds

A scene happens on another world when its **Time zone** names that world and one of its time zones, such as `Mars / Tharsis Gate`. It can also get that zone from its Place note or the book’s **Setting time zone**.

**Set up the world first.** In **Settings → Core → Planetary calendar system**, pick the world's calendar. Then:

- List its places in **Time zones**, one per line. Give each one how far it is ahead or behind the world's main clock, such as `Tharsis Gate -0:30`. A line with no time is on the main clock.
- Leave **Linked to Earth** on, and link the world through two scenes you know (below).

**Link a world through two scenes.** Right-click a scene on the timeline and choose **Link Mars through this scene…**. The item shows only in a book that uses another world. Planet time opens with a **Link Mars to Earth** panel at the top, and the scene you clicked is already picked. A scene on Mars goes in the first menu, an Earth scene in the last. Pick the other scene and how far apart the two are. The panel reads as a sentence: *18 Landing at Jezero* happens *30* *Earth days* *after* *4 Launch*. The line under it gives that one moment on both clocks: *So Sol Year 30, Aries 26, 16:00 at Jezero Base is Thu Jan 8, 2026 @ 4PM in Chicago.* The bars below move to show the new link. Click **Link Mars** to save it. Then every scene on that world moves with it in Chronologue, each in its own time zone. **Cancel** keeps the link you had.

The world's scene needs a When on the world's own calendar. The other scene must already be placed in real time, on Earth or on a world already linked. A world with no scenes yet can be placed by number: in **Settings → Core → Planetary calendar system**, click **Set by number**.

**The link stays put.** It lives in the plugin's settings and never changes a scene. If one of its two scenes gets a new When, a line asks: *Mars was linked through 4 Launch, and 4 Launch has moved 2 days. Update the link?* **Update link** keeps the sentence and moves the world's scenes with the scene. **Keep it** keeps the world's scenes where they are and rewrites the sentence to match. Scene time asks right after you save, once for each world linked through that scene. A link scene that is renamed stays linked. One that is deleted keeps the link, and the line offers **Pick another scene**.

**From Scene time.** On a world that isn't linked yet, Scene time says so at the top. **Link through this scene** opens the same panel in Planet time, with this scene picked. The scene needs a When on the world's calendar in its **When** property first; until then the button reads **Link Mars**.

**In Settings.** **Planetary calendar system** shows the link as one line: *18 Landing at Jezero happens 30 Earth days after 4 Launch.* **Change in Planet time** opens the panel. **Remove link** keeps the world where it is, as a number in **Epoch offset (Earth days)**.

**See it in Planet time.** The **Planetary time calculator** command opens Planet time. It shows the book's scenes on Earth's bar and the world's bar, with the two link scenes joined by a dashed line. Drag the time bar to read every clock the book uses at any moment. See [Planetary time calculator](Commands#planetary-time-calculator).

**Chronologue places the scene among Earth scenes.** Drag it like any other scene. Its **Time zone** stays on that world.

**Write When on either calendar.** An Earth date and time, such as `2025-12-09 21:25`, is read on the book’s **Setting time zone**. A book with no **Setting time zone** reads it as written. A date on the world's own calendar is read on the scene's zone, such as `Sol Year 30, Aries 27, 16:00` at Tharsis Gate. Write it the way the hover shows it; the epoch word and the weekday are optional. A calendar with no month names takes `Year 30, month 10, day 1, 16:00`.

**A drag keeps the form you wrote.** An Earth When gets a new Earth date. A When on the world's calendar gets a new date on that calendar. **Ripple** in the timeline repair tool keeps it the same way, and moves a scene on another world by its own days. Move a scene two days, and a Mars scene after it moves two sols, so it keeps its Mars time of day. Earth scenes after it move two Earth days. In the **Place scene in time** window, **Same time** keeps the world's time of day for it: a Mars sol has 25 hours, so the Earth time moves instead.

**Scene time has an Earth / world switch.** For a scene on another world, two buttons above **Date** pick the calendar, such as **Earth** and **Mars**. Switching keeps the same moment and rewrites the fields on the other calendar. On the world side, a line under the fields gives the same moment on Earth. **Save** writes **When** in the form the switch shows.

**Both clocks show.** The hover gives the Earth time, then the world's own clock in its zone: *Mars · Tharsis Gate · Sol Year 30, LUN Mesha 1, 24:30*. The **Place scene in time** window shows the world's clock under each time it offers. With **Alt** on, the rim shows a world scene's time on its own zone's clock.

**A map for each world.** Under **The same moment around this book**, Scene time shows Earth's map, then a map of each world the book has places on. Each map starts with the planet, its name and the date on its own calendar, such as *Mars  Sol Year 30, Aries 26*. A dashed line, *the same moment*, sits between them. Each place sits on the world's equator, as far round from the main clock as its time zone is: a place 2 hours ahead on a 24-hour world is 30° east. Dark is night on each world, from that world's own sun at the moment. A place in the dark says so: *Tharsis Gate 03:10 · night*. The map is drawn from the world's **Looks like** in **Planetary calendar system**. A world with **Linked to Earth** off shows its places with no clocks and no night, and a line saying why.

**A world Chronologue can't place.** A scene stays in book order, beside a nearby scene, when its world:

- has **Linked to Earth** turned off,
- isn't set up in **Planetary calendar system**, or
- has no time zone by that name.

Drag it and a notice says which one in a line, with a link to fix it. A world with **Linked to Earth** off gets **Link Mars in Planet time**, which opens the Link panel with that scene picked. A world or time zone that isn't set up gets **Open Planetary time**, which opens that part of Settings.

## Core Workflow

1.  **Add known timing**: Fill in `When` when the story supports a date (YYYY-MM-DD, optionally HH:MM), and `Duration` when useful (e.g., "2 hours", "3 days", "1 week"). Leave uncertain dates blank.
2.  **Switch to Chronologue mode** (press `3` or use the top-right navigation): Scenes rearrange to show story-world event order across the full 360° circle.
3.  **Activate the Shift sub-mode** (press `Shift`, use `Caps Lock`, or click the Shift button): See the bones of your story's temporal structure for all scenes and subplots.
4.  **Compare elapsed time**: In the Shift sub-mode, click two scenes to see the elapsed story-time between them with the duration arc. Keep clicking more scenes as needed.
5.  **Analyze time gaps**: Also in the Shift sub-mode, discontinuities (large time jumps) appear with an infinity symbol — identify gaps that might need bridging scenes.
6.  **Feel the pace of story time**: Turn on **Time scale** so a scene that covers more story time takes more of the ring.

> [!NOTE]
> **Date formats**: A calendar anchor needs at least a year. Year-only (`When: 2045`), year+month (`When: 2045-07`), and textual month+year (`When: July 2045`) work — omitted pieces default internally to the first day at noon. Month-only, day-only, and time-only values cannot establish a calendar anchor. A scene can still appear in Chronologue with `When` blank.
>
> **Dates before the common era**: Write `BCE` (or `BC`) after the date: `When: 1184-06-14 BCE`, `When: 1184-06-14 20:00 BCE`, `When: June 1184 BCE`, `When: 44 BCE`. Years count down toward 1 BCE, which is followed by 1 CE; there is no year 0. Labels name the era (`1184 BCE`), and a book that runs into the common era names `CE` on its later years too.

## Other periods inside a scene

Add **Time References** for memories, mentions, enacted passages, and possible futures while keeping the scene’s primary `When`. Their source squares, linked dates, and connectors appear only in normal Chronologue. See [Time references](Time-References) for YAML examples, timeline marks, and Timetable child rows.

## Undated scenes

Dated scenes establish chronological anchors. Each undated scene stays with the nearest preceding dated **scene in its own book’s narrative order**. When the anchors rearrange chronologically, their undated followers travel with them, preserving narrative order within each group. Subplot rings use the same relationships, even when an anchor belongs to another subplot.

Opening undated scenes stay immediately before their book’s first narrative anchor. A book with no dates keeps narrative order. Books keep their own anchors in Saga scope; a scene never borrows another book’s date.

This is display placement only. The plugin leaves `When` blank and does not assume a shared date or elapsed-time interval. An undated return from a flashback may need an authored date if its provisional placement is misleading. Calendar measurements use actual dates; undated scenes do not gain timestamps from their neighbors.

The red number-square indicator remains for undated `Working` or `Complete` scenes; Todo scenes stay quiet. Hover text explains which dated scene the undated scene follows or precedes, without asking you to copy a neighboring date. Invalid date values remain something to correct.

**Date Scaffold** is optional. Use it to fill in a date for each scene that has none, check the list, and apply it. **Date Audit** lists the scenes whose dates need a look, and works on a book that is only partly dated. A scene with no date is counted, never flagged. See [Date scaffold and Date audit](Commands#date-scaffold).

## Drag a scene to change its date

In the regular Chronologue view, start on any copy of a scene and drop it beside a dated scene on the **outer All Scenes ring**. **Place scene in time** shows the neighboring scenes, available room, suggested dates, and a specific date-and-time option. Review the choice and click **Place** to write the scene’s `When`. At the top seam, choose whether you mean before the opening scene or after the closing scene. Narrative numbering and order stay unchanged.

If undated scenes follow the scene you are moving, the panel names them. Leave **Keep it where it is** / **Keep them where they are** off to let them travel with the moved scene while their `When` fields stay blank. Turn it on to leave them in place: this writes each follower a `When` date at its current displayed time. Review those dates before placing the scene.

The Shift and planetary overlays use clicks to compare scenes. In the regular view, drop any copy on a **subplot ring** to move the scene or add it to that subplot. Review the choice before confirming. See [Move scenes between subplots](How-to#move-scenes-between-subplots).

### Why this matters
Chronologue orders scenes by story time to help you find:
*   Pacing issues (too much/too little story time between events)
*   Flashback positioning opportunities
*   Timeline consistency problems
*   Missing transition scenes

**Mode**: Chronologue (key `3`)
**Sub-modes**: Shift (key `Shift`), Alt (key `Alt`)
**Settings**: Discontinuity gap threshold

Runtime lives in [Narrative Mode](Narrative-Mode#runtime-view), where it follows the order the book presents its scenes.

<p align="center"><img src="images/feature-discontinuity.png" alt="Discontinuity infinity symbols in Chronologue Mode" width="380"></p>
<p align="center"><sub>Discontinuity infinity symbols in Chronologue mode</sub></p>

<p align="center"><img src="images/feature-duration.png" alt="Duration Marks in Chronologue Mode (red, orange and normal)" width="380"></p>
<p align="center"><sub>Duration marks in Chronologue mode (red, orange, and normal)</sub></p>

---

## Subplot Alignment

The **alignment chip** at the left of the mode row switches subplot rings between **Fill** (scenes spread evenly across each act) and **Sequence** (every scene sits at its true position in the full manuscript, with empty cells where a thread is dormant). See [Subplot Alignment in Narrative Mode](Narrative-Mode#subplot-alignment-fill-vs-sequence) — the same control applies here.

---

## Subplot colors

To restore a scene’s original subplot color, right-click it and choose **Restore default subplot color**. This works even when every Main Plot scene has another color. See [Dominant Subplots](Narrative-Mode#dominant-subplots) for how to restore the other shared scenes.

---

## Time scale

Select **Time scale** beside **Fill** to size the outer All Scenes ring by story time. A scene that covers a long stretch of story time takes more of the ring, and a brief one takes less. Scenes at the same moment stay separate. Undated scenes stay in sequence. Each gets a small, equal space that represents no elapsed time. Subplot rings keep their usual layout. Time scale needs at least two different dates, or a date range.

---

## Sub-modes

Chronologue mode includes two sub-modes, each rendering a distinct wireframe overlay.

<a name="shift-sub-mode"></a>
### Shift sub-mode (x-ray view)
- Toggle with `Shift` (or `Caps Lock`) to strip the overlays and see the raw chronological scaffold.
- Gray wireframe. Click any two scenes to measure elapsed story time; keep clicking to update the arc.
- Discontinuities (infinity symbols) help you spot opportunities for bridge scenes.

<p align="center"><img src="images/mode-chronologue-shift.png" alt="Shift sub-mode wireframe in Chronologue" width="420"></p>
<p align="center"><sub>Shift sub-mode — gray wireframe view</sub></p>

<a name="alt-sub-mode"></a>
<a name="planetary-time"></a>
### Alt sub-mode: Planetary Time

For sci-fi and fantasy authors, Chronologue mode includes a **Planetary Time** system. Give a world its own calendar and write each scene’s `When` on Earth’s calendar or the world’s. Chronologue places every scene at its real moment. See [Link a world](#scenes-on-other-worlds), above.

**Features:**
*   **Settings**: Define custom planetary profiles with specific astronomical facts:
    *   **Hours per day** (e.g., 26 hours on Bajor)
    *   **Days per week** (e.g., 5-day week)
    *   **Days per year** (e.g., 400 days)
    *   **Epoch offset (Earth days)** holds the world’s link to Earth as a number. Link the world through two scenes and Radial Timeline fills it in.
    *   **Custom Labels**: Define custom names for months and days of the week.
*   **Synopsis Hover**: With the Alt overlay off, hover over a scene: its synopsis shows the date converted to your active planetary profile, with the month named in full.
*   **Planet time**: Use the command palette (`Cmd + P` on Mac, `Ctrl + P` on Windows/Linux) and search for **"Radial Timeline: Planetary time calculator"**. It shows the book's scenes on Earth's bar and the world's bar, and one day at a cursor you drag, with every time zone the book uses. Its converter turns an Earth date into the world's date, or back. See [Planetary time calculator](Commands#planetary-time-calculator).
*   **Alt overlay**: Press `Alt` to enter the planetary wireframe for your active local time profile. The rim reads in planetary dates; hovering a scene lights it without a synopsis, and clicking two scenes measures the time between them in local units.
*   **Alt + Shift**: This mirrors the standard Shift sub-mode in red, so you can compare elapsed time and discontinuities in local planetary time.
*   **Active profile**: The selected profile in Settings controls which calendar is used for hover and conversion outputs.
*   **Sticky Planet Calendar**: Settings -> Core -> Chronologue can make Planet Calendar the default Chronologue display when planetary time is enabled and a valid profile is active.
*   Write `When` on either calendar: `2045-05-20 16:00` on Earth, or a date on the world’s own calendar. Scene time writes either form for you.

<p align="center"><img src="images/mode-chronologue-planet.jpg" alt="Planetary Time overlay in Chronologue" width="420"></p>
<p align="center"><sub>Planetary Time — red planetary overlay for the active local time profile</sub></p>

<p align="center"><img src="images/mode-chronologue-planet-elapsed.png" alt="Planetary Time elapsed-time comparison in Chronologue" width="420"></p>
<p align="center"><sub>Planetary Time — click two scenes to compare elapsed time in local planetary time</sub></p>

---

<a name="backdrop-notes-and-micro-backdrop-rings"></a>
## Backdrop Notes & Micro-backdrop Rings

Chronologue mode offers two ways to layer contextual information behind your scenes.

### Backdrop Notes
Backdrop notes visualize major contextual events — historical wars, planetary alignments, or seasonal changes — that drive your plot but aren't specific scenes.

*   **Create**: Use **Radial Timeline: Note create** and choose **Story world** → **Backdrop** to generate a file with start/end times.
*   **Visualize**: These appear as a dedicated ring in Chronologue mode, grounding your scenes in their temporal context.
*   **Overlaps**: Two backdrops may overlap partially, shown with a visual plaid pattern.

### Micro-backdrop Rings
Configure **micro-backdrop rings** directly in Settings for brief context markers. Each micro-backdrop is a thin colored ring segment with a title and date range.

*   **Use cases**: Eras, seasons, political regimes, historical milestones, or any contextual time span you want visible at a glance.
*   **Configure**: Settings → Core → Backdrop → **Micro backdrops**. Add a title, select a color, and set start/end dates.
*   **Appearance**: Micro-backdrops render as compact rings below the backdrop ring, keeping the timeline clean while still providing temporal context.

> [!NOTE]
> The backdrop ring can be hidden in Settings → Core → Backdrop → **Show backdrop ring**. When disabled, the ring space is reclaimed for subplot rings. Micro-backdrop rings follow the same visibility toggle.
