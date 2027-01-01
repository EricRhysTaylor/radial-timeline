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

### When to use Manuscript import

**Manuscript import** is the older window. Use it to change where scenes split, get help from AI, review the cast, or make character and place notes. Click **Open Manuscript import** on the new screen, or run **Radial Timeline: Manuscript import** from the Command Palette. See [Manuscript import](#manuscript-import) below.

## Manuscript import

Manuscript import shows your draft in three steps: **Prepare**, **Confirm scenes**, then a review of the notes before they are made. On **Confirm scenes**, keep a chapter together by leaving it without breaks. Add a break where you want another note to begin.

Every chapter comes in, also when several share a name, such as two chapters called *Jo*. If one file holds your whole book, **Confirm scenes** shows **Check this text** above the chapters when there is something to check. It works as on the new screen: turn off what isn't part of your book. Do this before you ask for AI help, because only the text that is turned on is sent.

### Sources

* **Scrivener export:** export one text or Markdown file per scene using **File → Export → Files**. Preserve the binder hierarchy and enable numbered filenames. Export **Outliner Contents as CSV** with Title, Synopsis, and the metadata columns you want to carry, covering the same manuscript selection. Put the CSV beside the exported files or in their parent folder, then copy the export into your vault. Raw `.scriv` projects and RTF exports are not supported.
* **Word document:** use one `.docx` for the manuscript. Heading 1–3 and Title styles supply its chapter structure. Combine per-scene Word files before importing.
* **One big file:** use a text, Markdown, or HTML manuscript. Its divisions and scene markers supply the starting structure. Convert PDFs before importing.

Onboarding detects the source type; you can override it during **Prepare**.

### Find and check a Scrivener export

Choose a suggested export or select its folder yourself. Suggestions are local, read-only checks for potential manuscripts, not proof that an export is complete.

When a CSV is supplied, **its row order determines narrative order**, even if filename numbering differs. Rows match scene files by document title. Without a CSV, numbered filenames supply the order.

Missing scene files, duplicate-title ambiguity, and scene files absent from the supplied outline appear in the export review. Inspect the scene and outline lists, correct the export in Scrivener, and choose **Recheck export**. When the review offers **Continue anyway**, you can proceed with the available material after reading the reported problems. Without a CSV, scene-only import is supported with a warning. Some unmatched outline rows may be folders or empty placeholders; check them against the binder. A Word Count column can help identify missing prose documents, but it is not required metadata to manage.

### With or without AI

**Structure only — no AI** is the default. No model or API key is required, and onboarding makes no AI requests in this mode. It uses document structure and scene markers, carries exported synopses and metadata, and leaves missing synopses for you to write.

Choose **AI assisted** explicitly if you want AI splitting or generated summaries. Configure an available provider under [Settings → AI](Settings-AI) before using that mode.

#### Cloud or Local AI for a Single File

With **AI assisted** selected, choose a validated **Local model** or your configured cloud provider under **Run AI with**. The review panel shows the model and estimated cost or **Local model**.

On **Confirm scenes**, use **Suggest scene breaks with AI** beside the chapter list if you want help splitting unmarked chapters. Review or adjust the breaks, then choose **Read scenes with AI** to draft scene notes. You can skip suggestions and read the scenes as shown.

<img src="images/release-7-5-onboarding-cloud.png" alt="Cloud AI onboarding of a large single-file manuscript, showing Claude Opus 5.5, an estimate, and chapter review" width="440">

### Review and apply

1. **Prepare:** choose the source type and import mode, check export readiness, and confirm how narrative order is determined.
2. **Confirm scenes:** review boundaries and titles, choose the book's Publish Stage, and map exported metadata. The mapping table proposes fields and shows example values. Map a column to a Radial Timeline property, keep it as a custom field, or ignore it. For a column representing a subplot, choose **Mark scenes with this subplot (column name)**. When the boundaries are ready, click **Read scenes with AI** or, for a structure-only import, **Continue**.
3. **Review and apply:** inspect the proposed scene notes before approving their creation. Onboarding writes a separate `<Book> RT` folder and registers the imported book.

Metadata mappings are applied once when the imported notes are created. They do not change the [Settings key remapper](Settings-Advanced), and you do not repeat them every time the plugin runs. ACT folders determine acts when present; otherwise the import allocates acts by position. Review the proposed acts and subplots before applying.

**Scene markers:** a separator such as `***`, `---`, `⁂`, or a heading on its own line can force a scene break. Review the resulting boundaries before applying.

### Review cast

Review cast is available for AI-assisted single-file and Word imports. Scrivener exports skip this step.

When the scene preview contains at least two eligible character names, open **Review cast** above the proposed scenes. Select a character to see their scenes and the proposed `Character` links. A title difference such as Darcy and Mr. Darcy opens the review automatically. Each scene starts with **Keep separate**.

- **Merge into Mr. Darcy** uses `[[Mr. Darcy]]`.
- **Alias of Mr. Darcy** uses `[[Mr. Darcy|Darcy]]` so readers see Darcy. If every occurrence uses this alias for the same person and no sibling Darcy note exists, a newly created character bio also lists Darcy under `aliases`.

When the same name appears in several scenes, choose a merge or alias under **All scenes**. Uncheck any scene to keep its original name. The included count and links update immediately. **Choose per scene** keeps the staged choices and lets you adjust them individually. **Keep all separate** clears the choices for this name. Review the links before Apply writes the new book. Existing aliases and folder links stay in place. You can still review the other names in the same scene.

Both choices count the character once per scene. When two names in one scene point to the same person, the first entry keeps its position and label. Check the preview before applying. Your manuscript text and existing bios stay unchanged.

For an existing book, open **Cast audit** from the command palette. Choose two characters to compare their linked notes, books, aliases and possible YAML links. This read-only preview uses the active book’s scene properties. It makes no AI requests and never merges files.

You can close and resume a review while Obsidian remains open. Restarting Obsidian clears the in-memory review session.

The imported notes use the [scene properties](YAML-Frontmatter) that drive the timeline. Review dates and durations for Chronologue and add beat notes for Gossamer. To explore a finished example first, open the [Pride & Prejudice sample vault](Sample-Vault).
