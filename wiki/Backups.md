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

Your API keys and your Community connection key are not in either place. Obsidian keeps them on each computer.

## How To Back Up

Back up the whole vault folder, including the hidden `.obsidian` folder. Keep the copy somewhere outside your sync service.

Obsidian's own guides explain how, and Obsidian keeps them up to date:

*   [Back up your Obsidian files](https://help.obsidian.md/backup)
*   [File recovery](https://help.obsidian.md/plugins/file-recovery), a core plugin that keeps snapshots on each computer
*   [Version history](https://help.obsidian.md/sync/version-history), for earlier versions of files in Obsidian Sync

## Radial Timeline's Copies Of Your Settings

Radial Timeline keeps its own copies of your settings file in `Radial Timeline/Recover/Settings`. It saves a copy before the first change each day and keeps the last 7 distinct daily copies. Copies omit legacy AI keys. If settings change while a restore is in progress, check the latest settings before trying again. It also saves one each time another computer's settings arrive through Sync, and keeps those for 7 days. Click **Back up now** in **Settings → Advanced → Back up settings** to save one yourself.

If your settings go wrong, for example when another computer's older settings arrive through Sync, choose a copy in **Settings → Advanced → Restore settings** and click **Restore**. See [Settings → Advanced](Settings-Advanced#files--logs).

These copies live in your vault, so they are only as safe as your vault. Keep backing up the whole vault.

## If You Use Obsidian Sync

Sync can leave out plugin files and file types other than notes and pictures. Make sure it carries your community plugins and all other file types, so your settings file and markers reach your other computers. Obsidian's [Sync settings](https://help.obsidian.md/sync/settings) page lists the switches.

Writing on more than one computer? See [Writing on several computers](Writing-On-Several-Computers).

## Your Timeline On Community

On Community, **Recovery** on a book's Share page keeps earlier copies of its timeline for up to 30 days. It holds the timeline, not your scene notes.
