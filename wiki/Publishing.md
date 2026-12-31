Radial Timeline publishes a Radial Timeline book, a folder of Markdown notes, or a standalone Markdown file as Markdown, Word, or PDF. Folders and single files can become documents without timeline scene properties: review their contents and order, supply a title and author, and save the selection for reuse. See [Manuscript export](Manuscript-Export) for source selection, reader presets, PDF proofs, and delivery review.

For PDF, choose a layout defining fonts, headers, chapter openers, and part dividers. Pandoc and LaTeX typeset the assembled document. Word requires Pandoc; Markdown needs neither tool.

**Pandoc-based PDF export ships with the plugin**, along with six bundled PDF layouts: four for novels, plus Screenplay and Podcast Script.

> [!NOTE]
> **Prerequisites**: Pandoc installed (all Pandoc-based exports, including Word), plus LaTeX for PDF output. See below for the two-installer setup, and [Manuscript export](Manuscript-Export#exporting-a-manuscript) for the export workflow and checks.

---

<p align="center"><img src="images/release-7-5-document-proof.png" alt="Actual PDF proof of A Study in Scarlet, with page navigation and the rendered Professional layout" width="720"></p>
<p align="center"><sub>The PDF proof in the export panel: <i>A Study in Scarlet</i> in the Professional layout</sub></p>

## Installing Pandoc and LaTeX

[![Watch: Set up Word and PDF export (1:20)](https://i.ytimg.com/vi/t6O4ZYjJ5J8/maxresdefault.jpg)](https://radialtimeline.com/go/wiki-pandoc-setup-section)

Install Pandoc and a LaTeX distribution:

**macOS**
1. **Pandoc** — download the macOS `.pkg` installer from [pandoc.org/installing](https://pandoc.org/installing.html) and run it.
2. **LaTeX** — download **MacTeX** from [mactex.org](https://www.tug.org/mactex/) and run it. (Full MacTeX is large, ~5 GB; the ~100 MB **BasicTeX** package from the same page also works for exporting.)
3. In Obsidian: **Settings → Publish → Export tools → Paths → Auto locate**. It checks common installation locations and updates the saved paths.

**Windows**
1. **Pandoc** — the Windows installer from [pandoc.org/installing](https://pandoc.org/installing.html).
2. **LaTeX** — [MiKTeX](https://miktex.org/download) (lets LaTeX fetch what it needs on first export).
3. **Settings → Publish → Export tools → Paths → Auto locate**.

For Word (DOCX), install Pandoc and use **Auto locate** to configure its path.

*Alternative for terminal users:* Homebrew on macOS also works — `brew install pandoc` and `brew install --cask mactex-no-gui` — as does the standalone Pandoc binary in `~/.local/bin`. Auto locate probes all of these locations.

---

## Template Catalog

Open **Settings → Publish → PDF styles**. Check the active book at the top. Choose a novel style to compare sample spreads, paper size, type and spacing. When there are additional designs or imported templates, open **Library** to select one. Your selected style appears beside the bundled styles.

<p align="center"><img src="images/publishing-styles.png" alt="Professional selected in PDF styles with a sample opening spread and scene heading choices" width="720"></p>

Choose **PDF** to start an export for the active book with the selected style. **Word** and **Markdown** start an export in those formats. If a setup check fails, follow its link to the setting that needs attention. **Export manuscript** reopens the export panel with your saved choices, including a folder or file source.

The sample pages illustrate the style. Use the **PDF proof** in the export panel to check your own text and page breaks.

### Novel templates

| Template | Structure | Best for |
|---|---|---|
| **Basic** | Standard double-spaced submission format | Sending to agents / editors |
| **Standard** | Book-style with contemporary serif body, running headers, chapter openers | A finished book look with simple chapters |
| **Professional** | Literary book style with refined typography | Polished prose fiction |
| **Signature** | Full book structure — **Parts**, chapters, part epigraphs, ornament scene breaks | Novels with parts and chapters |

Narrative Mode shows **C** and **P** placards at author-placed `Chapter:` and `Part:` markers. The selected PDF layout determines how those markers print. See [Chapter and Part Placards](Narrative-Mode#chapter-and-part-placards).

<p align="center"><img src="images/feature-parts-chapters.png" alt="Chapter and part placards around the Narrative Mode perimeter" width="560"></p>
<p align="center"><sub>Narrative Mode perimeter markers — chapter starts, part boundaries, and combined Part/Chapter breaks</sub></p>

PDF layouts use the fonts listed below. Installing PDF styles copies bundled fonts into `Radial Timeline/Pandoc/fonts/`; Basic uses system Arial.

| Template | Font |
|---|---|
| **Basic** | Arial (system font) |
| **Standard** | Source Serif 4 |
| **Professional** | Sorts Mill Goudy |
| **Signature** | Latin Modern Roman |

### Other formats

| Template | Format |
|---|---|
| **Screenplay** | Industry-standard screenplay |
| **Podcast Script** | Audio script with structured cues |

---

## Installing a Template

1. Open **Settings → Publish → PDF styles** and choose a template. Open **Library** for additional layouts.
2. Choose **Install** if the template is missing.
3. The plugin copies the template into `Radial Timeline/Pandoc/` and installs bundled fonts in `Radial Timeline/Pandoc/fonts/`.

Only installed templates can be used for export. The export panel and **Settings → Publish** use the same template rules. If the saved layout isn't available in a vault, the export uses **Basic** instead.

## Book Details and Matter Pages

**Settings → Publish → Book details** shows the book name from **Books** in the heading and beside **Description**. Check that name before you type. Opening the same book on another computer leaves the published description alone. Update Radial Timeline on each computer before editing there.

Open **Settings → Publish → Export tools**. In the **Templates and starter notes** row, click **Set up this book**. It finds Pandoc and LaTeX and installs the bundled PDF layouts and fonts in the vault. Then it asks whether to add starter notes: choose **Create starter notes** to add a Book Details note and sample pages.

Fill in Book Details to generate title, copyright, dedication, epigraph, acknowledgments, author note, about the author, and other works pages directly.

In **Publish → Book pages**, choose **Choose pages…** to leave a generated page out of this book. Check it again to restore it. The text in **Book details** stays intact. A custom note with the same role takes precedence while enabled. Turn it off to let the generated page appear if selected. Word always opens with its own title page. Edit the contact block under **Book details → Word title page**.

### Your book's public name

The **Title** in **Settings → Publish → Book details** is your book's public name. It goes on the title page, on your exports and on Radial Timeline Community. Until you type one, the website shows the book's name from **Settings → Core → Books**.

Under **Title**, a line says what Radial Timeline Community shows for the book, with **Open on Community**. If the website shows another name, choose **Send “…”** to give it this Title.

The **Description** below it shows on the book's Radial Timeline Community page. Click away from the box to save it.

A book with a **Public label** from before 9.0.0 and no Title shows the label once as a row, while your vault is connected to Radial Timeline Community: **Use as Title** makes it the book's Title. Until then, the website shows the label.

A book with an old Public label and a different Title keeps the name Radial Timeline Community shows now, until you click **Use as Title** or send the Title. **Use as Title** asks first, then replaces the Title with the label. The old Title isn't kept. **Send “…”** sends the Title to the website, and the label goes away. If the website doesn't list the book yet, it waits until you choose. A Title with a link in it can't be sent until you take the link out. If the website already shows the Title, the label isn't used.

On Radial Timeline Community, **My Books** shows the Title read-only. **Open in Radial Timeline** opens this place in your vault.

Drag pages into order within each group, use the arrow buttons, or focus a row and press **Option/Alt + Up or Down**. If a copyright page uses the book’s rights details, fill in the year under **Book details → Publication details** before exporting that page.

Use a standalone LaTeX matter note for a custom page body.

```yaml
---
Class: Frontmatter
BodyMode: latex
---
```

Example body:

```latex
\begin{center}
\vspace*{0.32\textheight}
\begin{minipage}{0.72\textwidth}
\itshape This optional front matter page is rendered as raw LaTeX.

\vspace{0.8em}
\raggedleft\normalfont --- Attribution
\end{minipage}
\vfill
\end{center}
\newpage
```

Inline LaTeX pages use the content in their matter notes.

Set up this book refreshes exact retired starter examples while preserving edited author files. If a matter note no longer matches the old bundled starter content, Radial Timeline treats it as author-owned.

## Designing a PDF style

1. Under **PDF styles**, choose **Customize a copy** to start with the selected novel layout. Or choose **Design your own…** and pick a starting style.
2. Name your design. Select **Page** for paper and margins or **Body** for type and spacing. The other sections control headers, folios, parts, chapters, scenes and epigraphs. Reset a section to undo changes there.
3. Use the page sketch to compare proportions. **View LaTeX** shows the generated template. **Save style** creates a separate design and leaves the bundled style intact.
4. Reopen a saved design using the style selector or **Library**, then choose **Edit style**. **Update style** changes that design. Check the PDF proof before exporting.

<p align="center"><img src="images/publishing-wizard.png" alt="Design wizard showing a page sketch, paper sizes and margin options for a copy of Professional" width="720"></p>

## The `Chapter:` Field

The `Chapter:` YAML frontmatter field is how you tell the exporter "this is where a new chapter starts."

Add it to the first scene note that belongs to each chapter:

```yaml
---
Class: Scene
Chapter: The Homecoming
---
```

Key behaviors:

- **Scene notes only.** Publishing reads `Chapter:` from exported scene notes.
- **First occurrence wins.** If five scenes share `Chapter: The Homecoming`, only the first one starts the chapter — the rest flow inside it.
- **Case-insensitive.** `Chapter`, `chapter`, `CHAPTER` all work.
- **Numbering is automatic.** You provide the title; the exporter supplies the number (`Chapter 1`, `Chapter 2`, …).

Mark the first scene of each chapter.

You can add or clear chapter markers from the scene right-click menu in Narrative mode, or edit the `Chapter:` field directly in the scene note.

**Chapters from folders.** If your scenes already sit in one folder per chapter, you can use those folders instead. Choose the folder level in **Settings → Advanced → Chapter source**, and each folder becomes a chapter named after it. See [Settings → Advanced](Settings-Advanced#chapters--scene-notes).

---

## The `Part:` Field

Parts work exactly like chapters: a scene note carries a `Part:` field, and that scene opens the part.

```yaml
---
Class: Scene
Part: true            # numeral only — prints "I"
---
```

```yaml
---
Class: Scene
Part: The Crossing    # numeral and title
---
```

Set `Part: true` when you want the numeral alone, which is what most books do. Give it a string when the part has a name.

Key behaviors:

- **Scene notes only**, same as `Chapter:`.
- **Numbering is automatic and sequential.** The first marked scene is Part I, the second Part II, and so on.
- **Case-insensitive.** `Part`, `part`, `PART` all work.
- **Clear a part** from the right-click menu to remove its marker.

Mark the first scene of each part. Scenes before the first marker can form a prologue.

**Ordering**: Part → Chapter → Scene. A scene can open both a part and a chapter.

Add or clear part markers from the scene right-click menu in Narrative mode (**Set part…**), or edit the field directly in the scene note.

> `Act:` places a scene in a timeline act; `Part:` starts a publishing part. Choose each structure to suit your book.

**Signature** prints Part divider pages. Check the Part preview card for the behavior of a custom layout.

---

## Part Epigraphs

A Part page can carry a quote and an attribution. Set them in the active book’s layout options.

**Settings → Publish → PDF styles → (your layout) → Part epigraphs (optional)**

Entries pair with markers **by position**: the first entry prints on Part I, the second on Part II, and so on.

Because the pairing is positional, the two sides have to agree. The export checks report both directions:

- **Fewer epigraphs than marked parts** — some parts will print without one.
- **More epigraphs than marked parts** — add the intended Part markers or remove surplus epigraph entries.

Both appear on the PART preview card in the Publish panel and in the export checks before you generate a PDF.

---

## Setting Up Signature

Signature is the most structured bundled template. It produces a book-style manuscript with:

- **Part openers** on their own page (with Roman numerals: I, II, III)
- **Optional part epigraphs** — a quote + attribution printed after each Part page
- **Numbered chapter openers** from your `Chapter:` fields
- **Ornament scene breaks** — scenes within each chapter flow as prose separated by a centered ornament

Here's the full setup, step by step.

### Step 1 — Install Signature

**Settings → Publish → PDF styles → Signature → Install**

The template file writes to `Radial Timeline/Pandoc/rt_modern_classic.tex` in your vault.

### Step 2 — Mark your parts

Add a `Part:` marker to the scene that opens each part, from the scene right-click menu in Narrative mode (**Set part…**) or in the note. Parts are optional. See [The `Part:` Field](#the-part-field).

### Step 3 — Add part epigraphs (optional)

**Settings → Publish → PDF styles → Signature → Part epigraphs (optional)**. Entries pair with your markers by position; see [Part Epigraphs](#part-epigraphs).

### Step 4 — Add `Chapter:` markers

Add a `Chapter:` value to the first scene of each chapter. See [The `Chapter:` Field](#the-chapter-field).

### Step 5 — Assign Signature to the Novel format

Open the export panel (Command Palette → **Export to PDF, Word, Markdown**). In the template dropdown for Novel, choose **Signature**. The plugin remembers your last selection for next time.

### Step 6 — Export

Command Palette → **Export to PDF, Word, Markdown** → choose your options → **Export**.

The exporter:
1. Walks the timeline in narrative order.
2. Emits a **Part** divider at each `Part:` marker, with the matching epigraph when supplied.
3. Emits a **Chapter** opener every time a new `Chapter:` value appears.
4. Emits scene prose separated by ornaments inside each chapter.
5. Hands the assembled markdown to Pandoc, which produces a PDF.

Output goes to `Radial Timeline/Export/` by default. You can change the destination in **Settings → Advanced → Files & logs → Export folder** — type or pick any folder inside your vault, and the chip beside the field reveals it in Obsidian's file explorer. Because exports are written through the vault, the folder must live inside the vault; to keep exports on an external drive (for example a Google Drive folder), point a sync/symlink at your chosen Export folder, or copy the generated files out after exporting.

### Minimum viable Signature manuscript

The smallest setup that produces a valid Signature PDF:

- Signature **Installed**
- At least one scene (anywhere) with a `Chapter:` value

Add Part markers and epigraphs as your book requires. Pandoc, LaTeX, and the layout’s fonts must also pass export checks.

---

## Scene Opener Heading Options

Templates that have the **Scene opener heading options** capability let you choose how scene titles appear at the start of each scene. Available modes:

- **Scene number** — just the number (`3` or `Scene 3`)
- **Scene number + title** — `3 — Opening Beat` (default)
- **Title only** — `Opening Beat` (no number)

Find this in **Settings → Publish → PDF styles → [template] → Opener scene heading**.

**Signature** separates scenes with ornaments. Use Basic, Standard, or Professional for labeled scene openers.

---

## What Survives Export — the Content Contract

If you're migrating a manuscript that already carries Pandoc/LaTeX markup, this is the exact contract the exporter honors:

**Preserved verbatim (PDF export):**
- Inline LaTeX commands in scene text — `\newpage`, `\vspace{…}`, custom macros. Scene bodies reach Pandoc as written and render as LaTeX.
- Raw LaTeX environments (`\begin{…}…\end{…}`), fenced code blocks, and display math (`$$…$$`) — preserved through export cleanup, including comment, link, and task-marker patterns inside them.

**Always removed:**
- Each note's frontmatter: the `---…---` block at the very top of a scene or matter note. A `---` block later in the scene is your text and goes into the manuscript as written, including scene breaks that hold dialogue such as `Kade: Get down!` (Radial Timeline 8.0.4 and later).
- Editorialist review blocks.

**Removed only when the matching cleanup toggle is on:** `%%comments%%`, `%%query: author queries%%` (and the older `%%ai:` spelling), HTML comments, links (label kept), callouts, block IDs, and (PDF/Word) task-list markers. In a Word export, author queries that are kept become margin comments (see [Manuscript Export](Manuscript-Export#author-queries-as-word-comments)).

**Document metadata:** `title` and `author` always come from your BookMeta note. A YAML metadata block at the top of your old manuscript is *not* forwarded — use **Settings → Publish → Export tools → Advanced Pandoc** instead:
- **Custom Pandoc metadata** — extra `--metadata key: value` pairs for custom/imported templates (`lang`, `subtitle`, or any variable your template reads). The card of an [imported template](Manuscript-Export#import-your-own-latex-template) lists the ones it reads under **Fields to fill**, and links here.
- **Custom LaTeX preamble** — raw LaTeX injected into the PDF preamble after the layout's own setup, so your `\usepackage`/`\newcommand` definitions win. This is the escape hatch for reproducing an existing Pandoc setup exactly.

**Word (DOCX) export** converts the same compiled Markdown via Pandoc using a bundled reference document (standard manuscript format). LaTeX commands are not rendered in DOCX output — they pass through Pandoc's raw-LaTeX handling and are dropped from the Word file, so keep LaTeX-dependent formatting on the PDF path.

---

## Troubleshooting

**Template shows "Not installed" after I clicked Install.** The `.tex` file couldn't be written — check that `Radial Timeline/Pandoc/` exists and is writable.

**Parts don't appear in my Signature export.** Parts emit where a scene carries a `Part:` field. Check that at least one exported scene has one, and that the value is not empty — an empty `Part:` is not a marker. If you are exporting a scene range, check a marked scene falls inside it.

**I set a part but no badge appears on the timeline.** Turn on **Settings → Advanced → Chapters & scene notes → Show part and chapter markers**. The markers are saved either way; that toggle only controls whether the ring displays them.

**I set a chapter and its badge is missing on a long book.** Where chapter badges would overlap, the timeline keeps one. Point at the nearest badge: its tooltip lists every chapter that starts there.

**Chapter numbering is wrong.** The exporter numbers chapters by the order `Chapter:` values appear in the timeline. If a `Chapter:` value appears out of order, renumbering will reflect that. Check narrative order in [Narrative Mode](Narrative-Mode).

**Epigraph fields are greyed out.** Epigraphs are per-book. Make sure you have an **active book** selected before editing them.

**Export checks say a bundled font is missing.** Click **Install fonts** or **Install all** in Settings → Publish. Export checks identify the exact font each layout needs.
