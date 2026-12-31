Timeline display options, chapters and scene notes, frontmatter key remapping, ripple rename, and log locations.

<p align="center"><img src="images/settings-advanced.png" alt="Settings → Advanced tab" width="600"></p>
<p align="center"><sub>Settings → Advanced</sub></p>

## Configuration

### Timeline display

*   **Auto-expand clipped scene titles**: Automatically expands truncated scene titles on hover.
*   **Open scenes in**: Reuse an adjacent editor or split a wide timeline.
*   **Recent drag move overlay in narrative mode**: Shows the last committed scene and beat drag moves.
*   **Readability size**: **Normal** is the default. Choose **Follow Obsidian** to enlarge the timeline when you raise **Font size** above 16 px or raise **Zoom level**, both in **Settings → Appearance**. Scene titles grow by up to 20%. Font size and zoom share that limit. Each ring grows only as far as its scenes have room, so a crowded ring grows less and no title is hidden. An iPad has no zoom level, so only font size counts there. Beat labels, months, intermediate dates and scene numbers grow by up to 15% where space permits. Pinned scene text can grow by 30%. Hover text keeps its usual size. If you used **Large**, your setting changes to **Follow Obsidian**.

### Chapters & scene notes

A scene note can hold a scene, a section, or an entire chapter. Choose a chapter source for each book if you want to group notes. You can also write without chapter markers.

*   **Show part and chapter markers**: Displays part and chapter boundaries on the Narrative all-scenes ring and reports how many active chapter markers exist in the current book.
*   **Chapter source**: Chooses where the active book's chapters come from. Pick **Chapter property on scenes** to use the **Chapter** title you give the first scene of each chapter. Or pick a level of folders inside the book's folder, and each folder at that level becomes a chapter named after it. The list shows example folder names for each level. Chapter markers, the Timetable, [Writing Studio](Writing-Studio) and export all use this choice. Chapters follow the timeline's scene order. If another chapter's scenes fall between the scenes of one folder, the setting names that folder, so you can move the scenes or change their order. Each book keeps its own choice.
*   **Show time margin notation ticks in scene notes**: Marks each time phrase in the margin of scene notes in editing and Reading views. Other notes never show it. Use the menu beside the switch to show **Time and clock** (the prose time on the left, such as `+2h`, and the story clock on the right, such as `11a`), **Time only**, or **Clock only**. Turn it off to hide the ticks; the time summary in the note's title bar stays visible. See [Scene Time](Scene-Time).

### Schema & manuscript

*   **Remap frontmatter field keys**: Map custom frontmatter keys to Radial Timeline scene core fields.
*   **Manuscript ripple rename**: Normalizes scene and active-beat filename prefixes after drag reorder. Scenes stay integer-numbered; beats use decimal minors. On in new vaults.
*   **Renumber now**: Gives the same renumber at any time, for example after **Add scene** left a note numbered 4.5. The button says how many notes need renaming, or **Already in order**. It lists each rename (4.5 Evening Conversations → 5 Evening Conversations) and starts when you choose **Begin**. It works whether or not ripple rename is on. The same renumber is in the command palette (**Book renumber scene and beat notes**) and in the export window, where a book with decimal scene numbers shows a **Renumber now** link. If other notes link to a renamed note, Obsidian may ask whether to update those links, as it does for any rename.

### Files & logs

*   **Logs**: Readout of the main Radial Timeline logs location.
*   **Export folder**: Destination for manuscript, outline, and cue-card exports. Editable — type or pick any folder inside your vault; the chip beside the field reveals it in the file explorer.
*   **Marker folder** — Choose where new [marker notes](Manuscript-Markers#choose-a-folder-for-new-marker-notes) go for the current book. Choose the book folder, Markers or an existing subfolder. Existing notes stay in place.
*   **Enable AI content logs**: Saves full prompts, submitted material, and API responses in your vault for reviewing AI runs, including failed runs. Credentials are redacted. Your vault's sync and backup settings apply to these files. Off in new vaults.
*   **Back up settings** keeps a stable project copy in `current.json`. These copies include the Heatmap preference. Examples of settings that stay in the vault include AI settings, the AI content logging switch, the Pandoc executable path, Word title-page contact details, Community settings, progress reports and their styles, and writing sessions. Back up the whole vault, including the hidden `.obsidian` folder, to keep those too. History keeps the last 7 distinct daily copies. It also keeps up to 50 copies from before Sync changes for 7 days. Click **Back up now** to make one yourself. Copies you make stay until you delete them. They're in `Radial Timeline/Recover/Settings`; the chip opens that folder. See [Backups](Backups).
*   **Restore settings** lets you choose the project recovery copy (`current.json`) or a dated copy and preview the books before restoring. Your AI settings, AI content logging switch, Pandoc executable path, Word title-page contact details, Radial Timeline Community connection, progress reports and their styles, and writing sessions stay as they are. A backup taken just before restoring lets you undo it. Sync can carry the change to other devices.
