<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/master/logo.png">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/master/logo-light.png">
    <!-- Fallback img is the WHITE logo: renderers that ignore <picture> (e.g. the
         community.obsidian.md listing page, which is dark-themed) show this one. -->
    <img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/master/logo.png" alt="Radial Timeline logo" width="360" style="border-radius: 0;">
  </picture>
</p>
<p align="center" style="font-family: sans-serif; font-size: 26px; margin-top: 12px; margin-bottom: 4px;">
  <span style="font-weight: 100; letter-spacing: 10px;">Radial Timeline™</span>
</p>
<p align="center" style="font-family: sans-serif; font-size: 16px; margin-top: 0; margin-bottom: 10px;">
  by Eric Rhys Taylor
</p>

<p align="center">
  <a href="https://github.com/EricRhysTaylor/radial-timeline/stargazers"><img src="https://img.shields.io/github/stars/EricRhysTaylor/radial-timeline?colorA=363a4f&colorB=e0ac00&style=for-the-badge" alt="GitHub star count"></a>
  <a href="https://obsidian.md/plugins?id=radial-timeline"><img src="https://img.shields.io/badge/dynamic/json?url=https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugin-stats.json&query=$.radial-timeline.downloads&label=Downloads&style=for-the-badge&colorA=363a4f&colorB=d53984" alt="Plugin downloads"></a>
  <a href="https://github.com/EricRhysTaylor/radial-timeline/blob/main/LICENSE"><img src="https://img.shields.io/static/v1.svg?style=for-the-badge&label=LICENSE&message=SOURCE-AVAILABLE&colorA=363a4f&colorB=b7bdf8" alt="Source-Available License"></a>
  <a href="https://github.com/EricRhysTaylor/radial-timeline/issues?q=is%3Aissue+is%3Aopen+label%3Aenhancement"><img src="https://img.shields.io/github/issues/EricRhysTaylor/radial-timeline/enhancement?colorA=363a4f&colorB=00bfa5&style=for-the-badge&label=enhancements" alt="Open enhancements on GitHub"></a>
  <a href="https://github.com/EricRhysTaylor/radial-timeline/issues?q=is%3Aclosed+label%3Aenhancement"><img src="https://img.shields.io/github/issues-closed/EricRhysTaylor/radial-timeline/enhancement?colorA=363a4f&colorB=4a90e2&style=for-the-badge&label=closed%20enhancements" alt="Closed enhancements on GitHub"></a>
  <a href="https://github.com/EricRhysTaylor/radial-timeline/issues?q=is%3Aissue+is%3Aopen+label%3Abug"><img src="https://img.shields.io/github/issues/EricRhysTaylor/radial-timeline/bug?colorA=363a4f&colorB=e93147&style=for-the-badge&label=bugs" alt="Open bugs on GitHub"></a>
</p>

*Shell execution and Direct filesystem access are used for Pandoc manuscript publishing. See [Privacy & Security](docs/privacy-and-security.md).*

## Try It

- **[Website](https://community.radialtimeline.com/go/readme-site)** — Radial Timeline and its companion plugin, Editorialist, feature by feature.
- **[Story Vaults](https://community.radialtimeline.com/go/readme-demo)** — *Pride & Prejudice*, *The Odyssey*, and *Sherlock Holmes*: finished books fully mapped in the timeline with saved AI analysis included. Add one from **Settings → Resources**.
- **[Newsletter](https://community.radialtimeline.com/go/readme-newsletter)** — release news and notes from the workshop.
- **[Community](https://community.radialtimeline.com/go/readme-community)** — writers sharing books in progress and answering each other's questions.
- **[The next beta](https://community.radialtimeline.com/go/readme-beta)** — five places for authors to test Radial Timeline Community. Apply any time.

## What It Does

Radial Timeline® arranges your scenes by act, subplot, narrative or chronological order in a striking radial layout—revealing the structure, rhythm, and scope of your story. Each ring represents a subplot; hover interactions surface important details like scene synopsis and AI story pulses. Scenes highlight across subplots to show interrelationships. Multiple view modes present your novel like an X-ray.

| **Before** | **After** |
| --- | --- |
| Scrolling through line after line of spreadsheet tables and files, losing sight of how your B-plot interweaves with the main storyline. | One visual map showing every scene, every subplot, color coded and ordered in context and connected to the big picture. |

Radial Timeline® captures and visualizes four core timelines, letting you see manuscript order, story chronology, writing progress, and revision stage in one connected view.

- **Narrative time**: the sequence you reveal events to readers.
- **Chronological time**: when events happen in your story's world.
- **Author time**: your scene writing progress with target due dates tracking Todo, Working, Complete, and Overdue.
- **Progress stages**: manuscript revision stages from Zero draft through Press-ready.

Each scene note gives you one place on the wheel. Use it for a scene, a section, or an entire chapter. [Group notes into chapters](https://github.com/EricRhysTaylor/radial-timeline/wiki/Settings-Advanced#chapters--scene-notes) using the Chapter property or folders.

New here? Open the three dots in the timeline pane and choose **Quick Tour** to see the mode keys and where to drag a scene.

Already have a draft? Choose **Import a manuscript** and drop in a Word file, a folder of scenes or a Scrivener export. You see the whole book on the timeline first, set its acts and subplots, then import. Each book keeps its own acts and ring colors, and a **Theme** menu changes all the colors at once.

[Import a manuscript, resume a folder review or register existing scene notes](docs/import-a-manuscript.md)


When you import a manuscript with AI, **Review cast** lets you decide which names belong together, such as Darcy and Mr. Darcy.

The mode buttons run in this order: Progress, Narrative, Chronologue, and Gossamer. Narrative and Chronologue keep subplot colors front-and-center so you can compare structure without workflow noise. When you need to see Todo/Working/Overdue status or progress stage colors, switch to Progress Mode, where the combined outer ring is replaced by a single-subplot view and scenes inherit the author-status and progress-stage palette.

In Chronologue, **time references** point from a scene to the dates it mentions, with arrowheads that show which way each date lies; hover a scene's source circle to see every reference at once.

Scenes set in different **[time zones](https://docs.radialtimeline.com/Scene-Time/)** stay in the order they happen. Choose a place under **Where** in **Scene Time**. In **Book setup**, choose the book’s **Setting time zone**: the time zone where it mostly takes place. Then click **TZ** in Chronologue to choose a clock: **Setting** shows the book’s clock, and **Scene** shows each scene’s own clock. When your characters travel during a scene, open **Time** in Writing Studio and choose **Change place**. Pick the paragraph where the new clock starts.

Hover a scene to read its synopsis, cast and Pulse findings. Press **P**, or choose **Pin scene details** in its right-click menu, to keep those **[Scene Details](https://docs.radialtimeline.com/Narrative-Mode/#pin-scene-details)** beside the wheel while you open and edit other scenes. In a long book, the timeline hides titles that would overlap. Pause on a scene to read its title and the ones nearby.

Beside the timeline, the **[Timetable](https://docs.radialtimeline.com/Timetable/)** lays the same book out in an Obsidian Bases view: as rows, as Panels with character portraits, or as an Outline next to your planning documents, where you place scenes and sketches by dragging them. Right-click a column and the timeline takes its colors at once, with a key you can search. **Canvas subplot branches** give each subplot its own lane on an Obsidian Canvas, running across or down the page, and the Canvas lights up the scene you Shift-hover on the timeline. Drop text from any note onto a lane and it becomes a scene in that spot. When the manuscript moves on, the Canvas says so and builds an updated copy that carries your own cards along. Turn a mind map on a Canvas into numbered scenes in one step.

**[Writing Studio](https://docs.radialtimeline.com/Writing-Studio/)** shows your book as one continuous text, every scene in order, so you can read it the way a reader will. In Review, mark passages with comments, questions and edits. Choose **Begin revisions** to work through them in Editorialist. Choose **Get feedback** to export them as comments in a Word copy for your editor, or to ask an AI editor for a second opinion. With Editorialist installed, you can bring the replies back to the passages they answer. A small wheel lights the scene you are reading, with the book's contents and the scene's details beside the text. Click **Open source note** to edit the scene as you read.

Share a book's timeline on **[Radial Timeline Community](https://community.radialtimeline.com/go/readme-community)** from **[Settings → Community](https://docs.radialtimeline.com/Settings-Community/#share-your-timeline)**. It arrives private, you reveal scenes one by one, and a live timeline stays up to date as you write. When a scene is ready, request it on the website and send it from the plugin to selected readers or all members. **Send scene to Community** shows exactly what they will read. You can update it or take it down at any time.

**[Inquiry](https://docs.radialtimeline.com/Inquiry/)** asks AI questions about your whole book, in three zones: Setup, Pressure and Payoff. Ask one question, or click **Ask all** to ask every question in one run, with an index note that links every brief. It pins each finding to the scenes it cites, on a glyph beside the timeline, and saves the results as briefings you can read later.

**[Manuscript Markers](https://docs.radialtimeline.com/Manuscript-Markers/)** catch a detail the moment you write it. Mark a passage, add a one-line note, and link it to the scene where it pays off. If that scene isn't written yet, choose **Create linked sketch…** and keep writing; **Promote to scene** puts it on the timeline when you're ready. The **Markers** sidebar shows them across the whole book on a small wheel.

Export your manuscript to Word or PDF from **Settings → Publish**. Compare the built-in layouts on sample spreads, design a PDF style of your own, or import your own Pandoc LaTeX template. Radial Timeline builds a test PDF with it before you use it.

The **AI**, **Core**, **Social**, **Inquiry** and **Publish** settings tabs open with a title bar that names the active book. **Settings → Inquiry** opens on your **Questions**, with books and source rules under **Sources & corpus**. **Settings → Social** puts each Author Progress Report campaign on its own tab, beside **Default**. When a dialog needs something you haven't set up yet, such as Pandoc or a beat system, it says what is missing and links to the setting.

## Docs (How-to & Setup)

If you want the "how-to" details (setup, sets, properties, reordering, advanced options), they live in the docs:

- [Docs home](https://docs.radialtimeline.com/)
- [How-to](https://docs.radialtimeline.com/How-to/)
- [Settings](https://docs.radialtimeline.com/Settings/)
- [Commands](https://docs.radialtimeline.com/Commands/)
- [YAML Frontmatter](https://docs.radialtimeline.com/YAML-Frontmatter/)

## Sets, Properties, and Templates

- **Sets** define the structural fields used in your notes.
- **Properties** are custom metadata fields added to notes.
- **Presets** are starter configurations for campaigns or workflows.
- **Templates** are used only for export formatting (e.g., Pandoc).

## Watch

[![A tour of Radial Timeline: see your whole book on one timeline](https://i.ytimg.com/vi/M_rW3jAg-6M/maxresdefault.jpg)](https://radialtimeline.com/go/readme-tour-hero)

Ongoing series on the [Radial Timeline YouTube channel](https://www.youtube.com/@RadialTimeline):

- **Volume 14 — The full tour**: [A Tour of Radial Timeline](https://radialtimeline.com/go/readme-tour-video)
- **Volume 13 — November Writers' Month**: [Writing a Novel This November? Come Write With Me](https://radialtimeline.com/go/readme-november-video)
- **Volume 11 — Manuscript Export**: [Obsidian Writers: Turn Your Notes into a Finished Manuscript](https://radialtimeline.com/go/readme-manuscript-export-video)
- **Volume 10 — Quick Start**: [Quick Start Volume 10](https://youtu.be/n53fYUejH44)
- **Volume 9 — Editorialist**: [Turn Your Editor's Notes Into a Revision Schedule](https://youtu.be/uoGUkF6RQ2E)
- **Volume 8 — Community**: [Radial Timeline Community Volume 8](https://youtu.be/2srEjNRs6X4)
- **Volume 6 — Gossamer Mode**: [Gossamer Mode Volume 6](https://youtu.be/DOUVYXFwigM?si=vBuzvxPteXVjVFmM)
- **Volume 5 — Author Progress Report (APR)**: [Author Progress Report (APR) Volume 5](https://youtu.be/euJ2qOUZgco?si=hjx3aegx7bka7Z61)
- **Volume 4 — Inquiry View**: [Inquiry View Volume 4](https://youtu.be/xfX0rP4-Hv4?si=gSTRnPwbM0wsnlEZ)
- **Volume 2 — Chronologue Mode**: [Chronologue Mode Volume 2](https://youtu.be/5DsKdFLLeOU)

How-tos:

- **Pandoc setup**: [Export Your Manuscript to Word and PDF](https://radialtimeline.com/go/readme-pandoc-setup-video)
- **Beat Manager**: [Put Your Story's Beats on Your Timeline](https://radialtimeline.com/go/readme-beat-manager-video)

Shorts:

- **Beats Update**: [Keep Your Story Beats in Order as Your Book Changes](https://radialtimeline.com/go/readme-beats-update-short)
- **Timelapse**: [Watch a Novel Progress Across Scenes & Subplots](https://youtu.be/tBErpewO1wQ)
- **Scene Builder**: [Build Your Novel Structure Instantly](https://youtu.be/0vkLaI_LewM)

## Installation

**From Obsidian**

- Open settings → community plugins.
- Click browse and search for "radial timeline".
- Click install and then enable.

**Manual installation**

- Download the latest main.js, styles.css, and manifest.json from the [releases](https://github.com/EricRhysTaylor/radial-timeline/releases) page.
- Extract the files to your vault's .obsidian/plugins/radial-timeline (may be hidden by file system).

## Computers, Tablets and Phones

- **Computer (Mac, Windows or Linux):** everything in Radial Timeline.
- **Tablet:** the timeline, Writing Studio, Timetable, Canvas and Radial Timeline Community. Inquiry, AI, and PDF and Word manuscripts need a computer. Tested on iPad.
- **Phone:** the screen is too small. Radial Timeline shows a message and stays out of the way.

## Language Support

Radial Timeline follows your Obsidian language, with interface catalogs for English, German, Japanese, Korean, Simplified Chinese, Spanish, French, Thai, and Vietnamese. Missing translated strings fall back to English. Regional variants use the matching base language; Traditional Chinese variants fall back to English until a dedicated Traditional Chinese locale is available.

## Privacy & Security

- No telemetry or analytics SDKs are shipped with the plugin.
- API keys use Obsidian secret storage when available.
- AI ships **off by default** — new installs make no AI connection and transfer no data until you enable **Settings → AI → Enable AI features** and configure either a cloud provider API key or a local AI server. Existing installs keep whatever choice they already made; upgrading never flips this setting for you.
- Vault content should only leave the vault when you explicitly use enabled external features.
- Shell commands are run only to invoke Pandoc (and its LaTeX engine) when you export a manuscript, and to probe for those binaries with `which`/`where` during setup.
- Files outside the vault are read or written only to save exports where you choose and to locate the Pandoc executable.
- The only environment variable read directly is `PATH`, used to locate Pandoc. Subprocesses receive a minimal allowlisted environment (PATH, home, temp, and locale/TeX variables) — never the full set, so credentials in your session can't leak to child processes.

See [Privacy & Security](docs/privacy-and-security.md) for the detailed posture.

## External Services & Network Access

Radial Timeline may contact external services in these workflows:

- AI provider requests when you actively use enabled AI features
- Optional provider/model/pricing metadata refreshes governed by AI privacy settings
- A version check against the GitHub Releases API runs once at plugin load (throttled to once a day). It carries no vault data or identity; it only compares version numbers so the timeline can show an update indicator.
- Story Vault downloads: **Add story to this vault** downloads that story's ZIP from Radial Timeline's public storage. The request carries no vault data or identity, and the file must match a SHA-256 fingerprint shipped in the plugin before anything is added to your vault.
- Community mailbox: while a timeline is open in a connected vault, the plugin asks Radial Timeline Community about once an hour (and when Obsidian regains focus) whether you have unread replies. It sends the connection's id and secret and gets back counts. It stops when the vault is disconnected
- Connecting to Radial Timeline Community: when you press **Connect** with a code from My Books, the plugin sends the code and the scene IDs of this vault's scene notes (random codes, never titles or text) so the website can list the vaults your account can join, with the one holding those scenes first
- Same book on Radial Timeline Community: on a connected vault, after each book-list sync, the plugin sends each Book Manager book's id and its scene IDs (random codes, never titles or text) so the website can say whether a book matches one it already holds; **Yes, same book** in Settings → Community sends that answer with the same lists
- Sharing on Radial Timeline Community: once you connect, your Book Manager book titles (or public labels), loglines, and target dates sync to your private My Books list as project shells at every level; report publishing and daily-activity sync are sent only at a sharing level above Private, and daily activity carries a random ID for the vault, so each writing day counts once; and, for a book where you turn on **Keep timeline updated**, its scene order, acts, subplots, status and stage, plus titles, synopses, cast, narration and story dates, held privately until you reveal each scene, and you choose which scenes to reveal — see [Settings → Community](https://docs.radialtimeline.com/Settings-Community/)
- Scene text: at sharing Level 4, a scene's text is sent when you press **Send** on a scene asked for on Radial Timeline Community, in a dialog that shows exactly what is sent. See [Settings → Community](https://docs.radialtimeline.com/Settings-Community/)

## Known Conflicts

**Plugin conflicts**: If you experience visual glitches or strange behavior (such as the timeline overlapping with other UI elements), it may be due to a conflict with another plugin. Try disabling other plugins to isolate the issue. Please see [known plugin conflicts](https://github.com/EricRhysTaylor/Radial-Timeline/issues?q=label%3A%22Plugin+Conflict%22), and [Getting help](https://community.radialtimeline.com/help) for known issues and where to report a new one.

## Technical Notes

The timeline is designed for high pixel density displays (around 200 ppi or higher) for optimal visual quality.

- All Apple Retina displays — 2x pixel density.
- Recommend Windows systems with 4k displays or higher. (Tested down to 1440p 2560x1440)
- Tablets.

If you're experiencing visual quality issues on Windows, please check your display scaling settings.

## Acknowledgments

- [**04 Font**](http://www.04.jp.org/) by Yuji Oshimoto — Japanese freeware font. © 1998–2003 Yuji Oshimoto.
- [d3.js](https://d3js.org) — data-driven SVG visualizations.
- [Hero Patterns](https://heropatterns.com) by Steve Schoger — SVG motifs used in the status patterns for Todo, Working, Complete and Overdue scenes, under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/).
- [JetBrains Mono](https://www.jetbrains.com/lp/mono/) by JetBrains — used for the title-bar writing session counter.
- [Obsidian](https://obsidian.md) — for a thriving plugin ecosystem and thoughtful feature development.
- [Save the Cat! Writes a Novel](https://www.jessicabrody.com/books/non-fiction/save-cat-writes-novel/about/) (2018), Jessica Brody — a practical articulation of the Save the Cat beats. Radial Timeline is not affiliated with or endorsed by Save the Cat!®.
- [The Story Grid](https://storygrid.com), Shawn Coyne — a rigorous methodology for analyzing scenes and beat flow.
- [W3C SVG specification](https://www.w3.org/Graphics/SVG/) — for making vector graphics on the web dependable.

**Bundled fonts (PDF export)**

- **Latin Modern Roman** — used for the Signature template.
- **Sorts Mill Goudy** by Barry Schwartz — used for the Professional template.
- **Source Serif 4** by Frank Grießhammer — used for the Standard template.
- **Arial** — used for the Basic template.

All bundled fonts ship with their original license files in `assets/fonts/`.

## Feedback and Support

Every way to get help is on one page: **[Getting help](https://community.radialtimeline.com/help)**, also one click away from **Help** in the Radial Timeline View title bar.

- **Quick answers and writers helping writers:** the [Radial Timeline Community](https://community.radialtimeline.com), where writers share setups and answer each other's questions.
- **Private bug reports and help requests:** [Radial Timeline Community Requests](https://community.radialtimeline.com/requests) (sign in with your account). A person reads every request on weekdays; expect a reply within three working days.
- **Plugin bugs from inside Obsidian:** click the bug icon (**Report a bug**) in the Radial Timeline or Inquiry view. With the vault connected to Radial Timeline Community, click **Send to Radial Timeline**: the report goes to your [Requests](https://community.radialtimeline.com/requests) page, and replies come back there. You can also click **Post on GitHub** to open the [bug report form](https://github.com/EricRhysTaylor/Radial-Timeline/issues/new/choose) with your versions filled in.
- **Step-by-step answers:** the [Guide](https://docs.radialtimeline.com/).
- **Feature ideas:** the [feature idea form](https://github.com/EricRhysTaylor/Radial-Timeline/issues/new?template=feature_request.yml), or share it with other writers on the [Radial Timeline Community](https://community.radialtimeline.com).

## Author

Created by Eric Rhys Taylor

Reviewed and approved for the Obsidian Community Plugins directory. Developed with best practices in mind.

## License & Intellectual Property

Radial Timeline® © 2025 Eric Rhys Taylor

You can use Radial Timeline in your personal, educational, or professional creative work. You own what you write and can publish, license, and sell it.

You may fork this repository on GitHub and [submit a pull request](CONTRIBUTING.md). You need written permission from Eric Rhys Taylor to redistribute the plugin, publish a separate edition, sell or host the software, or use it to build a competing product.

Radial Timeline is protected by U.S. Copyright Registration TX0009593938 and U.S. Trademark Registration No. 8,251,843.
The Radial Timeline visualization system is the subject of a pending U.S. patent application and is marked Patent Pending.

See the [Legal page](https://docs.radialtimeline.com/Legal/) in the docs for a plain-English permission table, the [Radial Timeline Source-Available License](https://github.com/EricRhysTaylor/radial-timeline/blob/main/LICENSE), and the [Notice](https://github.com/EricRhysTaylor/radial-timeline/blob/main/NOTICE) file.

## Disclaimer & Limitation of Liability

This software is provided "as is" without warranty of any kind, express or implied.
