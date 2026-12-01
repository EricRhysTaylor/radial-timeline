## What's new

- **Community, several computers:** if you write in one vault on more than one computer, each computer now connects to Community with its own key. On My Share, click **Add a computer to this vault**, then paste the code on the new computer. Your other computers stay connected, and a vault can have up to three. Before, only one computer could stay connected, and a key problem on one computer stopped sharing on all of them.
- **Word export, scene marks:** a manuscript for an editor or an agent often needs a set look. You can now choose how each scene begins: **Scene numbers**, **# between scenes**, **Number and title** or **Title**. A book without chapters gets a heading on every scene, such as "Scene 12", so Word's Navigation Pane lists them all. Find **Scenes in Word** in the export window when the format is Word.
- **Word export, chapters left out:** to send an editor one run of scenes, turn off **Chapter and part headings**. A Prologue or Epilogue keeps its heading. The switch is in the same Word options.
- **Export window, scene numbers:** scene numbers come from your file names, so a gap or a repeat shows up in the manuscript. The export window now checks them first and lists decimal numbers, missing numbers, repeats, gaps and numbers out of order. Click **Renumber now** to fix them.
- **Scene reader:** when you turn a Timetable panel over to read its scene, a rail of marks now runs beside the text, one per paragraph. The paragraph you're reading is in the scene's subplot color, and dialogue gets a longer mark than narration. Point at a mark to see the paragraph's first words, and click it to go there.
- **Timeline Date Scaffold:** a `When` written in your own words, such as "Spring 1811" or "Day 3", now stays, marked **Can't read**. A year on its own stays too. Before, the Scaffold replaced both with a pattern date.

## Fixes

- **Settings from another computer:** with Obsidian Sync, settings you change on one computer now load on the others. Before, the other computer could save its older settings over them.
- **Settings that haven't arrived yet:** if Radial Timeline opens in a vault before Obsidian Sync has brought its settings, it now saves nothing and tells you. Before, it could start fresh and lose your books, export profiles and Community connection.
- **Renumber:** it now numbers the exported book's own beats, and renames nothing if a new name is already taken.
- **Timeline Date Audit:** it starts fresh each time you open it, and backs up every date it applies.
- **Word export:** a manuscript with a contents page marks scenes the same way as one without. When you split a manuscript into parts, only Part 1 opens with the title page.
- **Export Check:** the card no longer says "Ready to export" when Pandoc is missing.

## Screenshots

**Community: a second computer, before you paste its code.**

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-computer-not-connected.webp" alt="The Connection card in Radial Timeline's Community settings on a second computer: this computer isn't connected to Community, each computer needs its own key, click Add a computer to this vault on My Share and paste the code here, with an Open My Share link and the Reconnect and Disconnect buttons" width="767"></p>

**Word export: how each scene begins, and chapters left out.**

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-word-scene-choices.webp" alt="The export window's Document options for Pride &amp; Prejudice with Word chosen: the Chapter and part headings switch on, and Scenes in Word set to Automatic, with the note that this book has no chapters, so each scene starts with a heading like Scene 12" width="708"></p>

**Export window: the scene number check.**

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-scene-number-check.webp" alt="The export window's Scope card for Pride &amp; Prejudice, 61 scenes selected, with an orange warning: Scene 4.5 has a decimal number, scene numbers skip from 4 to 6, and 2 scenes have no number, followed by a Renumber now link" width="708"></p>

**Scene reader: the rail of paragraph marks.**

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-scene-reader-rail.webp" alt="A Timetable panel for Pride &amp; Prejudice scene 1, Bingley Arrives, turned over to read the scene, opening on Mrs. Bennet asking whether Netherfield Park is let at last; beside the text, a rail of paragraph marks, light gray for paragraphs already read and the current paragraph's mark in the subplot color" width="712"></p>

**Timeline Date Scaffold: a date it can't read stays.**

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/10b709f0a12000498748e0714a51bd597c4fc3a7/wiki/images/release-8-6-scaffold-cant-read.webp" alt="Timeline Date Scaffold for Pride &amp; Prejudice: the scene 3 First Ball marked Can't read, showing its When as Autumn 1811, and a note above the list that 2 scenes have a When the tool can't read and keep it" width="800"></p>
