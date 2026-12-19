**Writing Studio** shows your book as one continuous text, every scene in order, so you can read it the way a reader will. A small wheel, the book's contents and the details of the scene you are reading sit beside the text.

<p align="center"><img src="images/release-8-3-writing-studio.webp" alt="Writing Studio for Pride &amp; Prejudice at scene 1, Bingley Arrives: the gray wheel with scene 1 lit, the contents with Act I and its chapters, the chapter's text in the center, and the scene's details with Open source note on the right" width="800"></p>

## Open it

- Click the open-book button at the start of the timeline's title bar.
- Or right-click a scene on the timeline and choose **Read in Writing Studio**. The studio opens at that scene.
- Or click **Read chapter** on a chapter heading in the [Timetable](Timetable#chapters). The studio opens at the chapter's first scene.
- Or run the command **Writing Studio open**.

Writing Studio shows the active book. Choose another book in the timeline, and the studio follows.

## Find your way

- **The wheel** lights the scene you are reading. The other scenes stay gray. Click a scene on the wheel to go to it.
- **Contents** lists the book in outline form: acts, then chapters with their scene counts, then scenes and beats. Click a scene to go to it. Click a chapter's arrow to fold it.
- **Scene details**, on the right, show the scene's chapter, beat, act, date, subplots, status, publish stage, word count and synopsis. The word count leaves out notes between `%%` marks; see [Notes in a scene](Scene-Time#notes-in-a-scene). **Story beats** names each beat that happens in the scene: each beat note placed right after it. **Beat stage** names the run the scene is in, such as Debate or Fun and Games. A run lasts until the next run's scene; see [Narrative Mode](Narrative-Mode).

As you scroll, the wheel lights the scene you are reading, and the details follow. The wheel stays in place; only the contents list scrolls, and it keeps the scene you are reading in view.

## Move through the book

The bar above the text has these controls:

- **The mode menu** chooses **Read**, **Time** or **Review**. **Time** shows each paragraph's story time in the margin. **Review** opens the review sidebar; see [Review a pass](#review-a-pass).
- **Show** chooses how much of the book is on the page: **Whole book**, **This chapter** or **This scene**.
- **‹ Scene ›** goes to the previous or next scene.
- **‹ Chapter ›** goes to the start of this chapter, or of the next one. It appears when the book has chapters.
- **The act menu** shows the act you are in. Choose another act to go to its first scene. It appears when the book has more than one act.

## Edit while you read

Click **Open source note** in the scene details. The scene's note opens beside the studio, ready to edit.

The note then follows your reading. When you scroll to another scene and stop, the note switches to it. Picking a scene in the contents or pressing the arrows does the same. While you type in the note, it stays on its scene. Once you read on, it follows again.

Your edits show in the studio as you make them. Close the note to stop it following.

To open a note that stays put, Cmd-click **Open source note** (Ctrl-click on Windows and Linux). It opens in a new tab.

## Review a pass

A review pass is one read-through of the book with your notes on it, such as "First read-through by Author". Choose **Review** in the mode menu. The sidebar on the right switches to **Review**.

<p align="center"><img src="images/release-9-2-studio-review.webp" alt="Writing Studio for Pride &amp; Prejudice in Review at scene 2, Mr Bennet Visits: the marked passage underlined with its number 7, and the Review sidebar with the pass First read-through, Export for Word and Import replies, and the numbered marks below" width="800"></p>

1. Click **+** beside the pass name to start a pass. Give it a name and a reviewer. The gear changes them later.
2. Select a passage in the text. Choose **Comment**, **Question**, **Suggest edit**, **Cut**, **Expand**, **Condense** or **Reference**. Write your note, add tags if you like, and click **Save**.
3. Each mark gets a number. The passage is underlined, and the number sits in the margin beside it. Click **Next open** to go to the next mark you haven't resolved.
4. Click **Resolve** on a mark when you've dealt with it. The menus under the pass show **Whole book** or **This scene**, open or resolved marks, and one tag at a time.
5. Click **Finish review pass** when you reach the end. **Pass summary** counts the open edits, comments, questions and references, and the scenes that have marks. **Reopen pass** lets you add more.

A **Reference** links a passage to another scene or note. It stays private: it never goes to Editorialist or into a Word copy.

Passes are saved in `Radial Timeline/Reviews`, one file per book. Your scene notes don't change while you review.

If you edit a scene and a marked passage no longer matches, the mark says **Needs reattachment**. Select the new passage and click **Attach selection**.

### Revise in Editorialist

After you finish a pass, click **Begin revisions**. Choose the marks to send, then click **Send selected**. Editorialist opens the first one in manuscript order.

- Comments and questions go into an Editorialism.
- Suggested edits, cuts, expansions and condensations go into an edit batch. Your prose changes only when you accept an edit in Editorialist.

Click **Continue revisions** to go back to work you've already sent. **Refresh decisions** shows what you accepted or rejected in Editorialist on each mark. This needs [Editorialist](https://github.com/EricRhysTaylor/editorialist) 3.8.0 or later.

### Notes as Word comments

To send your notes to an editor who works in Word:

1. Click **Export for Word** in the review sidebar.
2. Choose **Selected scenes only** or **Whole book**, and check the notes to share. **Find text, scene or tag** narrows the list.
3. Click **Create Word copy**. The copy is saved in your export folder, with your checked notes as Word comments.

<p align="center"><img src="images/release-9-2-export-for-word.webp" alt="The Export for Word dialog for the pass First read-through by Author, with four notes on Bingley Arrives checked, the Cut note unchecked, and Comments (4) · Scenes (1) beside Create Word copy" width="560"></p>

Tags, references and unchecked notes stay out of the copy. Creating it needs desktop Obsidian and Pandoc; see [Publishing](Publishing).

Ask your editor to reply to each comment in Word and keep the scene headings. When the file comes back, click **Import replies**. Editorialist shows each reply before it's added to its scene.

## In a narrow pane

- The scene details move behind the **Scene details** button in the bar. Click it to see them. Click the **×**, click anywhere else, or press Escape to put them away.
- In a very narrow pane, the wheel and contents move into a strip above the text. Click **Timeline** on the strip to open them, and **Close** to put them away.

## Chapters

Writing Studio shows the chapters you set for the book. They come from the **Chapter** property on your scenes, or from folders, as you choose in **Settings → Advanced → Chapter source**. See [Settings → Advanced](Settings-Advanced#chapters--scene-notes).
