Check a whole book's dates, durations, names and places in one review. Each scene's text is beside its date, its names and its place, with the timeline next to it.

There are two ways in:

* **Before an import:** click **Review in depth…** while you [import a manuscript](Onboard-Existing-Manuscript). You work on the draft, so you can also split, join and reorder scenes.
* **After an import, or for any book you already have:** show the book on the timeline. Then open **Manuscript Review** from the timeline's three-dot menu or the Command Palette. Right after an import, you can also click **Open Manuscript Review** in the notice.

<p align="center"><img src="images/release-9-8-manuscript-review.webp" alt="Manuscript Review of Pride and Prejudice: the timeline on the left, and scene 3, First Ball, open on the right with the sentence that mentions a time, its When and its Duration" width="780"></p>

Choose **Narrative** or **Chronologue** for the timeline. **Hide wheel** gives the review more room, and **Show wheel** brings the timeline back.

On this page, a *draft* is a book you haven't imported yet. A *saved book* is one that already has scene notes in your vault.

## Chronology

**Need a look** lists the scenes to check. A scene is there when:

* its text gives a full date, and **When** is empty or has another day;
* its text says how long something took, such as "lasted two hours", and **Duration** is empty;
* its date is earlier than the scene before it, which may be a flashback;
* Radial Timeline can't read its date or duration.

In a saved book, the list also has scenes with a link to a note that doesn't exist, two scenes with the same ID, and notes with unsaved edits.

**All scenes** lists every scene. Open one to read the words about time in its text, such as "three days later".

* **In a draft,** type a date under **When** or a length of time under **Duration**, then click **Accept**. If the text gives a date or a length, a **Use** button fills it in. **Clear** empties it again.
* **In a saved book,** type the date or the length of time, then click **Select date** or **Select duration**. [Saving your changes](#saving-your-changes) has the next step.

Write a date as `1811-11-18`, with a time if you know it: `1811-11-18 19:30`. Write a duration as `45 minutes` or `2 h`. Duration is the time the whole scene covers. Leave it blank if you aren't sure.

**Dates that could mean two days.** If your manuscript gives a scene the date 3/4/2021, that could be March 4 or April 3. Radial Timeline keeps it as you wrote it and treats the scene as undated until you change its **When**. It does the same with a day that doesn't exist, such as 2021-02-30.

## Structure

In a draft, choose a scene, then choose a paragraph under **Scene break**. You see the end of one scene and the start of the next before you click **Split here**. On a computer with AI turned on, **Suggest a break with AI** can look for a place to split.

**Join with next scene** puts two scenes together. Both must be in the same act and chapter. The second scene can't have its own date, duration, names, place or synopsis, or any other property that differs from the first scene's.

**Move up** and **Move down** change the reading order. The Undo arrow at the top takes back one step at a time.

<p align="center"><img src="images/release-9-8-import-scene-break.webp" alt="Structure for the first scene of Pride and Prejudice: a Scene break line between the last words of the talk and the paragraph that describes Mr. Bennet, with Split here below" width="780"></p>

In a saved book, Structure shows each scene's act, chapter, date, text and links, for reading only. To change the order of a saved book's scenes, drag them on the timeline in [Narrative](Narrative-Mode) or in the [Timetable](Timetable#place-scenes-and-sketches-from-the-table).

## Cast

One character can have several names. Under **Name in the manuscript**, type the name your text uses, such as *Lizzy*. Under **Link to character**, type or choose the character, such as *Elizabeth Bennet*. Then click **Find appearances**.

* **Alias** keeps the name from the text: `[[Elizabeth Bennet|Lizzy]]`.
* **Merge** uses the character's own name: `[[Elizabeth Bennet]]`.

You see every scene that has the name, with the words around it. A scene can mention Lizzy when she isn't there, so choose only the scenes she is in. Click **Add to draft** in a draft, or **Select link** in a saved book.

<p align="center"><img src="images/release-9-8-import-cast.webp" alt="Cast in a draft of Pride and Prejudice: Lizzy linked to Elizabeth Bennet, with 32 scenes found and the sentence from the first one" width="780"></p>

## Places

Places works the same way for a scene's **Place**. Type the words in your text, such as *the estate*, and link them to a place, such as *Netherfield*.

If the place note has a [time zone](Chronologue-Mode#scenes-in-different-time-zones), you see how the scene's clock changes before you choose it.

## Details

Choose a scene and one of its properties to read the two side by side: the property and the scene's text.

## AI assistance

AI is optional. It works on computers only, and needs **Enable AI features** turned on in [Settings → AI](Settings-AI). It uses the provider or Local model you chose there.

1. Choose **Check dates and places** to look for the date, duration and place in each scene's text. Choose **Suggest a summary** for a short summary instead.
2. Choose **One scene**, **Need a look** or **Whole book**.
3. Check the model and the estimated cost. Open **Preview included text** to read what will be sent. Each scene is one request.
4. Click **Send and check**, or **Run locally** for a Local model.
5. Keep the review open and in view until it finishes. If you leave it, the check stops.

Each suggestion quotes the words in the scene it came from. If the quotation isn't in the scene, the suggestion is left out and the review tells you which one.

AI changes nothing in your book. Type the suggestions you agree with into the scene yourself. They are gone when you close the review, or for a draft, when you import it or close Obsidian.

**Stop** ends the check and keeps the suggestions you have. **Review remaining scenes** goes on with the rest.

## Saving your changes

### In a draft

Your changes become part of the book when you import it. Click **Back to import**, then **Import**.

If you close Obsidian first, choose the same manuscript again and click **Resume**. The dates, durations, names and places you accepted come back. Splits, joins, moves and other edits are lost, and so is anything you accepted after you split or joined a scene.

### In a saved book

Your notes stay as they are until you apply your changes:

1. Click **Select date**, **Select duration** or **Select link** for each change you want.
2. Click **Preview changes** to see each note's property before and after.
3. Click **Apply selected changes**.

You can change one property of a scene at a time. To change a scene's date and its duration, apply the first before you select the second.

Only the **When**, **Duration**, **Character** and **Place** you selected are written. If you close the review before you apply them, click **Resume** next time to get your selections back.

To take changes back, click **Undo changes**, then **Restore properties**. This restores the latest change to each note. A note you have edited since then is left as it is. Undo works only on the device where you made the changes.
