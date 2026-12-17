Manuscript Markers help you follow through on a detail you notice while you write. An offhand remark may crack the case later. A small promise may give a reunion its weight. Mark the detail while it's fresh and keep writing. When you know where it pays off, link the marker to that scene.

On screen the feature is named **Markers**.

<p align="center"><img src="images/release-8-9-marker-capture.webp" alt="The Markers capture form over a Sherlock Holmes scene, with a selected passage about blood stains and a note to pay it off in the reveal" width="411"></p>
<p align="center"><sub>Marking a passage: the passage you selected, and one line for what you want to remember</sub></p>

## Capture a marker

1.  Open a scene note and select the passage you want to remember.
2.  Right-click the selection and choose **Mark selection**.
3.  Type one line under **What do you want to remember?**
4.  Press Enter, or click **Save**. You are back at the same spot in your scene.

For a note about the scene as a whole, right-click with nothing selected and choose **Add marker**. The form opens without a passage.

You can also run **Marker add** from the command palette, or click **+** at the top of the Markers sidebar.

**Mark selection** and **Add marker** appear in scene notes, the notes with `Class: Scene`.

## The Markers sidebar

Choose **Open markers** in the editor's right-click menu, or run **Markers open** from the command palette. The **Markers** sidebar opens on the right, with the book's name at the top.

*   **This scene**: the markers for the scene you have open. A marker shows here when you made it in this scene, and when you linked it to this scene.
*   **Whole book**: every marker in the book, in manuscript order.

Each marker is a card with your note, the passage you marked, and its **Source** scene.

*   **Open the passage**: click the scene under **Source**. The scene opens at the passage you marked.
*   **Change the note**: click **⋯** on the card and choose **Edit**.
*   **Remove it**: click **⋯** on the card and choose **Delete marker**.

With a note open that is not a scene, **This scene** reads "Open a scene to add or see its markers."

<p align="center"><img src="images/release-8-9-markers-light.webp" alt="A Study in Scarlet in the light Markers sidebar, with the blood-test note linked to The Conclusion and Watson's note still unlinked" width="346"> <img src="images/release-8-9-markers-dark.webp" alt="A Study in Scarlet in the dark Markers sidebar, with a solid connector for the linked marker and a dashed connector for the unlinked one" width="346"></p>
<p align="center"><sub>The Markers sidebar in the light and dark themes: one marker linked to the scene where it pays off, one still open</sub></p>

## Link a marker to the scene where it pays off

1.  Click **Link scene…** on the marker's card.
2.  Choose a scene from the list. It holds the other scenes of the same book.

The card now shows **Linked** and the scene's name. The marker also appears under **This scene** when you open that scene.

To point the marker at another scene, click **⋯** on the card and choose **Change linked scene**. **Unlink** takes the link away and keeps the marker.

## Create a sketch for an unwritten payoff

1. Click **Link scene…** on the marker’s card and choose **Create linked sketch…**.
2. Give the sketch a title and click **Create sketch**. You return to the same spot in your draft.
3. Open the new note from the **Linked** line on the card. When you’re ready, use **Promote to scene** and choose its **Position**. The link follows the scene onto the wheel.

An unwritten sketch stays visible as **Sketch (off timeline)** on the card. If the note saves and the link needs another try, click **Retry link** to attach that sketch. [Working with sketches](Timetable#write-sketches-beside-scenes)

## See your markers on the wheel

In **Whole book**, the sidebar draws your book as a small wheel above the list. Each wedge is a scene, in manuscript order.

*   **Numbered circle**: the scene where you made the marker.
*   **Dashed circle with the same number**: the scene you linked it to.

Click a marker's number, on its card or on the wheel. Both scenes light up, a line joins them, and the other markers turn gray. You can see how far the detail travels before it pays off. Click the number again to see every marker.

<p align="center"><img src="images/release-8-10-markers-wheel.webp" alt="The Markers sidebar for A Study in Scarlet in Whole book, with marker 1 selected: its circle on scene 1 and its dashed circle on scene 14 are violet, both scenes are lit on the wheel, and the other nineteen markers are gray" width="317"></p>
<p align="center"><sub>Marker 1 selected in Whole book: made in scene 1, paid off in scene 14</sub></p>

## When you rewrite a marked passage

If you change the words you marked, the card reads **Passage moved or changed.**

1.  Open the source scene and select the new passage.
2.  Click **Re-anchor to selection** on the card.

The card now quotes the new passage.

## When you copy a scene

Each scene in a book needs its own `ID` property. Markers use it to find the scene.

When you copy a scene with Obsidian's **Make a copy**, Radial Timeline gives the copy a new ID. A message names the copy, for example "“08 Rain 1” is a copy of “08 Rain”, so it now has its own ID." The original keeps its ID and its markers.

A scene you copied with an earlier version may still share its ID with the original. When you add a marker there, a message names the other note. Click **Give the copy a new ID**, then add your marker again.

If you renamed the copy, Radial Timeline can't tell which note came first. Add the marker in the copy, and click **Give this scene a new ID**.

## Export your markers

Click **⋯** at the top of the sidebar and choose **Export Markdown**. Radial Timeline writes the book's markers to one note, such as `Radial Timeline/Markers/A Study in Scarlet - Markers.md`.

## Where markers are kept

Radial Timeline saves your markers in the `Radial Timeline/Markers` folder of your vault. Your scene's text and properties stay as you wrote them.

## Use an existing marker in Book Designer

Open **Book Designer** in the Timetable and select **Saga** or **Show threads**. Older passage markers appear alongside new ones. Opening this view leaves the files alone.

Select an older marker and choose **Create Markdown note** when you want to develop it. Radial Timeline adds one note with `Class: Marker` to the book folder. It keeps the original JSON record, excerpt, source and any existing sketch link. A linked sketch stays separate. Choosing **Sketch** on the new note would make it a sketch of its own.

New passage captures also create a Markdown note. The sidebar manages the original annotation. The note starts with that annotation as its synopsis and can develop independently. Changing its class leaves the prose in place. A standalone marker made with **New marker** in Book Designer needs only its Markdown file.

### Recovery and older versions

- Back up the vault before switching versions. Include the book folders and both `Radial Timeline/Markers` and `Radial Timeline/Book Designer`.
- If a write stops partway through, choose **Resume migration**. Radial Timeline reuses the reserved ID and destination. It stops if the source or the new note has changed. Keep both versions and check your backup or sync history before retrying.
- If a completed note goes missing, restore the original note with its existing ID. If two copies share an ID, keep the correct original and give the copy its own ID. Book Designer does not choose a replacement by title.
- To go back to an older plugin, retain the Markdown notes and Book Designer folder. The Markers sidebar can still read the original JSON. Older versions do not display Book Designer tracking or extra callbacks. Switching versions does not undo intentional class changes or book moves.
