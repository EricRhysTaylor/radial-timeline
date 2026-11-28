## Radial Timeline 8.5.0

Start a subplot right on the timeline, fill in and check scene dates with two simpler tools, and send Word manuscripts in standard format.

### Subplots

- **Start a subplot from an empty ring.** Point at an empty ring on the timeline and click its plus, or right-click the ring and choose **Create new subplot…**. Give the subplot a name and its first scene: one already in the book, or a new one. Thanks to Devin for suggesting this.

<img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/6b5fabcbaca62bcb27672a488cceefbaa0d3b4c1/wiki/images/release-8-5-empty-ring.webp" alt="A copy of Pride &amp; Prejudice with only Main Plot and Jane-Bingley Romance: the All Scenes ring, the Jane-Bingley Romance ring, and an empty third ring, lit, with a plus at its top" width="600">

<img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/6b5fabcbaca62bcb27672a488cceefbaa0d3b4c1/wiki/images/release-8-5-create-subplot.webp" alt="The Create subplot dialog for Pride &amp; Prejudice: the name Wickham's Deception, the first scene 15 Wickham Introduced, and a line saying the scene stays in Main Plot and joins Wickham's Deception" width="550">

- **Create a subplot from a scene.** Right-click a scene on the timeline or in the Timetable and choose **Create new subplot…**. The scene becomes the subplot's first scene and keeps every subplot it was already in.
- **Create subplot in the Subplot Manager.** The button is always there, even when no ring is empty.
- **A warning before a subplot's last scene leaves.** When a drag would leave a subplot with no scenes, the confirmation says its ring will go. **Undo** brings both back.

### Timeline dates

- **Timeline Date Scaffold, on one screen.** It fills in a `When` date for each scene that has none. Pick the spacing: **Daily**, **2 a day**, **3 a day**, **4 a day** or **Weekly**. Each new date continues from the dated scene before it, and a scene with a date keeps it. Move any scene a day earlier or later, or to another time of day, then click **Apply**.

<img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/6b5fabcbaca62bcb27672a488cceefbaa0d3b4c1/wiki/images/release-8-5-date-scaffold.webp" alt="Timeline Date Scaffold for Pride &amp; Prejudice: the five spacing choices with 2 a day chosen, Ripple on, and the scene list with one scene marked edited and the scenes after it marked shifted" width="800">

- **Ripple moves the rest of the story.** With **Ripple** on, moving a scene to another day moves every later scene by the same number of days. Each keeps its time of day, and flashbacks stay where they are.
- **Fewer controls in the Scaffold.** It no longer reads time cues from the text, and **Overwrite author dates**, **Express scaffold**, the hour arrows and the keyboard keys are gone. Undo and redo still work with Cmd/Ctrl+Z.
- **Timeline Date Audit lists what needs a look.** Without AI it reports three things: a date it can't read, a scene dated before the scene ahead of it in the book, and a different full date written in a scene's text. It quotes the line and suggests that date. A scene with no date is never flagged.

<img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/6b5fabcbaca62bcb27672a488cceefbaa0d3b4c1/wiki/images/release-8-5-date-audit.webp" alt="Timeline Date Audit for Pride &amp; Prejudice: four scenes that need a look, one open with a quoted line from its text and its suggested date 1811-11-18 accepted" width="800">

- **The AI scan reads the wording.** It is optional and checks phrases such as "the next morning" against each scene's date. Choose **Scenes that need a look** or **Whole book**, then click **Run AI scan**. Accept each suggested date on its own scene with **Use this date**, then click **Apply accepted dates**.

### Word export

- **A manuscript title page.** Every Word export now opens with a title page: your contact details top left, the word count top right, and the title and byline in the middle. Page numbers start on page 2. Add your contact details in **Settings → Publish → Word title page**.
- **Scene breaks, not file names.** Scenes are separated by a centered **#**, and a chapter starts without one. When the export includes scene IDs, each ID is hidden text beside its **#**, so Editorialist still matches an editor's changes to their scene.
