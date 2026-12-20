This update lets you review your book in Writing Studio, then revise in Editorialist or send your notes to an editor as Word comments. AI activity now keeps a history of your runs and what they cost, and a scene's time reads at a glance in its title bar.

## What's new

- **Review passes in Writing Studio.** Choose **Review** in the bar above the text, then select a passage to comment, ask a question, suggest an edit or mark a cut. Each pass has a name and a reviewer, and its marks are numbered in the sidebar. Click **Finish review pass** to see a summary of the whole pass.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/e6874f92d9e55a748b6405c8e5a1f7db31583417/wiki/images/release-9-2-studio-review.webp" alt="Writing Studio for Pride &amp; Prejudice in Review at scene 2, Mr Bennet Visits: the marked passage underlined with its number 7, and the Review sidebar with the pass First read-through, Export for Word and Import replies, and the numbered marks below" width="800"></p>

- **Revise in Editorialist.** After a pass, click **Begin revisions** and choose what to send. Editorialist opens the first item, and your prose changes only when you accept an edit there. **Continue revisions** picks up where you left off. This needs Editorialist 3.8.0.
- **AI and reader feedback.** Preview the selected notes before sending them to an AI editor, or write a separate question for selected Community readers. Importing checked answers creates a new Editorialism file in your vault through Editorialist and saves the conversation in the book’s review file. Reader answers include handles. Your scene prose stays unchanged.
- **Notes as Word comments.** Click **Export for Word** in the review sidebar, check the notes to share, and click **Create Word copy**. Your editor replies to each comment in Word. When the file comes back, click **Import replies** to see each reply in Editorialist before it's added. Tags, references and unchecked notes stay out of the copy.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/e6874f92d9e55a748b6405c8e5a1f7db31583417/wiki/images/release-9-2-export-for-word.webp" alt="The Export for Word dialog for the pass First read-through by Author, with four notes on Bingley Arrives checked, the Cut note unchecked, and Comments (4) · Scenes (1) beside Create Word copy" width="560"></p>

- **AI activity history.** Click **AI activity** in the status bar, then **7 days** or **30 days** to see what you spent each day and how many requests went out. The arrows below the bars go to earlier dates. The arrow beside a run opens its log.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/e6874f92d9e55a748b6405c8e5a1f7db31583417/wiki/images/release-9-2-ai-history.webp" alt="The AI activity panel on 7 days, Dec 13 to Dec 19: an estimated $1.70 over 74 requests, a bar for each day, and the runs for Dec 19 and Dec 18 with their models, times and costs" width="380"></p>

- **Scene time at a glance.** A scene note's title bar now shows a small day dial and a meter for the scene's **Duration**. Green is time you've confirmed, and yellow stripes are cues you haven't. A check means the timing fits, and a triangle means it needs a look. Click it to open **Scene time**.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/e6874f92d9e55a748b6405c8e5a1f7db31583417/wiki/images/release-9-2-scene-time-bar.webp" alt="The title bar of The Dinner in A Study in Scarlet: the day dial, 7:00 PM Sat, a green meter almost full, 8:15 PM, 1h 10m of 75 minutes and a green check" width="600"></p>

- **Writing Studio opens faster.** The scene you open shows first, and the rest of the book loads behind it.

## Fixes

- **Stop during Synopsis** now keeps the scene's new Summary. **Resume** asks only for the Synopsis.
- **A date with no time on another world**, such as Sol Year 30, Mesha 1, now sits at mid-sol in the timeline, the Timetable and world links. Scene time already placed it there.
- **AI costs.** A call that never reached the provider, for example while you were offline, now counts as free instead of "not known".
- **Settings copies** leave out your Community connection and writing sessions. Copies made by 9.1.0 are cleaned once when 9.2.0 starts. **Restore settings** keeps this vault's own.
- **Book Designer.** Hovering the wheel just left of twelve o'clock no longer shows an error, and a picker left open through a refresh now links the note you chose.
- **Pulse** keeps its progress and timeout advice accurate when a scene fails.
- **Quick links** in Settings → Core now read **Planet** and **Release**.
