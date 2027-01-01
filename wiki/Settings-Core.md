<p align="center"><img src="images/settings-core.png" alt="Settings → Core tab" width="600"></p>
<p align="center"><sub>Settings → Core</sub></p>

Configure book profiles, progress tracking, runtime estimation, story beats, scene properties, chronology, narration, planetary time, and ring colors.

The **Core** title bar names the active book and changes when you switch books.

## Books

Use **Add an existing book or manuscript** for writing you already have. **Import a manuscript** brings in a draft and makes a new book: see [Import a manuscript](Onboard-Existing-Manuscript). **Scan vault** lists what is already in your vault. Click **Add book** beside a folder of scene notes, or **Import** beside a Scrivener or Word export. The scan runs by itself while no book has a folder.

*   **Book profile manager**: Create one profile per book, set the title, and link each profile to its manuscript folder.
*   **Active book**: The active book drives the timeline view, central title, and exports. Its card shows a check mark. A card whose folder is missing shows a crossed circle instead.
*   **Linked folder**: Each book profile stores its own folder path. That is where Radial Timeline looks for that book's notes.
*   **Book setup**: Set how the book is narrated (see [Narration](#narration)) and its **Setting time zone**: where the book mostly takes place. Scene times are read on this clock. The book's public name and its Description are in **Settings → Publish → Book details** (see [Your book's public name](Publishing#your-books-public-name)).
*   **Scene count**: Each book card shows how many `Class: Scene` notes are currently found in that folder.
*   **Reorder books**: Drag books to control saga order.
*   **Create draft**: Make a sibling draft copy of a book folder and add it as a new book profile.
*   **Remove profile**: Removes the book profile and preserves its files.

## Progress And Status

Choose **Progress** in Quick links to see how many scenes have cleared the active stage. Below the count are your weekly pace and a monthly projection, one bar per month until the stage is done. When the pace is going stale, the projected months turn amber, then red. This month takes the pace colour too, because its number is a projection. Hover this month's number to see how many scenes you have already completed at this stage this month. When the pace is too old or too thin for a finish date, the pace line ends with **last known pace**. With no completions in the last 30 days, the bars use your pace in the 30 days before your last completion, in dark red with a question mark. The pace line then names that date: *0.5 per week in the 30 days before Sep 11*. With fewer than two dated completions, the row shows only the latest completion or a short setup hint. Completing a stage or finishing the book unlocks a short message in the same row.

**Stage target dates:**

*   **Zero target date**: Target completion date for the Zero Draft stage (`YYYY-MM-DD`).
*   **Author target date**: Target completion date for the Author's Draft stage. Must be after the Zero target date.
*   **House target date**: Target completion date for the House Edit stage. Must be after the Author target date.
*   **Press target date**: Target completion date for the Press Ready stage. Must be after the House target date.

Target dates are validated to ensure proper stage ordering. Overdue dates are highlighted in red. Each stage has its own color-coded marker on the timeline.

<p align="center"><img src="images/progress-target-ticks.png" alt="Stage target markers on the year ring at the centre of the timeline, with the Author target tooltip" width="400"></p>
<p align="center"><sub>Stage target markers on the centre year ring — hover one to see its date</sub></p>

*   **Show estimated completion date**: Toggles the predicted completion tick mark on the timeline.
*   **Zero draft mode**: A focused mode for first-draft writing. Intercepts clicks on scenes with `Publish Stage = Zero` and `Status = Complete` to open a `Pending Edits` panel instead of the full note.

**How the completion estimate works**

*   The active stage is the one with the most dated completions in the past 30 days. Ties favor the later stage. Without recent completions, the highest stage with unfinished work takes priority.
*   The count uses unique scene paths in the active book. A scene clears this stage when it is complete here or has advanced to a later stage.
*   Pace uses dated completions across stages. Use the timeline’s **Complete** action to set the status and completion date together.
*   A finish date needs two or more completions in the 30-day window and at least one in the last 20 days. When the pace is too old or too thin for a finish date, the timeline's estimated completion tick sits on the same date as the bars, and its tooltip ends with **last known pace**. The tooltip says **insufficient data** only when there is no pace at all.
*   The projection bars keep the colors of the pace: normal up to 7 days after your last completion, amber from 8 to 10 days, red from 11 to 20 days, and dark red with a question mark after 20 days.

> [!NOTE]
> Learn more in [Workflow Overview](Getting-Started#daily-workflow) and [Progress Mode](Progress-Mode).

<a name="sessions"></a>
<a name="goals--sessions"></a>
## Sessions

Sessions is a Core workflow for writing accountability and basic planning.

*   **Average drafting pace**: Optional words-per-minute estimate for new drafting. Used for writing-time estimates and completion planning.
*   **Daily time target**: Optional minutes you realistically want to write each day. Used to estimate session counts and calendar time.
*   **Daily word target**: Optional typed-word target for writing sessions.
*   **Daily target type**: Choose whether the session control and writing stats track time, typed words, or both.
*   **Weekly writing goal**: How many days per week you want to meet the daily session target.
*   **Writing stats**: Expand this panel to review today, the last 7 days, the last 30 days and the year to date. Periods without recorded activity share a short summary.
*   **Timeline count/session button**: The compact title-bar button opens the writing-session popover. Start an open-ended session or a countdown sprint, then pause, resume, stop, or discard it there.
*   **Session ring**: While a session is active, a thin timer ring appears just outside the rainbow progress ring. It fills toward the active time or word target.
*   **Save session details**: Saving a timer session opens a confirmation panel for minutes, words added, scenes completed, pages edited, and an optional note. Tick **Allocate this session to scenes** to give each scene its minutes and words, and **Update scene Total Time with this session** to add those minutes to each scene's hours.

Runtime and export tools may read these values, but Sessions owns the writing/session estimate settings.

Scene completion stats use scenes with `Status = Complete` and a `Due` date. `Publish Stage = Zero` counts as fresh scene completion; `Author`, `House`, and `Press` count as revision rounds.

<a name="runtime-estimation"></a>
## Runtime Estimation

Runtime estimation is configured from the Core tab.

*   **Enable runtime estimation**: Activates runtime calculations for scenes and the Narrative Runtime view.
*   **Default runtime profile**: The profile used when no per-scene override is set.
*   **Edit profile**: Manage multiple profiles with different settings for various project types.
*   **Profile label**: Display name shown in selectors and the runtime panel.
*   **Content type**: Choose between Novel/Audiobook (unified narration pace) or Screenplay (separate dialogue/action pacing).

**Screenplay mode settings:**

*   **Dialogue words per minute**: Reading speed for quoted dialogue (default 160).
*   **Action words per minute**: Reading speed for scene descriptions (default 100).
*   **Parenthetical timings**: Seconds added for screenplay directives such as `(beat)`, `(pause)`, `(long pause)`, `(a moment)`, `(silence)`.

**Novel/Audiobook mode settings:**

*   **Narration words per minute**: Reading pace for all content (default 150).

> [!NOTE]
> See [Runtime estimator](Commands#runtime-estimator) for the estimate and [Runtime view](Narrative-Mode#runtime-view) for the visualization.

<a name="story-beats-system"></a>
## Story Beats System

[![Watch: Put your story's beats on your timeline (1:42)](https://i.ytimg.com/vi/h9rJSU7p6aA/maxresdefault.jpg)](https://radialtimeline.com/go/wiki-beat-manager-section)

Configure the structural pacing guide for your story. [Gossamer Mode](Gossamer-Mode) scores the beats you set up here.

*   **Story beats system**: Each beat system you've loaded has its own tab; click a tab to show that system's settings below it, or **Add system** to open the library. Choose a built-in structure (**Save the Cat**, **Hero's Journey**, **Classic Dramatic Structure**, **Podcast Narrative Arc**, **YouTube Explainer Arc**, **Documentary Narrative Arc**, **Romance Tropes Ladder**, **Thriller Escalation Ladder**) or a custom system.
*   **Custom story beat system editor**: Name your system (the name is written to each beat note's `Beat Model` field), add beats with **+**, assign each beat to an act, and drag to reorder within or across acts. Edit names inline; after renaming or reordering, use **Repair beat notes** to update existing files. **Create blank system** starts a new one: give it a **System name** before you save it, and **Save changes** adds it to your library under that name, so its beat notes carry it too.
*   **Create beat notes**: Generates one beat note per beat in the active book folder, with `Class: Beat`, `Purpose`, `Beat Model`, `Range` and the other beat properties filled in, so Gossamer recognizes them at once. The button is disabled when every beat already has a note, and shows how many notes it will create.
*   **Beat filename numbering**: Generated beat notes use decimal minor prefixes (for example, `7.01 Midpoint.md`) so scene integer slots remain canonical.
*   **Repair beat notes**: Updates `Act`, `Beat Model`, and `Class` on existing beat notes, preserving filenames. It works for library systems such as Hero's Journey as well as your custom ones.
*   **Beat properties editor**: Customize additional beat properties and choose which fields appear in beat hover metadata. Stored per beat system.
*   **Saved sets**: Save and switch between multiple custom beat systems. Each set stores its beats, beat properties, and hover fields.

Row colors in the editor show how your beat list matches the beat notes:

*   **Green**: the beat note exists and is aligned.
*   **Orange**: the beat note exists but sits in the wrong act. **Repair beat notes** fixes it.
*   **Red**: a duplicate title, or more than one file matches. Resolve it by hand.
*   **No highlight**: a new beat with no note yet.

<a name="beat-audit-and-repair"></a>
### Beat Audit and Repair

The beat audit checks your beat notes against the active beat system. **Repair beat notes** brings existing notes into line with the beat list. It changes frontmatter only and never renames files.

| Check | Description |
|-------|-------------|
| **Beat identity** | Matching is by **canonical beat name** (normalized title; prefix numbers are stripped for matching). |
| **Act placement** | The audit compares each note's `Act` with the beat's act in the system. A mismatch is **misaligned**. |
| **Manuscript sequence** | Beats are ranked by filename prefix and compared with the system's beat order. A beat whose position diverges is flagged **out of manuscript sequence**. |
| **Duplicates** | Several beat notes normalize to the same canonical name. Flagged as **duplicate**; resolve by hand (delete or rename one). |
| **Missing** | Expected beats with no matching note. Flagged as **new**. |
| **Missing Beat Model** | Notes that match a beat but lack `Beat Model`, or carry a different one. Repair fixes these. |

A beat is **synced** when exactly one note matches it, its `Act` matches, and it sits in the system's order within the manuscript.

**Repair beat notes** sets `Act` to the beat's act, `Beat Model` to the active system name, and `Class` to `Beat` when missing. It never touches `Purpose`, custom fields, or the note body, and it skips duplicates, path conflicts, and beats with no note.

Prefix numbers matter for **relative order**, not their exact value: `5.01 Midpoint` is fine as long as it sorts into the right place among the other beats. To fix a beat flagged out of sequence, rename its file yourself; repair doesn't rename files.

### Beat Notes by Hand

You can also create beat notes yourself. Give each one this frontmatter, with your system's name as the `Beat Model`:

```yaml
Class: Beat
Purpose: Why this beat exists in the structure.
Beat Model: Your System Name
```

The `Beat Model` value must match the system name in settings for the note to be recognized. Custom beat notes use the same properties as the built-in systems, so the beat properties editor can extend them with your own fields.

<a name="acts"></a>
## Acts

Set how many acts each book has and what they are called. Each book keeps its own.

*   **For (your book)**: Names the book these settings change, the one open on the timeline. To change another book, switch to it in the timeline's title bar.
*   **Use in all books**: Gives every book this book's act count and act labels. If a book has scenes in a later act, they show in its last act. The button shows when your books differ.
*   **Act count**: Sets the number of acts, from 3 to 200. This divides the Progress, Narrative, and Gossamer rings. Before you change a book's acts, update Radial Timeline on every device you write on.
*   **Act labels**: Optional custom names for your acts.
*   **Show act labels**: Toggle to hide labels and show only act numbers.

> [!NOTE]
> See [Narrative Mode](Narrative-Mode) for how acts render in the timeline.

<a name="scene-properties"></a>
## Scene Properties

Manage the scene note properties that Radial Timeline maintains and shows in hover metadata.

*   **Core properties**: Always included in scene notes and maintained automatically.
*   **Advanced properties**: Optional scene note properties you can enable, edit, and reveal in hover. Each is one row with its icon, name, default value and **Hover** checkbox. See [Advanced properties editor](YAML-Frontmatter#advanced-yaml-editor).
*   **Scene hover preview**: Preview how enabled scene note properties appear in hover metadata.
*   **Scene note maintenance**: Check notes, add missing properties, add missing IDs, reorder maintained properties, and clean up duplicate IDs. The check also lists each scene whose `Narration` holds something other than a narration, such as a character's name, with its value, for you to review.

Important behavior:

*   Radial Timeline-maintained scene normalization only manages the **core** and current **advanced** scene-property fields.
*   Scene-property maintenance preserves your custom fields and fields from other plugins.
*   Reordering keeps custom fields beside the managed property directly above them.
*   **Remap frontmatter field keys** lives in [Settings → Advanced → Schema & manuscript](Settings-Advanced#schema--manuscript).

> [!NOTE]
> Use [Scene Properties (Core + Advanced)](YAML-Frontmatter) for the full schema and examples.

## Chronologue Mode Settings

Configure the time-based visualization of your story.

*   **Chronologue duration arc cap**: Determines the maximum duration used for scaling the duration arcs. Can be `Auto` or a specific timeframe.
*   **Discontinuity gap threshold**: Controls the sensitivity of the Shift sub-mode. When the gap between scenes exceeds this threshold, an infinity symbol appears.
*   **Default calendar view**: Choose whether Chronologue opens in the standard Earth timeline or jumps straight to the Planet Calendar view when planetary time is enabled and a valid profile is active.

> [!NOTE]
> Read more in [Chronologue Mode](Chronologue-Mode).

<a name="narration"></a>
<a name="point-of-view"></a>
## Narration

Show how each book is narrated, and mark each scene's POV character in the synopsis and the character lanes. The POV character is always the first name in a scene's `Character` list.

*   **Book narration**: Each book sets its own narration in its book setup, the sliders button on its card under **Books**: first person, second person, third person, omniscient, or objective. **Open book setup** opens the active book's. A saga marks every scene by its own book's narration. A book with no narration set marks its first listed character with `¹`.
*   **Scene overrides**: A scene narrated differently from its book carries a `Narration` property, such as `Narration: first` for a letter inside a third-person novel, or `Narration: two` for a scene two characters carry. New scenes get an empty `Narration` property; leave it empty and the scene follows its book.
*   **Character lanes**: In Narrative mode, shows a lane under the outer ring for each of the four characters who are POV in the most scenes. See [Character Lanes](Narrative-Mode#character-lanes).
*   **Narration examples**: A preview of how each override marks the cast.

Scenes from before Radial Timeline 8 may carry this property under its earlier name, `POV`. Radial Timeline reads it the same way until you apply **Scene field POV is now Narration** at the top of Core settings. The update renames `POV` to `Narration` in every scene and keeps its value exactly as you wrote it. A value that is not a narration, such as a character's name, stays too, and the scene then follows its book's narration. Where a scene already has a `Narration` value, an empty `POV`, or one that says the same thing, is dropped, and a `POV` that says something else stays beside it, listed for you to review. New scenes get an empty `Narration` property where they had `POV`.

> [!NOTE]
> See [Narration Keywords](YAML-Frontmatter#narration-keywords).

<a name="planetary-time"></a>
## Planetary calendar system

Configure custom calendars for sci-fi and fantasy worlds. Its quick link in Settings → Core reads **Planet**.

*   **Enable planetary conversions**: Activates planetary time conversion features.
*   **Active profile**: Selects which custom calendar profile is currently active.
*   **Profiles**: Create and edit profiles with day length, year length, time zones, and custom month/day names.
*   **Looks like**: How the world is drawn on its map in Scene time and beside its clocks in Planet time: Earth-like, Desert, Airless moon, Lava, Water world, Ice or Gas giant. A new Mars starts as Desert. **Plain (none chosen)** draws it grey.
*   **Linked to Earth**: On, the world's scenes are placed among Earth scenes. **The link** shows how the world is tied to Earth, as a sentence: *18 Landing at Jezero happens 30 Earth days after 4 Launch.* To make it, right-click a scene on that world in the timeline and choose **Link Mars through this scene…**. **Change in Planet time** opens the same panel. **Remove link** keeps the world where it is, as a number. See [Scenes on other worlds](Chronologue-Mode#scenes-on-other-worlds).
*   **Epoch offset (Earth days)**: The same tie as a number of days from 1970. Click **Set by number** to show it, for a world with no scenes yet. A world not linked to Earth shows it in the list: its **Alt** view still reads Earth dates on its calendar through it.

> [!NOTE]
> See [Planetary Calendar](Chronologue-Mode#alt-sub-mode).

## Backdrop And Micro-backdrops

Configure the Chronologue backdrop ring and micro-backdrop rings.

*   **Show backdrop ring**: Display the backdrop ring in Chronologue mode.
*   **Micro backdrops**: Create thin ring segments with a title, color, and date range for eras, seasons, or milestones without creating full backdrop note files. You can [type a color name or hex code](#color-names-and-hex-codes) beside the swatch.

> [!NOTE]
> See [Backdrop](Chronologue-Mode#backdrop-notes-and-micro-backdrop-rings).

<a name="working-patterns"></a>
## Status Patterns And Colors

In **Settings → Core → Status patterns and colors**, **Todo**, **Working**, **Complete** and **Overdue** each have a row. Your choices show in Progress mode, on Timetable numbers and in progress report pictures.

*   **Pattern**: Pick a pattern from the menu, or **None** for a plain color. Working starts with **Wiggle**. The other three start with **None**. A pattern is a darker shade of the color under it, or a lighter one on a dark color. It looks the same in every stage.
*   **Color**: Click the swatch to pick a color. **Complete** wears the color of each scene's stage until you pick one here.
*   **Reset**: The arrow at the end of a row brings back its first pattern and color.
*   **Custom patterns**: Pick **Custom…** in any of the menus, then paste a pattern from [Hero Patterns](https://heropatterns.com). It joins all four menus with a ★ beside its name.

## Color Names And Hex Codes

Click a swatch to open the color picker, or type a color name or hex code in the field beside it.

In **Settings → Core → Publishing stage colors**, type `Forest Green` in the **Zero** field. The swatch turns green as you type. Press **Enter** or click outside the field to save the color. The field now shows `#228B22`.

<p align="center"><img src="images/settings-color-name.webp" alt="Zero stage with Forest Green in the text field and a green preview swatch" width="272"> <img src="images/settings-color-hex.webp" alt="Zero stage after pressing Enter, with #228B22 beside the same green swatch" width="272"></p>

Radial Timeline recognizes all 148 standard CSS color names in English. Spaces and capitalization are optional, so `Forest Green` and `forestgreen` give you the same color.

| Color name | Saved hex code |
| --- | --- |
| `Blue` | `#0000FF` |
| `cyan` | `#00FFFF` |
| `Coral` | `#FF7F50` |
| `MidnightBlue` | `#191970` |
| `Forest Green` | `#228B22` |

You can also type a hex code with or without the `#`. Six digits save immediately. A three-digit code such as `#f0c` expands to `#ff00cc` when you press **Enter** or leave the field.

If you enter an unrecognized name or an incomplete code, the field briefly shows a red outline. Your previous color stays in place and you can correct the text.

## Color Themes

**Publishing stage colors** and **Subplot ring colors** each start with a **Theme** menu. Pick a theme and all the colors below it change at once.

| Theme | Looks like |
| --- | --- |
| **Standard** | The colors Radial Timeline starts with |
| **Illuminated** | A medieval manuscript: lapis, gold, mulberry and verdigris |
| **Jazz Age** | Claret, champagne, peacock and copper |
| **Print Shop** | Bright inks: hot pink, yellow, blue and orange |
| **Wildflower** | Lavender, fern, blush and cornflower |

A theme picked under **Publishing stage colors** applies to all your books. One picked under **Subplot ring colors** applies to the book it names. You can also pick ring colors for a new book while you [import it](Onboard-Existing-Manuscript#drop-your-book-in).

**Your own themes.** Change any color and the menu says **Custom**. Click the save button beside the menu and give your colors a name. They join the menu with a star, in every book. Choose a theme of yours to rename or remove it with the buttons beside the menu.

If you pick another theme while the menu says **Custom**, your colors stay in the menu as **My colors**.

<a name="progress-stage-colors"></a>
## Progress Stage Colors

Under **Publishing stage colors**, pick a [theme](#color-themes), or choose a color for **Zero**, **Author**, **House**, and **Press**. Click a swatch or [type a color](#color-names-and-hex-codes). Use the reset arrow beside a stage to restore its default color.

The stage and subplot palettes keep each swatch, field, and reset arrow together. They show two columns in the default Settings window, one in a narrow window and four when there’s room.

## Subplot Ring Colors

Pick a [theme](#color-themes) to change all 16 rings. To change one ring, find its subplot name or ring number and [type a color name or hex code](#color-names-and-hex-codes) beside the swatch. Each book keeps its own 16 ring colors.

*   **For (your book)**: Names the book these colors belong to, the one open on the timeline.
*   **Use in all books**: Gives every book this book's ring colors. The button shows when your books differ.
*   **Subplot ring colors**: Customize the 16-color palette used for subplot rings. Each swatch is named for the subplot that wears it now. Rings take palette colors in ring order, outermost first, and Main Plot always wears the first. A palette color that another subplot wears as its own color goes to no other ring, so no two subplots share a color while the palette has colors left.
*   **Subplots with their own color**: A subplot created from a Canvas card color keeps that color wherever Radial Timeline shows it: the timeline rings, the subplot key, the Timetable, Panels, Outline and Canvas cards. It takes no palette color, so the next ring takes the one it would have worn. These subplots are listed under the palette for the active book. Change a color there, or reset it to return that subplot to its ring’s palette color. To rename a subplot and keep its color, use the [Subplot manager](Commands#manage-subplots): its color and the Canvas cards given it follow the new name. A name changed by hand in your scenes’ properties is a new subplot to Radial Timeline, which takes a palette color; the old name’s color stays listed here, holding nothing, until you reset it. The color is saved with the book in Radial Timeline’s settings, never in your scenes’ properties. See [Bring ideas from Canvas](Timetable#bring-ideas-from-canvas).
