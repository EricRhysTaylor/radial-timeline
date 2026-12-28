Inquiry analyzes manuscript and worldbuilding material across a book or saga. Ask structured questions, review evidence and scene citations, and save findings as briefings.

<p align="center"><img src="images/inquiry-odyssey.webp" alt="The Inquiry view on The Odyssey: the glyph with its three zones, the minimap of scene pages across the top, and the corpus strip of page icons on the right" width="600"></p>
<p align="center"><sub>Inquiry view — the glyph, the minimap of scene pages, and the corpus strip (The Odyssey Story Vault)</sub></p>

<a name="overview"></a>
## Overview

Choose **Quick Tour** from the pane’s three dots, or search the command palette for **Inquiry Quick Tour** with this pane active. Follow the arrows to check your book, material, engine, lenses, questions and findings. The tour never asks a question or starts an AI run.

Inquiry sends your selected manuscript material to your configured cloud provider or Local LLM endpoint and asks structured questions organized into three narrative zones. The AI returns findings with headlines, recommended actions, evidence quotes, and scene citations that are visualized in the Inquiry glyph.

**Commands**:
*   `Inquiry open` — Opens the Inquiry view

**Settings**: [Inquiry settings](Settings-Inquiry)

Inquiry opens whether or not AI is turned on. With AI off you can still read every saved session and briefing, including the ones in the [Story Vaults](Sample-Vault). To run a new question, turn on **Settings → AI → Enable AI features** and set up a provider.

---

## Key Concepts

### Zones

Inquiry organizes questions into three narrative zones that correspond to the structural arc of your story:

| Zone | Focus | Examples |
| :--- | :--- | :--- |
| **Setup** | Foundations and introductions | Character introductions, world-building, initial stakes |
| **Pressure** | Escalation and conflict | Rising tension, subplot intersections, pacing |
| **Payoff** | Resolution and conclusion | Loose ends, thematic resonance, climactic impact |

### Lenses

Each Inquiry run produces two complementary analyses:

*   **Flow** — Evaluates narrative momentum: pacing, tension arcs, scene-to-scene energy, and structural rhythm.
*   **Depth** — Evaluates thematic substance: character development, motif recurrence, emotional resonance, and subtext.

The Inquiry glyph visualizes both scores as concentric rings, giving you a snapshot of your story's structural health.

### Scope

*   **Book** — Analyzes scenes within the active book folder (single manuscript).
*   **Saga (Σ)** — Analyzes the book profiles included in Inquiry sources for series continuity checks.

<a name="book-menu"></a>
### Choosing the book

The book button in Inquiry's title bar shows what Inquiry reads. Click it to choose:

*   **Auto · Follow Radial Timeline** — Inquiry reads the book that is active in Radial Timeline. Change the book on the timeline, and Inquiry follows. The button reads **Auto ·** and the book's name.
*   **A book** — Inquiry stays on that book, whatever the timeline shows. The button reads the book's name.
*   **Saga** — Inquiry stays on Saga scope. **Saga** is in the menu when you have more than one book.

In a narrow tab the button shows the book's number in place of its name, such as **Book B1**.

<p align="center"><img src="images/release-8-8-inquiry-desktop.webp" alt="Pride and Prejudice in Inquiry, dark theme: the title bar reads Inquiry, Flow, the book button Book B1, Local qwen3-4b and Briefing, and the Bingley Arrives finding sits between the braces" width="640"></p>
<p align="center"><sub>The book button in the title bar, here on Book B1</sub></p>

---

<a name="inquiry-glyph"></a>
## The Inquiry Glyph

The visual interface centers on a radial glyph:

*   **Flow ring** (outer) — Represents narrative momentum score (0–1).
*   **Depth ring** (inner) — Represents thematic depth score (0–1).
*   **Zone segments** — Three segments (Setup, Pressure, Payoff) around the glyph show per-zone health.
*   **Minimap** — Scene citations from findings are highlighted, showing where issues cluster in your manuscript.

Click zone segments or findings to drill into specific analysis results.

<a name="minimap"></a>
### Minimap

The Minimap gives you a compact view of where findings land in the scanned corpus. It draws each scene as a small page, the same page icon the [corpus strip](#corpus-pages) uses, and helps you see clustering, sparse coverage, and the relationship between current findings and the underlying manuscript.

Use the Minimap to:

*   spot where issues concentrate
*   jump from a finding back to source material
*   compare the currently scanned corpus against the active result

---

<a name="corpus-manager"></a>
## Corpus Manager

Corpus Manager is the in-view scope manager for Inquiry. It lets you control which material participates in the current run and apply corpus overrides without leaving the view.

Use Corpus Manager to:

*   apply in-view corpus overrides
*   narrow the active material before you ask one question or every question

To switch between a book and **Saga**, use the [book button](#book-menu) in the title bar.

Any Corpus Manager overrides applied in the view affect the current Inquiry session, including [Ask every question](#ask-every-question).

<a name="corpus-pages"></a>
### Reading the corpus

The corpus strip draws every note in the corpus as a page. In a wide pane it stands beside the glyph, and in a tall pane it lies under it. One look tells you how each scene is sent, how far along it is, and how much material it holds.

<p align="center"><img src="images/inquiry-corpus-pages.webp" alt="The Odyssey's corpus strip beside its legend: green filled pages for full scenes, three faded red pages for excluded scenes, and six blue outlined pages with a red corner X for summary scenes with thin summaries" width="440"></p>
<p align="center"><sub>The corpus strip and its legend. Hover the asterisk (*) above the strip to open the legend.</sub></p>

| What you see | What it means |
| :--- | :--- |
| **Fill and color** | The material mode. **Full** is a filled green page, **Summary** an outlined blue page, **Exclude** a faded red page. |
| **Outline** | The scene's status. **Complete** is solid, **Working** dotted, **Todo** dashed, **Overdue** red. |
| **Text lines** | How much material the note holds: three lines for **Substantive**, two for **Medium**, one for **Sketchy**, a blank page for **Empty**. The tiers follow your [CC thresholds](#corpus-content-cc-thresholds). |
| **Corner X** | Low substance: the scene's material is Sketchy or Empty. In Summary mode it measures the `Summary`, so a scene with a short summary shows the X even when its prose is long. |
| **Accent outline and filled corner fold** | A target scene. Inquiry treats target scenes as the main subject of the question. |

**Click keys**

*   **Click** a page to cycle its mode for this session: Full → Exclude → Summary.
*   **Shift + Click** toggles targeting.
*   **Right-click** opens the page's menu.

The legend also explains the question states on the glyph: ready to run, a saved result, stale (the corpus changed since that run), and a failed run.

---

<a name="ai-engine-popover"></a>
## AI Engine Popover

The AI Engine Popover shows the current Inquiry engine context for the active run.

Use it to check:

*   which AI engine is currently resolved
*   readiness and run constraints
*   request-size and corpus context
*   whether you need to open **Settings → AI** before running

Inquiry works with all supported AI providers, including Anthropic, OpenAI, Gemini, and Local LLM configurations.

---

<a name="running-an-inquiry"></a>
## Running an Inquiry

### Single Question

1.  Open the Inquiry view (`Open Inquiry` command or click the Inquiry ribbon icon).
2.  Check the book button in the title bar. Click it to choose another book or **Saga**. See [Choosing the book](#book-menu).
3.  Hover a **question** inside the desired zone (Setup, Pressure, or Payoff) to preview the prompt and payload details, including the token estimate.
4.  Click the question's **number badge** to run that single question against your selected AI provider.
5.  Review findings in the results panel — each finding includes a headline, supporting bullets, a recommended action, and scene citations.

<a name="omnibus"></a>
<a name="ask-every-question"></a>
### Ask every question

Click **Ask all** in the Inquiry title bar, or run the **Inquiry ask all questions** command. A card opens below the glyph. Review the estimated cost. The button shows how many questions still need answers, for example **Ask 3 questions**. Click it to begin.

<p align="center"><img src="images/inquiry-ask-every-question.png" alt="The Inquiry glyph with the Ask every question card below it: Setup, question 2 of 26, Foreshadowing Gaps, the full question, the last answer's cited scenes, the countdown, and the Stop run, Skip this question and Start now buttons" width="600"></p>

The run asks Setup, then Pressure, then Payoff. Each question runs as if you clicked it on the glyph: its dot pulses and the minimap fills while it runs. The card shows the full question.

*   **Between questions:** the minimap lights the scenes the last answer cited. The next question starts after a short countdown. Click **Start now** to go on at once. The countdown pauses while your pointer is over the card or the findings.
*   **Current answers:** a question whose saved answer still matches your book and engine is skipped.
*   **Skip this question** moves on to the next one.
*   **Stop run** closes the request in progress. Answers already saved stay saved. Click **Resume** to ask the rest.
*   **If a question fails:** the card gives the reason in one line. The AI engine menu in the title bar explains it in full. Click the log button on the card to open that question's Inquiry log. Then click **Try again** or **Skip this question**.
*   **Cost:** with Claude or OpenAI, the first question stores your book in the provider's cache. Each question after it reads the book from there, at a fraction of the price. If a question pays full price for the book again, the run stops before the next one. Gemini gets the whole book with every question, so a run costs more; the card shows the estimate before you start. A Local model is free.
*   **Pending Edits:** the run doesn't write them into your scenes, even with **Auto-populate Pending Edits** on. Write an answer's notes from **Recent Inquiry Sessions**.
*   **At the end:** an index note links every brief from the run. Click **Open index note** to read it. Click a question on the glyph to read its findings.

Any Corpus Manager overrides set in the Inquiry view apply to the run. Otherwise the run uses the corpus set in Inquiry settings.

---

<a name="corpus-material-modes"></a>
## Corpus & Material Modes

Inquiry builds a "corpus" from your manuscript files before sending them to the AI. You can control what each YAML class contributes:

| Material Mode | What Is Sent | Best For |
| :--- | :--- | :--- |
| **Full** | Note prose after frontmatter, comments, and imported editorial review blocks are removed | Scenes you want deep analysis on |
| **Summary** | `Summary` field only | Lower token usage while preserving high-level context |
| **Exclude** | Nothing; the note is left out | Reference notes, worldbuilding docs you want to skip |

Configure per-class material modes in [Inquiry sources](Settings-Inquiry#sources).

Inquiry uses the selected notes and their chosen story fields. A selected note needs readable material in its chosen mode; a missing note, missing Summary, or empty body prompts you to resolve the selection before running.

### Corpus Content (CC) Thresholds

The Corpus system classifies notes by word count to help you spot thin content:

| Tier | Default Range |
| :--- | :--- |
| Empty | ≤ 10 words |
| Sketchy | 11–299 words |
| Medium | 300–999 words |
| Substantive | ≥ 1,000 words |

Notes that remain Empty or Sketchy are marked automatically in the Corpus view. Adjust thresholds in [Corpus (CC)](Settings-Inquiry#corpus).

---

## Findings

Each Inquiry result contains **findings** — specific observations the AI identified:

| Finding Kind | Description |
| :--- | :--- |
| **Loose end** | An element introduced but never resolved |
| **Continuity** | A consistency issue between scenes |
| **Escalation** | A tension or stakes progression issue |
| **Conflict** | A structural or thematic conflict |
| **Unclear** | An ambiguous element needing clarification |
| **Strength** | Something that is working well |
| **Thread / Arc / Payoff / Structure** | Thread tracking, character arcs, payoff delivery, and structural observations |

Each finding includes:
*   **Headline** and supporting bullets
*   **Recommended action**
*   **Evidence quote** from the source material
*   **Scene citations** linking back to specific notes

---

<a name="briefing-manager"></a>
## Briefing Manager

Briefing Manager is the Inquiry popover for recent briefing sessions and related actions.

Use Briefing Manager to:

*   reopen recent Inquiry sessions
*   clear or reset corpus-related state
*   purge Inquiry-generated action notes when needed
*   review saved briefing history tied to the current view context

<a name="briefings"></a>
## Briefings

Inquiry can save results as markdown briefings for later review. Briefings are stored in `Radial Timeline/Inquiry/Briefing`.

<a name="briefing-articles"></a>
## Briefing Articles

Inquiry can also produce **Briefing Articles** — HTML-formatted presentation output for reading or sharing in a more polished layout than the markdown briefing.

To read a Briefing Article while you work, choose **Open beside Inquiry** in the article's header. The article moves into a side panel next to Inquiry and stays on that briefing as you explore other sessions; **Open full briefing** brings it back to the full-size view.

---

<a name="action-notes"></a>
## Action Notes

Inquiry can write findings directly into your scene frontmatter:

*   **Enable**: Toggle **Auto-populate Pending Edits** in [Inquiry settings](Settings-Inquiry).
*   **Target field**: Findings are appended to the `Pending Edits` YAML field.
*   **Ask every question**: a run of every question doesn't write them. To add an answer's notes, write them from **Recent Inquiry Sessions**, as you would with auto-populate off.
*   **Purge**: Use the purge function in the Inquiry view to remove all Inquiry-generated action notes from scenes.

---

<a name="prompts"></a>
## Prompts

Each zone ships with built-in questions, and you can add your own. Every question gets both a Flow score (outer ring) and a Depth score (inner ring). Choose **Standard** or **Focused** in a question’s menu to select its prompt form. Question counts, custom questions, and ordering are set in [Inquiry prompts](Settings-Inquiry#prompts).

---

<a name="scan-folders-and-class-scope"></a>
## Sources & Material Rules

Inquiry reads the books, YAML classes, and supporting folders you choose, with **Default**, **Light**, and **Deep** presets for the trade-off between depth and token use. Configure them in [Inquiry sources](Settings-Inquiry#sources).

---

## Tips

*   Start with **Book** scope and a single question.
*   Use **Summary** material mode for large manuscripts to reduce token usage while maintaining context.
*   Review the **token estimate** indicator before running — amber and red tiers indicate high token consumption.
*   Combine Inquiry findings with [AI Pulse Triplet Analysis](AI-Pulse-Analysis) for both macro and micro-level feedback.
*   Inquiry works best when you calibrate scope, corpus, and prompt count before running larger passes.

---

## Troubleshooting

When Inquiry is missing something it needs, it shows a **Set up Inquiry** card with the next step. For example, with no AI model set up, the card reads **Connect an AI model** and has an **Open AI settings** button.

If the Inquiry view looks disabled or won't run, work down this list:

*   **No book selected yet.** Inquiry scopes to the active book, so opening it in a fresh vault — before the plugin knows where your manuscript lives — leaves it with nothing to scan. Step 1 is always: point the plugin at your book in **Settings → Core → Books** (Book Manager). In a downloaded [Story Vault](Sample-Vault), skip the settings trip entirely: open the **Welcome screen** and click **Open the sample vault** — it detects the packaged book and drops you straight into the timeline.
*   **AI toggle.** Inquiry opens with AI off, and saved sessions stay readable. To run a new question, turn on **Settings → AI → Enable AI features**.
*   **Provider setup.** Add a cloud provider key or configure and validate a **Local LLM** under **Settings → AI** to run new inquiries. Saved briefings and session history remain browsable while you set up a provider, including in the [Story Vaults](Sample-Vault).
*   **The selected model can't run Inquiry.** A cloud model needs structured output and a large context. Open the [AI Engine popover](#ai-engine-popover) and check the readiness strip; if it shows blocked, it names the reason. Every Local model may try Inquiry. A small one may fail to write the JSON Inquiry needs, or run out of room for its answer. The run then stops and says why.
*   **Empty corpus.** If the scanned corpus finds no scenes, check [Sources & Material Rules](#scan-folders-and-class-scope) and the Corpus Manager — the scan folder must contain your scene notes, and the class scope must include them.
*   **Ask every question stopped itself after a question.** That question sent your book at full price instead of reading it from the provider's cache, so the run stopped before the next one. The card names the question. Answers already saved stay saved. Wait a minute and click **Resume**: the first question writes a new cache. If it stops again, ask the questions one at a time. See [Ask every question](#ask-every-question).
