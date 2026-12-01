## What's new

- **Community:** one vault can now share from up to three computers, each with its own key. On My Share, click **Add a computer to this vault**, then paste the code on the new computer. Before, a missing or expired key on one computer stopped sharing on all of them.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-computer-not-connected.webp" alt="The Connection card in Radial Timeline's Community settings on a second computer: this computer isn't connected to Community, each computer needs its own key, click Add a computer to this vault on My Share and paste the code here, with an Open My Share link and the Reconnect and Disconnect buttons" width="767"></p>

- **Word export:** you can now choose how each scene begins, under **Scenes in Word**: **Scene numbers**, **# between scenes**, **Number and title** or **Title**. Turn off **Chapter and part headings** to leave chapters out.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/ae291580803b3ba6242ac8662ac7595a337abd1f/wiki/images/release-8-6-word-scene-choices.webp" alt="The export window's Document options for Pride &amp; Prejudice with Word chosen: the Chapter and part headings switch on, with the note to turn it off to leave chapters out, and Scenes in Word set to Automatic, with the note that this book has no chapters, so each scene starts with a heading like Scene 12" width="708"></p>

- **Export window:** it now checks your scene numbers before you export, and lists decimals, gaps, repeats and missing numbers. Click **Renumber now** to fix them.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-scene-number-check.webp" alt="The export window's Scope card for Pride &amp; Prejudice, 61 scenes selected, with an orange warning: Scene 4.5 has a decimal number, scene numbers skip from 4 to 6, and 2 scenes have no number, followed by a Renumber now link" width="708"></p>

- **Scene reader:** when you turn a Timetable panel over to read its scene, a rail of paragraph marks now runs beside the text. Click a mark to jump to that paragraph.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/4e121884831e5a01f2b9c105e99576f631f7003e/wiki/images/release-8-6-scene-reader-rail.webp" alt="A Timetable panel for Pride &amp; Prejudice scene 1, Bingley Arrives, turned over to read the scene, opening on Mrs. Bennet asking whether Netherfield Park is let at last; beside the text, a rail of paragraph marks, light gray for paragraphs already read and the current paragraph's mark in the subplot color" width="712"></p>

- **Timeline Date Scaffold:** a `When` in your own words, like "Spring 1811", now stays, marked **Can't read**. Before, the Scaffold replaced it.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/10b709f0a12000498748e0714a51bd597c4fc3a7/wiki/images/release-8-6-scaffold-cant-read.webp" alt="Timeline Date Scaffold for Pride &amp; Prejudice: the scene 3 First Ball marked Can't read, showing its When as Autumn 1811, and a note above the list that 2 scenes have a When the tool can't read and keep it" width="800"></p>

## Fixes

- **Obsidian Sync:** settings you change on one computer now load on your others instead of being overwritten.
- **New computer:** if Radial Timeline opens before Obsidian Sync brings its settings, it now waits and tells you instead of starting fresh.
- **Renumber:** it now uses the exported book's own beats, and renames nothing if a new name is taken.
- **Timeline Date Audit:** it starts fresh each time, and backs up every date it applies.
- **Export Check:** it no longer says "Ready to export" when Pandoc is missing.
