Radial Timeline transforms your manuscript into a live visual map of your story. It works with any Obsidian vault — fresh or existing — by reading and writing scene metadata as note properties (YAML frontmatter) at the top of each note.

You get two workspaces: the **[Radial Timeline View](Radial-Timeline-View)** for scenes, structure, and chronology, and the **[Inquiry View](Inquiry)** for corpus-level analysis. Inquiry, along with Pulse, Gossamer AI analysis, and Summary scene refresh, requires AI to be turned on first — see the optional step below.

<p align="center"><img src="images/welcome.webp" alt="Radial Timeline welcome screen: Explore a finished book, Set Book Project, Import a manuscript, Visit the website" width="640"></p>
<p align="center"><sub>Welcome screen — quick-start guide for new vaults</sub></p>

The Welcome screen offers these starting points:

1.  **Explore a finished book** — add a fully analyzed Story Vault such as [Pride & Prejudice](Sample-Vault) or [The Odyssey](Odyssey-Demo-Vault) to this vault with **Choose a story**. No API key needed to explore it.
2.  **Set Book Project** — choose the manuscript folder that drives the timeline, exports, Inquiry scope, and Book Manager. Use this when starting scene notes yourself, or follow **→ or open Scene Builder** to plan the book first.
3.  **Import a manuscript** — [drop in a Scrivener export, a Word file, or a folder of scenes](Onboard-Existing-Manuscript) and see your book on the timeline before anything is made.
4.  **Visit the website** — [radialtimeline.com](https://radialtimeline.com) for support docs and [Radial Timeline Community](Settings-Community), where you can share your writing journey at your own comfort level.

The Welcome screen shows once in a new vault. Close it and an empty book opens on an empty timeline that says **Your timeline is ready**, with three empty rings waiting for your scenes and subplots. Drag a note or a block of text onto it to add a sketch or scene, or **Open Timetable** to start from an outline. The small **Welcome** link under it, or **Radial Timeline: Welcome screen** in the Command Palette, brings the Welcome screen back.

The timeline always shows at least three rings in Narrative, Progress and Chronologue. Until your book has enough subplots to fill them, the inner rings are empty placeholders; each new subplot takes one.

> [!TIP]
> **Coming from Scrivener, Word, or another tool?** [Import a manuscript](Onboard-Existing-Manuscript) shows your book on the timeline first, so you can set its acts and subplots before the scene notes are made. A Scrivener outline, exported as CSV, sets the order and brings your synopses. Without one, the numbers in the file names set the order. See [Scene Properties (Core + Advanced)](YAML-Frontmatter) for every property.

---

## Setup

Choose a vault layout and stick with it: a single-book vault, a single vault with a dedicated Manuscript folder, or a multi-book vault with one folder per book.

**1. Install and add a book profile.** Install Radial Timeline from Community Plugins, open **Settings → Core → Books**, add a profile, and link its **Source folder** to your manuscript folder.

**2. Bring in scenes.**

A scene note can hold a single scene, a section, or an entire chapter. Organize your manuscript however you write. Each note gets one place on the wheel. For example, [Pride & Prejudice](Sample-Vault) uses one note for each of its 61 chapters. To group several notes into a chapter, [choose a chapter source](Settings-Advanced#chapters--scene-notes).

*   *Fresh vault:* run **Radial Timeline: Scene Builder** to plan sketches or scenes (acts, subplots, optional beats), or run **Radial Timeline: Note create → Scene → Core scene** to start with a single scene.
*   *Existing vault:* your scene notes should use `Class: Scene`. The main scene properties are `Act`, `Synopsis`, and `Subplot`. Chronologue uses `When` and `Duration`; Progress uses `Status` and `Publish Stage`. If your vault uses different property names, enable **Remap frontmatter field keys** under **Settings → Advanced → Schema & manuscript**.

**3. Choose a beat system (optional).** Pick from the built-in systems (**Save the Cat**, **Hero's Journey**, **Classic Dramatic Structure**, plus podcast, video, documentary, romance, and thriller arcs) or build a **Custom** system in [Settings → Core → Story beats system](Settings-Core#story-beats-system). Use **Create beat notes** to generate beat notes, and **Repair beat notes** to realign existing ones after changes.

**4. Enable AI (optional).** New installs ship with AI off. Turn it on under **Settings → AI → Enable AI features** — this is required to run new [Inquiry](Inquiry) questions, [AI Pulse Triplet Analysis](AI-Pulse-Analysis), Gossamer AI analysis, and Summary scene refresh. Inquiry itself opens with AI off, so you can read saved sessions without an API key. Configure a cloud provider key or a [Local LLM](Settings-AI#local-llm), then check model readiness before running analysis.

---

## Daily Workflow

The four modes in the Radial Timeline View — switch with `1`/`2`/`3`/`4` or the navigation cluster:

*   **Progress** (`1`) — writing status and revision-stage tracking
*   **Narrative** (`2`) — manuscript order; drag scenes on the outer ring to reorder
*   **Chronologue** (`3`) — story-world time, duration, and gaps
*   **Gossamer** (`4`) — beat-level scoring across Momentum, Tension, Activity, Interiority

**Day to day:** write scenes, keep `Synopsis` current, update `Status` from Todo → Working → Complete. Use **Timeline search** to find scenes across metadata. See [How to](How-to) for task recipes (reordering, subplots, search).

**When you're ready to share:** run **Radial Timeline: Export to PDF, Word, Markdown** to compile to Markdown, an outline, Word (DOCX), or PDF. Word requires Pandoc; PDF requires [Pandoc](https://pandoc.org/installing.html) and a LaTeX distribution; configure under **Settings → Publish**. See [Publishing](Publishing) for templates and Signature setup.

**Optional next steps:** [AI Pulse Triplet Analysis](AI-Pulse-Analysis) for scene-level editorial feedback, [Inquiry](Inquiry) for corpus-level analysis, [Author Progress Report](Author-Progress-Report) for shareable spoiler-safe progress graphics.

---

> [!IMPORTANT]
> **Protect your work.** Back up your whole vault folder, not just your notes: Radial Timeline keeps your settings and markers outside your scene notes. See [Backups](Backups). Writing on more than one computer? See [Writing on several computers](Writing-On-Several-Computers).
