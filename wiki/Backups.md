Back up your whole vault folder, not just your notes. Radial Timeline keeps part of your book outside your scene notes, and a backup of the notes alone leaves it behind.

Radial Timeline is not a backup, and neither is Obsidian Sync or iCloud. A mistake on one computer travels to the others.

<p align="center"><img src="images/backups-protection.webp" alt="Three overlapping circles: Sync covers a broken or lost computer, a backup at home covers mistakes and deleted files, a backup online covers fire, theft and flood. Where all three meet: 100%." width="640"></p>

Each way of protecting your vault covers what the others miss. Use all three:

*   **Sync** (Obsidian Sync or iCloud) keeps your vault on more than one computer. If one breaks, the others have your work. A mistake copies to every computer too.
*   **A backup at home**, on a drive or with Time Machine, lets you go back to yesterday's vault after a mistake. A fire or a theft can take it along with the computer.
*   **A backup online** keeps a copy far from your home. Getting your vault back from it takes longer.

## What Radial Timeline Keeps Outside Your Notes

**Your settings file.** Radial Timeline saves its settings in `data.json`, inside the hidden `.obsidian` folder at `.obsidian/plugins/radial-timeline/`. It holds:

*   your books and their part epigraphs
*   saved beat systems
*   Planet Calendars
*   your **Remap frontmatter field keys** list
*   export profiles and the PDF styles you designed
*   writing sessions
*   the vault's Community settings

**The Radial Timeline folder.** Radial Timeline makes a folder called `Radial Timeline` at the top of your vault. It holds your Manuscript Markers, Timetables, Inquiry sessions and briefings, exports and logs. Markers are saved as `.json` files, not notes.

Your API keys and your Radial Timeline Community connection key are not in either place. Obsidian keeps them on each computer.

## How To Back Up

Back up the whole vault folder, including the hidden `.obsidian` folder. Keep the copy somewhere outside your sync service.

Obsidian's own guides explain how, and Obsidian keeps them up to date:

*   [Back up your Obsidian files](https://help.obsidian.md/backup)
*   [File recovery](https://help.obsidian.md/plugins/file-recovery), a core plugin that keeps snapshots on each computer
*   [Version history](https://help.obsidian.md/sync/version-history), for earlier versions of files in Obsidian Sync

## Radial Timeline's Copies Of Your Settings

Open **Settings → Advanced → Files & logs**. **Back up now** makes a permanent copy. **Restore settings** shows the book names for the copy you choose and saves your current settings before applying it. Earlier copies are still listed.

All new copies use the same format under `Radial Timeline/Recover/Settings`.

*   `current.json` holds the project recovery copy. Check the preview before restoring, especially after Sync or a failed backup. If you use private version control, this is the single file to track. It can include book names, folder paths, custom prompts and other private text. Keep it private. These copies include the Heatmap preference. Examples of settings that stay in the vault include AI settings, the AI content logging switch, the Pandoc executable path, Word title-page contact details, Community settings, progress reports and their styles, and writing sessions. Back up the whole vault, including the hidden `.obsidian` folder, to keep those too.
*   `History` keeps seven distinct daily copies and up to 50 copies taken before sync changes for seven days. When another device changes current.json, History saves the displaced version before replacing it. A copy written by a newer version of Radial Timeline stays as it is until you update this computer. It keeps up to 50 of these copies for seven days and skips identical versions. Manual copies and copies before restores stay until you delete them.

A file marked “needs repair” preserves project fields from older or damaged settings for manual recovery. It stays out of the restore list.

If you cloned a vault without the plugin’s data.json, wait for Sync to finish first. If the settings are still missing and you have a tracked current.json, choose **Start with new settings**. This creates data.json. Opening Settings and switching tabs leave the tracked copy in place, even after a restart. The first change to a project setting resumes regular backups. Before changing other settings, go to **Settings → Advanced → Files & logs → Restore settings**, preview current.json and confirm the book names.

Use Restore settings to bring a copy back. Never replace the plugin's hidden data.json with a recovery file. Restoring keeps your current AI settings, AI content logging switch, Pandoc executable path, Word title-page contact details, Community settings, progress reports and their styles, and writing sessions. Inquiry history comes from the vault’s sessions file. Sync can carry a restore to other devices.

These copies live in your vault, so they are only as safe as your vault. Keep backing up the whole vault.

## If You Use Obsidian Sync

Sync can leave out plugin files and file types other than notes and pictures. Make sure it carries your community plugins and all other file types, so your settings file and markers reach your other computers. Obsidian's [Sync settings](https://help.obsidian.md/sync/settings) page lists the switches.

Writing on more than one computer? See [Writing on several computers](Writing-On-Several-Computers).

## Your Timeline On Community

On Radial Timeline Community, **Recovery** on a book's Share page keeps earlier copies of its timeline for up to 30 days. It holds the timeline, not your scene notes.
