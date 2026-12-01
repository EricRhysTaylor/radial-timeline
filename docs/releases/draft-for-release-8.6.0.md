## Radial Timeline 8.6.0

Choose how scenes begin in a Word manuscript, leave trial chapters out of it, and keep every date you wrote in your own words.

### Word export

- **Choose how each scene begins.** Under **Scenes in Word**, pick **Scene numbers**, **# between scenes**, **Number and title** or **Title**. **Automatic** gives a book without chapters a heading on every scene, such as "Scene 12", so Word's Navigation Pane lists them all. A book with chapters keeps a **#** between scenes. Find it in the export window when the format is Word.
- **Scene numbers come from your file names.** A scene named "12 The Return" gets "Scene 12". A scene with no number gets a **#** instead of a made-up number.
- **Leave chapters and parts out.** Turn off **Chapter and part headings** to send an editor one run of scenes. A Prologue or Epilogue keeps its heading, including titles like "Epilogue: Home". Find the switch in the export window's Word options.
- **The export window checks your scene numbers.** It lists decimal numbers, missing numbers, repeats, gaps and numbers out of order. Click **Renumber now** to fix them.
- **The same scene marks with a contents page.** A Word export with **Table of contents** set to **Contents** now marks scenes the way you chose under **Scenes in Word**. Before, it showed every scene title and printed scene IDs as visible text.
- **One title page for a split manuscript.** When you split a Word manuscript into parts, only Part 1 opens with the title page. Its word count is the whole book's.

### Timeline dates

- **Timeline Date Scaffold keeps a date it can't read.** A scene whose `When` says "Spring 1811" or "Day 3" now keeps it, marked **Can't read**. Before, the Scaffold replaced it with a pattern date. To replace it, set a date on that scene's row.

<img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/10b709f0a12000498748e0714a51bd597c4fc3a7/wiki/images/release-8-6-scaffold-cant-read.webp" alt="Timeline Date Scaffold for Pride &amp; Prejudice: the scene 3 First Ball marked Can't read, showing its When as Autumn 1811, and a note above the list that 2 scenes have a When the tool can't read and keep it" width="800">

- **A year on its own stays.** A scene with `When: 1811` now keeps that date. Before, the Scaffold could replace it.
- **A day from a scene's history stays a day.** Pick a date with no time from a row's history menu, and Apply writes the day with no time added.

### Fixes

- **Renumber uses the right book's beats.** When you click **Renumber now** in the export window for a book that isn't the active one, it now numbers that book's own beats. Before, it used the active book's beat system and could skip them.
- **Renumber renames nothing if a new name is taken.** If another note already has the name a scene would get, a notice names it and the book stays as it was. Before, the renumber could stop halfway.
- **Renumber asks again if the book changed.** If the book changes while the Renumber window is open, nothing is renamed. Run Renumber again to see the new list. Only one Renumber window opens at a time.
- **The move history tells the truth about beat moves.** Moving a beat in the Timetable no longer records a ripple rename that didn't run.
- **Timeline Date Audit starts fresh each time.** Dates you accepted and then closed without applying no longer come back when you reopen it. After Timeline Date Scaffold changes dates, an earlier AI scan of the book is cleared.
- **Restore Last Snapshot handles dates written as `When :`.** Timeline Date Scaffold now puts the previous date back when there's a space before the colon. When an older snapshot is missing information, Restore checks the date change log and skips entries it can't verify.
- **Timeline Date Audit backs up every date it applies.** Apply saves a snapshot of the approved dates and writes that same set. Approvals are locked while Apply is in progress.
- **Timeline Date Scaffold keeps keyboard focus after an edit.** Focus stays on the same scene control after changing a date or using Undo, so you can keep editing with the keyboard.
- **Settings links open the right section.** A link to a short section near the end of a Settings tab now highlights it.
- **Mac menus name Radial Timeline.** With native menus on a Mac, the items Radial Timeline adds to a note's menu now start with "Radial Timeline:".
- **Export Check says when Pandoc is missing.** The card no longer says "Ready to export" without Pandoc.
- **Export window buttons sit beside their boxes.** **Create preset**, **Delete preset** and the saved selection buttons now sit to the right of their boxes.
- **Safer colors in settings.** Colors and custom patterns read from your settings file are checked before the timeline draws them.
- **Renumber says when it can't count the notes.** If Radial Timeline couldn't read the vault while counting the notes to renumber, nothing happened. Now a notice says the renumber failed. In Settings, **Renumber now** comes back so you can try again.
- **One "settings have arrived" notice.** When Obsidian Sync brings your settings from another computer, you now see one notice that says "Your Radial Timeline settings have arrived." Before, Sync could stack several copies of it on screen.
- **The Disconnect message is current in every language.** In German, Spanish, French, Japanese, Korean, Thai, Vietnamese and Chinese, the Community Share **Disconnect** window now shows the current English text. The old translation didn't say that updates stop on all your computers.
- **Failed reads are recorded.** If Radial Timeline couldn't read the vault, some actions in the date tools and the Subplot Manager failed without a trace. Now the error is written to the developer console.
