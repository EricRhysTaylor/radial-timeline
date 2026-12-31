**Writing Studio** shows your book as one continuous text, every scene in order, so you can read it the way a reader will. A small wheel, the book's contents and the details of the scene you are reading sit beside the text.

<p align="center"><img src="images/release-9-2-studio-read.webp" alt="Writing Studio in Read mode with scene 2 highlighted in the wheel and contents, the manuscript in the center, and timing, synopsis and Open source note on the right" width="800"></p>

## Open it

- Click the open-book button at the start of the timeline's title bar.
- Or right-click a scene on the timeline and choose **Read in Writing Studio**. The studio opens at that scene.
- Or click **Read chapter** on a chapter heading in the [Timetable](Timetable#chapters). The studio opens at the chapter's first scene.
- Or run the command **Writing Studio open**.

Writing Studio shows the active book. Choose another book in the timeline, and the studio follows.

## Find your way

- **The wheel** lights the scene you are reading. The other scenes stay gray. Click a scene on the wheel to go to it.
- **Contents** lists the book in outline form: acts, then chapters with their scene counts, then scenes and beats. Click a scene to go to it. Click a chapter's arrow to fold it. When a chapter contains just one note with the same title or a generated **Scene 1** label, the contents and reading view show the chapter title once. A distinct scene title stays visible.
- **Scene details**, on the right, show the scene's chapter, beat, act, date, subplots, status, publish stage, word count and synopsis. The word count leaves out notes between `%%` marks; see [Notes in a scene](Scene-Time#notes-in-a-scene). **Story beats** names each beat that happens in the scene: each beat note placed right after it. **Beat stage** names the run the scene is in, such as Debate or Fun and Games. A run lasts until the next run's scene; see [Narrative Mode](Narrative-Mode).

As you scroll, the wheel lights the scene you are reading, and the details follow. The wheel stays in place; only the contents list scrolls, and it keeps the scene you are reading in view.

## Move through the book

The bar above the text has these controls:

- Choose **Read**, **Review** or **Time** above the text. **Time** shows each paragraph's story time in the margin. Choose **Review** to [review a pass](#review-a-pass).
- Open the menu showing **Whole book** to read **This chapter** or **This scene** on its own.
- **‹ Scene ›** goes to the previous or next scene.
- **‹ Chapter ›** goes to the start of this chapter, or of the next one. It appears when the book has chapters.
- **The act menu** shows the act you are in. Choose another act to go to its first scene. It appears when the book has more than one act.

## Edit while you read

Click **Open source note** in the scene details. The scene's note opens beside the studio, ready to edit.

The note then follows your reading. When you scroll to another scene and stop, the note switches to it. Picking a scene in the contents or pressing the arrows does the same. While you type in the note, it stays on its scene. Once you read on, it follows again.

Your edits show in the studio as you make them. Close the note to stop it following.

To open a note that stays put, Cmd-click **Open source note** (Ctrl-click on Windows and Linux). It opens in a new tab.

## Review a pass

A review pass is one read-through of the book with your notes on it, such as "First read-through by Author". Choose **Review** above the text. In the right sidebar you can switch between **Review** and **Scene details** without leaving your place.

<p align="center"><img src="images/release-9-2-studio-review.webp" alt="Writing Studio for Pride &amp; Prejudice in Review at scene 2, Mr Bennet Visits: the marked passage underlined with its number 7, and the Review sidebar with First read-through, Get feedback, seven open marks and Begin revisions" width="800"></p>

1. Use the current pass or choose **… → New pass** at the top of the sidebar. Give it a name and a reviewer. You can change either under **… → Pass settings**.
2. Select a passage in the text. Choose **Comment**, **Question**, **Suggest edit** or **Reference**. For a cut, expansion or shorter passage, choose **Suggest edit** and change **Mark type** to **Cut**, **Expand** or **Condense**. Write your note, add tags if you like, and click **Save**.
3. Each mark gets a number. The passage is highlighted, and the number sits in the margin beside it. Click the down arrow (**Next open**) to go to the next mark you haven't resolved.
4. Click **Resolve** on a mark when you've dealt with it. Switch between **Open** and **Resolved**. Resolving a mark keeps its number. The filter beside the counts narrows the list to this scene or a tag.
5. Click **Finish review pass** when you reach the end. **Pass summary** counts the open edits, comments, questions and references, and the scenes that have marks. **Reopen pass** lets you add more.

A **Reference** links a passage to another scene or note. It stays private: it never goes to Editorialist or into a Word copy.

Passes are saved in `Radial Timeline/Reviews`, one file per book. Your scene notes don't change while you review.

If you edit a scene and a marked passage no longer matches, the mark says **Needs reattachment**. For an unsent mark, choose **… → Reattach** on the note, select the new passage and click **Attach selection**.

### Revise in Editorialist

After you finish a pass, click **Begin revisions**. Choose the marks to send, then click **Send to Editorialist**. Editorialist opens the first one in manuscript order.

- Comments and questions go into an Editorialism.
- Suggested edits, cuts, expansions and condensations go into an edit batch. Your prose changes only when you accept an edit in Editorialist.

Click **Continue revisions** to go back to work you've already sent. If **Begin revisions** is at the bottom, look for **Continue revisions** under **…** at the top. **… → Refresh decisions** shows what you accepted or rejected in Editorialist on each mark. This needs [Editorialist](https://github.com/EricRhysTaylor/editorialist) 3.8.0 or later.

### Notes as Word comments

To send your notes to an editor who works in Word:

1. In the review sidebar, choose **Get feedback → Export for Word**.
2. Choose **Selected scenes only** or **Whole book**, and check the notes to share. **Find text, scene or tag** narrows the list. Use **Show selected only** to check your choices.
3. Click **Create Word copy**. The copy is saved in your export folder, with your checked notes as Word comments.

<p align="center"><img src="images/release-9-2-export-for-word.webp" alt="The Export for Word dialog for the pass First read-through by Author, with four notes on Bingley Arrives checked, the Cut note unchecked, and Comments (4) · Scenes (1) beside Create Word copy" width="560"></p>

Tags, references and unchecked notes stay out of the copy. On a computer, creating it needs Pandoc; see [Publishing](Publishing). On an iPad it needs nothing else, and the iPad offers to open the copy in Word.

Ask your editor to reply to each comment in Word and keep the scene headings. When the file comes back, choose **Get feedback → Import replies**. Editorialist shows each reply before it's added to its scene. Writing Studio also saves linked Word replies and your responses in the book’s review file. This includes drafts as you type in Editorialist.

### Ask an AI editor

1. Choose **Get feedback → Ask AI editor**. Check the notes you want to share and write your question.
2. Leave **Quoted passages only** selected to share just those excerpts with your notes. Choose **Include full selected scenes** if the editor needs more context.
3. Choose **Preview AI request**. Check the text, model and estimated price. Your provider may charge more than the estimate, especially for longer answers or additional reasoning. Choose **Send to AI editor** to send the previewed request.
4. Choose the replies to keep and select **Import into Editorialist**. Editorialist creates a new Editorialism for the selected replies. Studio also saves them in the book’s review file with the original notes. The marks stay open. If Studio cannot save the conversation link, open the Editorialism at the path in the notice before trying again.

### Continue the conversation

Open a note’s conversation to read earlier replies. Use **Reply in Word** for a human editor or **Follow up with AI** for an AI editor. Check the next export or request before sharing it.

## In a narrow pane

- The scene details move behind the **Scene details** button in the bar. Click it to see them. Click the **×**, click anywhere else, or press Escape to put them away.
- In a very narrow pane, the wheel and contents move into a strip above the text. Click **Timeline** on the strip to open them, and **Close** to put them away.

## Chapters

Writing Studio shows the chapters you set for the book. They come from the **Chapter** property on your scenes, or from folders, as you choose in **Settings → Advanced → Chapter source**. See [Settings → Advanced](Settings-Advanced#chapters--scene-notes).
