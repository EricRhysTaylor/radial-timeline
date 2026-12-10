Scene Time helps you check how much story time passes inside a scene. It reads the time phrases in your prose, such as "three hours later" or "a few minutes", and marks them beside the text. You decide which ones count. The running total appears in the note's title bar, next to the scene's `When` and `Duration`.

Scene Time is optional. It never changes your prose or your scene properties.

<p align="center"><img src="images/scene-time-cue-bar.png" alt="A scene with the time notation bar beside the prose and the scene time summary in the title bar" width="720"></p>
<p align="center"><sub>The title bar shows when the scene starts and how much time is accounted for. The bar beside the prose marks each time phrase.</sub></p>

## The title bar

Every Scene note shows a short time summary in its title bar. For example:

`5:00 PM Sat · 35 hours → 4:00 AM (2085-04-23) · Elapsed 3h 30m · 8 cues`

*   **5:00 PM Sat**: the start time and day of the week, from the scene's `When` date.
*   **35 hours → 4:00 AM (2085-04-23)**: the scene's `Duration`, and when the scene ends.
*   **Elapsed 3h 30m**: the story time you have confirmed so far.
*   **8 cues**: time phrases you have not reviewed yet.

If the confirmed time runs longer than the scene's `Duration`, or an **Elapsed since start** entry would move the clock backward, the summary adds **Review timing**.

Click the summary to open the Scene Time panel.

## The time notation bar

A thin bar runs beside your prose, in both editing and Reading view. Each time phrase gets a colored strip beside its paragraph:

*   **Purple**: a time phrase Radial Timeline found.
*   **Green**: a time phrase you confirmed. Its label shows the time it adds, such as `+30m`.
*   **Blue, in brackets**: time you entered yourself for a paragraph with no time phrase, such as `[10h]`.
*   **Orange with a `?`**: a vague phrase ("a few minutes") that needs your judgment.
*   **Orange with a time**: a clock time Radial Timeline read, such as `6:15a` for "a quarter past six". See [Clock times](#clock-times).
*   **Backward arrow**: a phrase that looks back in time ("two days earlier"). It never adds time.
*   **Gray**: a phrase you excluded.

Hover a strip to see a bracket around the paragraph it belongs to. Click it to review that phrase in the Scene Time panel.

Written-out numbers are read in full. "Thirty-one days" counts as 31 days, and "forty-five minutes" as 45 minutes.

<a name="clock-times"></a>
## Clock times

Radial Timeline reads a time of day in your prose and moves the scene's clock to it. It reads times written in numbers, such as "3 am", and times written in words:

*   "At a quarter past six Ada woke" sets the clock to 6:15.
*   "It was twenty to seven" sets it to 6:40.
*   "At half past seven the ferry left" sets it to 7:30.

The mark beside the paragraph shows the time it read, such as `6:15a`.

<p align="center"><img src="images/release-8-10-clock-times.webp" alt="A scene in reading view with its time strip: a quarter past six reads 6:15a, twenty to seven 6:40a, the line of dialogue holds at 6:40a, half past seven 7:30a, the odds line is not read, nine reads 9a and eight reads 8p" width="720"></p>
<p align="center"><sub>Clock times written in words, with the time each one sets beside its paragraph</sub></p>

*   **Morning or evening**: when the prose doesn't say, the clock takes the next time that hour comes round. After 7:30 in the morning, "at nine" reads 9 a.m. After noon, "by eight" reads 8 p.m.
*   **Dialogue**: a time someone says leaves the clock where it was. "'Meet me at twenty past nine,' she said" gets a gray mark. If that time does arrive in the scene, click the gray mark and confirm it.
*   **Odds and scores**: "Ten to one he's lying", "the odds were ten to one" and "they won by five to four" are not read as times.

To check a clock time, click its mark. **Clock reads** shows the time Radial Timeline read. If it's wrong, type the right one, such as `6:15pm`. Then click **Confirm**, and the mark turns green.

## Checking elapsed time

<p align="center"><img src="images/scene-time-panel.png" alt="The Scene Time panel listing time phrases with their paragraphs and a confirmed contribution" width="600"></p>
<p align="center"><sub>The Scene Time panel: each time phrase with its paragraph, what it adds, and the story clock after it.</sub></p>

The panel lists every time phrase in the scene. For each one, choose what it means and confirm it:

*   **Advance by**: the story moves forward by this much. Give vague phrases a fixed amount, such as "a few minutes" = 30 minutes.
*   **Elapsed since start**: this much time has passed since the scene began. It resets the running total instead of adding to it.
*   **Clock reads**: the story clock shows this time of day at this point, such as 6:15 a.m. Radial Timeline picks it for a [clock time](#clock-times).
*   **Exclude**: the phrase does not move the story forward. Use this for dialogue, plans, memories, or events happening elsewhere.

**Confirm all** accepts every phrase with a clear amount, such as "three hours later", in one step. Vague phrases, clock times, and backward references stay as they are until you review each one.

After each confirmed phrase, the panel shows the story clock at that point, so you can see the scene's timeline unfold.

Not every stretch of prose needs a time phrase. Time that no phrase accounts for is not necessarily missing.

## Timing a paragraph without a time phrase

Some action takes time even when the prose never says so, like a long climb or a night of travel. To give it a duration:

1.  Click the gray strip beside the paragraph.
2.  Enter how long the action takes, such as "10 hours".

A blue bracketed marker appears beside the paragraph, and the time counts toward the title-bar total. You can also select a line of prose and run the command **Scene time assignment**.

## Notes in a scene

To keep notes in a scene without counting them as prose, put them between `%%` marks. This is an Obsidian comment. A good place is right below the properties:

```
%%
Mara still has the key from scene 12.
Check the tide table.
%%
```

Radial Timeline leaves comments out of the scene's word count and out of Scene Time. A time phrase in your notes never appears on the time notation bar. Obsidian shows comments while you edit and hides them in Reading view and in Writing Studio.

## Turning the time notation bar off

Go to **Settings → Advanced → Timeline display** and turn off **Show time notation bar in scene notes**. The title-bar summary stays visible. See [Advanced settings](Settings-Advanced).

## What Scene Time changes

Scene Time only affects the time notation bar and the elapsed total in the title bar. It does not change Timeline Date Audit, Timeline Date Scaffold, or your writing-session timer.

Your decisions are saved per scene in the `Radial Timeline/Scene Time` folder of your vault. Your notes and their properties are never edited. If you rewrite a paragraph, review its time phrase again.

## Languages

The Scene Time dialogs, notices, tooltips, and title-bar badge follow your Obsidian language in German, Japanese, Korean, and Chinese, as well as English. Durations are still typed in English, such as `10 hours` or `30 min`.
