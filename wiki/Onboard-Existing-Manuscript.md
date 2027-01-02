Bring a finished or half-finished draft into Radial Timeline. You see the whole book as a timeline first, and nothing is made until you click **Import**.

A scene note can hold a single scene, a section, or an entire chapter. Organize your manuscript however you write.

## Drop your book in

Click **Import a manuscript**. You'll find it on the Welcome screen, in the middle of an empty timeline, in **Settings → Core → Books**, in Book Designer, and in the Command Palette.

<p align="center"><img src="images/release-9-7-import.webp" alt="The Import a manuscript screen: an empty timeline that says Drop your book here, beside Choose a file and Choose a folder" width="780"></p>

1. **Drop your book on the empty timeline.** On an iPad, or if you'd rather browse, use **Choose a file** or **Choose a folder**. You can also type a folder that is already in this vault.
2. **Look it over.** Your book appears on the timeline, with its scenes, acts and word count. Click **Play the book** to watch it from first scene to last.
3. **Make your changes** in the panel beside it:
   * Name the book and choose its **Stage**.
   * Choose how many **Acts** it has. **Even length** gives each act about the same number of words, **Even count** the same number of scenes, and **Long middle** makes the first and last act shorter.
   * Open an act to see its scenes. Open a scene to change its title, synopsis, subplots or place in the book, or to start an act or a chapter there.
   * Add subplots.
   * Pick a set of colors for the subplot rings from the strips under the timeline. They are the [color themes](Settings-Core#color-themes), and any you saved yourself. The timeline shows them at once.
4. **Click Import.** Radial Timeline makes a new folder named after your book, such as "Pride and Prejudice Draft RT", with one note for each scene, and opens the book on the timeline. Your manuscript stays as it is.

<p align="center"><img src="images/release-9-7-import-review.webp" alt="Pride and Prejudice in Review your import: 61 scenes on the timeline, with strips of ring colors under it and the book title, acts, subplots and word counts beside it" width="780"></p>

The new book keeps the number of acts and the ring colors you chose. Your other books keep theirs.

### What you can drop

* **A Word file** (`.docx`) with the whole book. Headings and scene separators show where scenes begin.
* **A text, Markdown or HTML file** with the whole book, read the same way.
* **A folder of scenes**, one text or Markdown file for each. Number the file names, such as "01 Arrival", so the order is clear.
* **A Scrivener export.** In Scrivener, choose **File → Export → Files…** as plain text, with numbered files. To bring titles, synopses and your own columns, also choose **File → Export → Outliner Contents as CSV…**. Drop the exported folder and the CSV together. If they are already in your vault, choose the export under **Found in this vault**. **Where each column goes** shows what happens to each column, and you can change it. **How to export from Scrivener** on the drop screen has the same steps.

Scrivener gives its own notes names such as "Dawn Notes" and "Dawn MetaData". A file with a name like that is left out in three cases:

* The folder also holds a text file.
* You drop the outline CSV with it.
* Only one file is left after the "Notes" files, the "MetaData" files and `TOC.md` are set aside. That file is read as the whole book.

The review names each file it leaves out. If one is a scene, take "Notes" or "MetaData" off the end of its file name, then choose the manuscript again. In any other folder, a Markdown file with a name like that is a scene like the rest.

A Scrivener project itself (`.scriv`) needs to be exported first. Save a PDF as a Word or text file.

### Check this text

A file with the whole book can hold text that isn't a scene: a title page, a contents list, or a few lines above the first heading. **Check this text** lists each one with its first words and a switch. Turn off what isn't part of your book. The count beside **Import** shows how many pieces are left out.

### If the import stops

If Obsidian closes partway, open **Import a manuscript** again. **Finish import** writes the scenes that are missing. **Undo import** removes the notes it made, and Obsidian's **Deleted files** setting decides where they go. The folder stays, and so does a note you changed, renamed or moved.

## Review in depth

You can import as soon as you have looked your book over. To check it more closely first, click **Review in depth…**. It opens your draft in [Manuscript Review](Manuscript-Review). There you can:

* split a scene in two, or join two scenes;
* link a nickname to a character, such as Lizzy to Elizabeth Bennet;
* set each scene's date, duration and place.

**Back to import** returns to your book.

After the import, you can set dates, durations, names and places in the same review. Split and join scenes before you import.

## Advanced folder review

Use this to make character and place notes, or to have AI fill in scene details. Click **Advanced folder review** on the first screen and choose a folder in your vault. Give each manuscript its own folder, because every manuscript file in the folder is read.

### A Scrivener export with an outline

The review opens on the outline. Check where each column goes. Under **Your timeline**, turn on **Create a note for each character** or **Create a note for each place** if you want them. Then import. This needs no AI.

If the outline and the files don't line up, **Check this export** lists each problem. Fix it in Scrivener and click **Check again**, or click **Continue anyway**. The order comes from the outline. Without one, it comes from the numbers in the file names.

### A Word file, one big file or a folder of scenes

1. **Prepare.** Keep **Structure only — no AI**, or choose **AI assisted**. AI works on computers only.
2. **Confirm scenes.** Keep a chapter in one note, or add a break where you want another note to begin. A separator such as `***`, `---` or `⁂` on its own line is already a break. For a file with the whole book, **Check this text** lists text that may not be part of it. Turn that text off before you ask for AI help, because only the text that is turned on is sent.
3. Click **Continue**, or **Read scenes with AI**.
4. **Review.** Look through the scene notes. Turn on **Create Character profiles** or **Create Place profiles** to make a note for each one. You see these two when you use AI, or when your files already name characters or places.
5. Click **Apply — write 61 scenes**. The button shows your own number. Radial Timeline makes a new `<Folder> RT` folder and adds the book.

Chapters that share a name, such as two called *Jo*, each get their own note.

### With AI

Turn on **Enable AI features** and choose a model in [Settings → AI](Settings-AI) first. Then **Run AI with** lets you pick your cloud provider or a **Local model**, and shows the estimated cost.

**Suggest scene breaks with AI** helps with long chapters that have no breaks. **Read scenes with AI** drafts each scene's synopsis, characters, places and time.

If the reading stops partway, the scenes it has read are kept:

1. Close the review and open **Import a manuscript** again.
2. Click **Resume review of** your folder.
3. Click **Resume extraction** to read the remaining scenes. Or click **Continue without more AI** to keep the text of every scene and fill in the rest yourself.

The review is kept until you close Obsidian. **Cancel** discards it, and so does choosing another folder.

### Review cast

When your scenes name two or more characters, **Review cast** is at the top of the **Review** step. Use it when one character has two names, such as Darcy and Mr. Darcy. Choose a character to see their scenes. Each scene starts on **Keep separate**.

- **Merge into Mr. Darcy** uses `[[Mr. Darcy]]`.
- **Alias of Mr. Darcy** uses `[[Mr. Darcy|Darcy]]`, so you still see Darcy in the scene's properties.

Under **All scenes**, choose one of these for every scene at once. Then uncheck a scene to keep its original name, or choose **Choose per scene** to set each one.

## After the import

Click **Open Manuscript Review** in the notice, or open [Manuscript Review](Manuscript-Review) any time later. The new notes use the [scene properties](YAML-Frontmatter) that draw the timeline. Add dates and durations for [Chronologue](Chronologue-Mode), and beats for [Gossamer](Gossamer-Mode).

To compare two character notes, run **Cast audit** from the Command Palette. To explore a finished example, open the [Pride & Prejudice sample vault](Sample-Vault).
