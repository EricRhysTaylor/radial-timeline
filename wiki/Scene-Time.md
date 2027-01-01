Scene Time helps you check how much story time passes inside a scene. It reads the time phrases in your prose, such as "three hours later" or "a quarter past five", and marks each one beside its paragraph. You decide which ones count. The running total appears in the note's title bar, next to the scene's `When` and `Duration`.

Scene Time is optional. The time phrases never change your prose or your scene properties. To set a scene's date, time and place, see [Edit scene time](#edit-scene-time).

<p align="center"><img src="images/scene-time-strip.png" alt="The scene 1.6 The Night Ferry in editing view. The title bar shows a small day dial, 5:00 PM Fri, a meter that is green then yellow-striped and almost full, 11:00 PM, about 5h 30m of 6 hours, 1 cue. Beside the seven paragraphs, the time notation bar shows 5:15p and +45m in green, 9a and −2d struck out in grey, [6:30p] in blue, +5m in green, +3h in purple and 10:30p in green, each with the story clock to its right" width="720"></p>
<p align="center"><sub>The title bar adds up the scene's time. The time notation bar beside the prose shows what each paragraph does to the story clock.</sub></p>

## The title bar

Every Scene note shows a short time summary in its title bar. In the picture above it reads, from left to right:

*   **The dial**: a 24-hour clock with noon at the top. The mark on the ring is the part of the day the scene covers, from its `When` to the end of its `Duration`. The lighter half of the ring is 6 a.m. to 6 p.m.
*   **5:00 PM Fri**: the start time and day of the week, from the scene's `When`.
*   **The meter**: its full length is the scene's `Duration`. Green is the time you have confirmed. Yellow stripes are the time in phrases you have not confirmed yet.
*   **11:00 PM**: when the `Duration` ends. If it ends on another day, the date follows in brackets.
*   **~5h 30m of 6 hours**: the story time the scene's time phrases add up to, then the `Duration` as you wrote it.
*   **1 cue**: time phrases you have not reviewed yet.

A `~` marks a figure that still rests on phrases you have not confirmed. A clock time counts once you confirm it.

The summary ends with a mark when there is something to tell you:

*   **A green check**: every phrase is confirmed or excluded, and the total is within a tenth of the `Duration`.
*   **A yellow warning triangle**: phrases you have not confirmed would run past the scene's `Duration`. The stripes run off the end of the meter, and the figure adds where the story clock would stand, such as `~16y of 75 minutes → ~Apr 1 2101`.
*   **A red warning triangle**: the confirmed time runs past the scene's `Duration`, or an **Elapsed since start** entry would move the clock backward. The figure turns red.

A scene with no `Duration` has no meter. Its summary uses words, such as `Elapsed ~15h 25m · Written to ~Sun 3a · 8 cues`. **Written to** is where the story clock stands at the last paragraph. A scene whose `When` has a date and no time has no dial.

In a narrow pane the summary keeps the dial, the start time, a shorter meter, the total and the mark. In a very narrow one it keeps the dial, the total and the mark. Hold the pointer over the summary to read all of it in words.

Click the summary to open the **Scene time** window.

## The time notation bar

The time notation bar runs beside your prose in editing view, Reading view and Writing Studio. Each paragraph with a time phrase gets a mark with two sides:

*   **Left**: the time the prose names, such as `+45m` for "forty-five minutes later" or `5:15p` for "a quarter past five".
*   **Right**: the story clock after that paragraph, such as `6p`.

The scene's start day sits above the first clock. The end time and day sit below the last paragraph.

The colour of a mark tells you where the phrase stands:

*   **Purple** (your Obsidian accent colour): a time phrase Radial Timeline found.
*   **Green**: a time phrase you confirmed.
*   **Blue, in brackets**: a time you entered yourself for a paragraph with no time phrase, such as `[20m]`.
*   **Orange `?`**: a vague phrase ("a few minutes") that needs an amount from you.
*   **Orange time**: a clock time Radial Timeline read, such as `10:30p` for "half past ten". See [Clock times](#clock-times).
*   **Gray, struck through**: a phrase you excluded.
*   **Red**: an **Elapsed since start** entry that would move the clock backward.

Two marks start with a sign of their own:

*   `−2d`: a phrase that looks back in time ("two days earlier"). The right side shows the day it points to, in italics. It never adds time.
*   `=10h`: the time since the scene began ("ten hours had passed since she left the quay").

A paragraph with no time phrase has a short gray mark, and the clock carried down from the paragraph above.

Written-out numbers are read in full. "Thirty-one days" counts as 31 days, and "forty-five minutes" as 45 minutes.

<a name="clock-times"></a>
## Clock times

Radial Timeline reads a time of day in your prose and moves the scene's clock to it. It reads times written in numbers, such as "3 am", and times written in words:

*   "At a quarter past six Ada woke" sets the clock to 6:15.
*   "It was twenty to seven" sets it to 6:40.
*   "At half past seven the ferry left" sets it to 7:30.

The mark beside the paragraph shows the time it read, such as `6:15a`.

<p align="center"><img src="images/release-8-10-clock-times.webp" alt="A scene in reading view with its time notation bar: a quarter past six reads 6:15a, twenty to seven 6:40a, the line of dialogue holds at 6:40a, half past seven 7:30a, the odds line is not read, nine reads 9a and eight reads 8p" width="720"></p>
<p align="center"><sub>Clock times written in words, with the time each one sets beside its paragraph</sub></p>

*   **Morning or evening**: when the prose doesn't say, the clock takes the next time that hour comes round. After 7:30 in the morning, "at nine" reads 9 a.m. After noon, "by eight" reads 8 p.m.
*   **Dialogue**: a time someone says leaves the clock where it was. "'Meet me at twenty past nine,' she said" gets a gray mark. If that time does arrive in the scene, click the gray mark and confirm it.
*   **Odds and scores**: "Ten to one he's lying", "the odds were ten to one" and "they won by five to four" are not read as times.

To check a clock time, click its mark. **Clock reads** shows the time Radial Timeline read. If it's wrong, type the right one, such as `6:15pm`. Then click **Confirm**, and the mark turns green.

## Checking a time phrase

Click a mark. A small box opens beside it with the phrase and what Radial Timeline read.

<p align="center"><img src="images/scene-time-popover.png" alt="The box that opens from the orange question mark beside the paragraph A few minutes passed. It shows the phrase A few minutes, the words Uncertain cue, Advance by with 5 minutes typed in, the buttons Confirm and Exclude, and the link Review all 8 phrases" width="720"></p>
<p align="center"><sub>Click a mark to say what its phrase means. Here "a few minutes" gets an amount.</sub></p>

First choose what the phrase means:

*   **Advance by**: the story moves forward by this much. Give a vague phrase an amount, such as `5 minutes` for "a few minutes".
*   **Elapsed since start**: this much time has passed since the scene began. It sets the running total instead of adding to it.
*   **Clock reads**: the story clock shows this time of day, such as `6:15pm`. Radial Timeline picks it for a [clock time](#clock-times).

Then click a button:

*   **Confirm**: the mark turns green, and its time counts in the title bar.
*   **Exclude**: the phrase does not move the story forward, and its mark turns gray. Use this for dialogue, plans, memories, or events happening elsewhere.

To change your mind, click the mark again. **Clear confirmation** returns a confirmed phrase to unreviewed. **Restore cue** brings back an excluded one.

## The Scene time window

The **Scene time** window lists every time phrase in the scene. To open it, click the summary in the title bar. Or click **Review all 8 phrases** at the bottom of the box. The number is how many entries the window lists.

<p align="center"><img src="images/scene-time-window.png" alt="The Scene time window for 1.6 The Night Ferry. The top reads 1h 20m confirmed, about 4h 20m with every phrase counted, beside the button Confirm all (1). Under it, Duration 6h, 4h 40m not quantified by confirmed cues. Then the phrases a quarter past five and Forty-five minutes later, both confirmed, and at nine" width="600"></p>
<p align="center"><sub>The Scene time window: each time phrase, what it adds, and the story clock after it</sub></p>

The top of the window shows how much time is confirmed, and the total with every phrase counted. If the scene has a `Duration`, the next line shows how much of it no confirmed phrase accounts for.

Each phrase has the same choices as the box beside a mark. **Show paragraph** shows the prose the phrase sits in. Under a confirmed phrase, **Clock after confirmed contributions** shows the story clock at that point.

A time someone says, such as "Meet me at nine", is listed here too. It gets its own mark on the time notation bar once you confirm or exclude it.

**Confirm all (1)** confirms every phrase with a clear amount, such as "three hours later", in one step. The number is how many phrases it will confirm. Vague phrases, clock times, and backward references stay as they are until you review each one.

Not every stretch of prose needs a time phrase. Time that no phrase accounts for is not necessarily missing.

## Timing a paragraph without a time phrase

Some action takes time even when the prose never says so, like a long climb or a night of travel. To give it a time:

1.  Click the gray mark beside the paragraph. The **Assign scene time** window opens.
2.  Under **Time here**, choose **Time passes** and enter how long the action takes, such as `10 hours`. Or choose **Clock reads** and enter a time of day, such as `3pm`.
3.  Click **Assign time**.

A blue mark in brackets, such as `[10h]` or `[3p]`, appears beside the paragraph, and the time counts in the title bar. To change it, click the blue mark, type a new time and click **Save**. **Remove assignment** takes it away.

You can also select a line of prose and run the command **Scene time assignment**.

## Notes in a scene

To keep notes in a scene without counting them as prose, put them between `%%` marks. This is an Obsidian comment. A good place is right below the properties:

```
%%
Mara still has the key from scene 12.
Check the tide table.
%%
```

Radial Timeline leaves comments out of the scene's word count and out of Scene Time. A time phrase in your notes never appears on the time notation bar. Obsidian shows comments while you edit and hides them in Reading view and in Writing Studio.

## Time notation bar settings

Go to **Settings → Advanced → Chapters & scene notes**.

*   **Show time margin notation ticks in scene notes**: turn this off to hide the margin ticks, or pick **Time and clock**, **Time only**, or **Clock only** beside the switch. The title-bar summary stays visible.

See [Advanced settings](Settings-Advanced).

## Edit scene time

The **Scene time** window sets when and where a scene happens. To open it, right-click a scene on the timeline and choose **Edit scene time**. Or click the clock button at the top right of a scene note. In Obsidian 1.16 or newer, you can also click the icon beside **When** in the scene's properties and choose **Edit scene time**. You can also run the **Edit scene time** command, or click **Edit scene time** on a scene in Writing Studio.

*   **Date** and **Time** are the scene's **When**. Type a date like `2025-12-09` and a time like `9:00 PM` or `21:00`. Leave **Time** empty for a scene with only a date.
*   **Where** sets the scene's time zone. Type a city, a Place note or a zone name such as `Europe/Rome`, then pick it from the list. A scene on another world takes a world zone, such as `Mars / Tharsis Gate`. Leave **Where** empty to use the scene's Place note, or the book's **Setting time zone**.
*   The line under **Where** names the zone and its offset on that date, and where it comes from: this scene, its Place note or the book's **Setting time zone**.
*   The map shows the same moment in every place the book uses. Dark is night.

**Save** writes **When** and **Time zone** in the scene's properties.

If you mapped your own **Time zone** property to something else in **Settings → Advanced → Remap frontmatter field keys**, the scene's zone needs another name. Click **Add new mapping** there, type a name such as `Scene zone` under **Your property**, and choose **Time zone** under **Radial Timeline property**. **Save** then writes the zone under that name.

**Time zone** is a scene property. A scene with an empty **Time zone** uses the **Time zone** of the Place note linked in its **Place** property. With neither, it uses the book's **Setting time zone**: where the book mostly takes place. Your computer's time zone is never used. A book with no **Setting time zone** reads each time as written, with no daylight saving. Choose the **Setting time zone** in **Book setup**: Settings → Core → Books, then the button on the book.

**Setting** and **Scene** are the two choices of the **TZ** switch in Chronologue. **Setting** shows every scene's time on the book's **Setting time zone**. **Scene** shows each scene's time on the clock of the place it happens. Chronologue keeps scenes in the order they happen either way. See [Scenes in different time zones](Chronologue-Mode#scenes-in-different-time-zones).

## Changing place within a scene

In **Writing Studio → Time**, choose **Change place** under **Timing**. Pick the paragraph where the new clock starts, choose a city or a linked Place from the suggestions, then choose **Set clock**. You can also type a time zone such as `Europe/London`. The book needs a **Setting time zone** and the scene needs a **When** with a date and time. For now both clocks must be on Earth.

**Now in London** shows the local time at the start of that paragraph. The smaller clock underneath shows the same moment in the book's setting. The switch adds no travel time. Mark the flight itself as elapsed time, then read later clock phrases in London time. A January trip from Minneapolis at 9 pm Tuesday to London at 4 pm Wednesday takes 13 hours. The clocks account for daylight saving and can show different calendar days.

Choose the marker or its pencil under **Timing** to move it, change the city or choose **Remove change**. Only distinct paragraphs with a single match in the rendered scene are offered. If a rewrite breaks the match, use **Reattach** under **Timing**.

You can also open **Settings → Advanced → Chapters & scene notes → Saved place changes** and choose **Review changes**. Missing scenes appear first. Deleting a note keeps its markers in case the note returns through sync or from the trash. Choose **Remove change** and confirm to discard a single marker, even if no scene is open. This leaves the other decisions intact.

Scene Time keeps a copy of the place name, time zone and up to the first 120 characters of the paragraph in `Radial Timeline/Scene Time/decisions.json` in your vault. Keep this file private. The scene note, **When** and **Time zone** stay unchanged. **Older plugin versions cannot read any of the vault's saved Scene Time decisions while it contains place changes.** Before upgrading an existing decisions file, Scene Time keeps the previous version as a backup in the same folder. Remove every place change before downgrading.

## What Scene Time changes

Scene Time affects the time notation bar, the elapsed total in the title bar and the clocks in Writing Studio. It does not change Date Audit, Date Scaffold, or your writing-session timer.

Your decisions are saved per scene in the `Radial Timeline/Scene Time` folder of your vault. Your notes and their properties are never edited. If you rewrite a paragraph, review its time phrase again.

## Languages

Scene Time follows your Obsidian language in Chinese, French, German, Japanese, Korean, Spanish, Thai and Vietnamese, as well as English. Durations are still typed in English, such as `10 hours` or `30 min`.
