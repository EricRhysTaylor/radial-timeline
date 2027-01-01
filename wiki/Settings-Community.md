The **Community** tab connects your vault to Radial Timeline Community. It works in two directions: **Vault → Community** shares your profile, books, timelines and the scenes you send, and **Community → Vault** brings a book you started on the website into this vault.

You choose whether to share on Radial Timeline Community. Your profile and book list go up when you connect, choose a sharing level and press **Begin sharing**. A book's timeline goes up when you turn on **Keep timeline updated**, and a scene's text when you press **Send** for it.

<p align="center"><img src="images/settings-community-two-directions.webp" alt="Settings → Community: the Community card, the Connection row with Replace connection and Disconnect, the Vault → Community row closed on Level 4 · 1 timeline kept updated · 1 scene released · 1 scene asked for, and the Community → Vault row closed on No books waiting" width="700"></p>

## The Tab At A Glance

*   **Connection.** When this vault is linked, one row shows since when, with **Replace connection** and **Disconnect** side by side. Before it is linked, paste the connection code from the website here.
*   **Vault → Community.** Closed, its line sums up what is on Radial Timeline Community: your level, timelines kept updated, scenes released, scenes asked for, and whether your profile has been sent. Open, it holds the sharing level, **Review sharing details**, **Begin sharing** (or **Pause** / **Resume**), and the block for the active book.
*   **Community → Vault.** Closed, it says how many books are waiting. Open, it lists each book with **Review**.

A row opens by itself when it needs you: Vault → Community while sharing has not started or is paused, or when a scene is asked for; Community → Vault when a book is waiting. Otherwise both start closed.

## Basic Setup

1. On the website, sign in, then open **My Books**. On the **Plugin** tab, generate a one-time connection code.
2. In Obsidian, open **Settings → Community Plugins → Radial Timeline → Community**.
3. Paste the code into **Connection code** and choose **Connect**.
   If your account already has a vault on Radial Timeline Community, **Which vault is this?** opens. Pick the vault this computer belongs to, or **A new vault**, and choose **Connect**. A vault that holds this vault's scenes is marked **Suggested**.
4. Open **Vault → Community** and choose a **Sharing level**.
5. Open **Review sharing details** to see what goes up.
6. Choose **Begin sharing**.

Connecting lists each of your Book Manager books privately on **My Books** as a project shell: the book's public name, its Description, stage target dates and order. The public name and the Description are set in **Settings → Publish → Book details** (see [Your book's public name](Publishing#your-books-public-name)). Shells stay private until you switch a project on from My Books. Choosing **Level 1 — Private** stops this sync.

A writing session you post goes under the book you were writing in, when that book is public on Radial Timeline Community. Other progress posts go to one book you choose on the website with **Post to another book…**.

If you set a daily target in **Settings → Core → Sessions**, the post also shows it, as in "620 of 500 words" for that day. The save window shows the figures before you post.

## Sharing Levels

*   **Level 1 — Private** — your profile and activity stay in this vault, and your book list stops syncing to My Books. The [Mailbox](Radial-Timeline-View#community-mailbox) and [Desk Lamps](Desk-Lamps) still work.
*   **Level 2 — Profile, books + APR** — your public profile and project shells, plus a campaign's visual progress report for one selected book if you send one.
*   **Level 3 — Profile, books + writing activity** — Level 2 plus two activity feeds: a daily feed (writing days, rounded minutes and word totals, and a coarse mode mix) and the **Working Clock** rollup, your writing minutes over the last 28 days by the hour you started each session and by mode. The plugin sends a random ID for the vault with them, so a day counts once when you write on several computers.
*   **Level 4 — Everything above, plus scene text you send** — Level 3 plus the text of each scene you send when Radial Timeline Community asks for it. See [Scenes Asked For On Community](#scenes-asked-for-on-community). The first time you choose Level 4, Radial Timeline shows the release terms once.

The profile and book list go up when you press **Begin sharing**, and then stay current. The Vault → Community row says "Profile and book list: not sent yet" until you do. Changing between Level 3 and Level 4 changes nothing your profile sends.

## Review Sharing Details

**Review sharing details**, under the sharing level, shows what goes up at your level: the profile and book details from the website, the activity from this vault, and what stays here. It refreshes when you change the level.

What stays in this vault: scene text, until you send a scene Radial Timeline Community asked for; scene, note and vault paths; file and folder names; raw writing sessions; exact session timestamps; and API keys, license keys and plugin secrets.

**[Desk Lamps](Desk-Lamps)** is separate from the sharing level and works at every level, Private included. For a session you choose to share, it sends the friends you select only that your lamp is on, the kind of writing, and how long, in five-minute steps. Nothing is kept after the session ends.

## Your Book's Timeline

Inside Vault → Community, the active book has its own block, headed with its name. Turn on **Keep timeline updated** to send its timeline to your Radial Timeline Community account. A new timeline arrives private: **Open preview** opens it on the website, where you reveal scenes and choose when it goes live.

Radial Timeline sends scene order, acts, subplots, status and publish stage. Titles, synopses, cast, narration and story dates are stored privately until you reveal a scene. Under **Details readers can see on a revealed scene**, choose which of those a reader sees. **Generic ring names** shows Subplot 1, Subplot 2 instead of your subplot names.

A timeline needs a sharing level above Private and a source folder for the book in Book Manager. With no book yet, the block says: "Add a book in Book Manager to share its timeline."

## Scenes Asked For On Community

At **Level 4**, the text of a scene goes up in two steps, and only from Radial Timeline:

1. **On Radial Timeline Community**, open the scene on its book's Share page, choose its rating and readers, and choose **Ask Radial Timeline for this scene** (or **Ask for an update** on a released scene).
2. **In Radial Timeline**, the Vault → Community row shows "1 scene asked for" and opens by itself. Under **Scenes asked for on Community**, choose **Review** beside the scene.

<p align="center"><img src="images/community-scenes-asked.webp" alt="Scenes asked for on Community: 02 A Reply in Bark, first release, with Review; Released scenes: 1 of 3 released, 01 Folded Leaves, with Choose readers on the website" width="600"></p>

<p align="center"><img src="images/send-scene-to-community.webp" alt="The Send scene to Community dialog for 02 A Reply in Bark: Words 153, Rating General, Readers Named readers, Book The Paper Orchard, the scene's text as readers will see it, and Decline and Send buttons" width="600"></p>

**Send scene to Community** shows the scene's word count, the rating and readers chosen on Radial Timeline Community, the book, and the text as readers will see it: the scene's prose, with its properties, comments, callouts, link syntax and block IDs removed. Choose **Send** to release it, or **Decline** to answer the request without sending. If the note changes while the dialog is open, the dialog shows the new text for another look before anything goes up.

An update replaces the released text for every reader; feedback on the earlier version stays, marked with its version.

**Released scenes**, under the requests, lists each released scene with its readers and when it was sent. When your vault's text differs from what was released, it says **Changed since release**: ask for an update on Radial Timeline Community, then send it here. Radial Timeline works this out in your vault, with nothing sent. **Choose readers on the website** opens the page where you name readers. Take a scene down on the website.

On Radial Timeline Community, **Open in Obsidian** beside a waiting scene opens its **Send scene to Community** dialog in the vault connected to that book. The link format is `obsidian://radial-timeline-release?book=<Community book id>&scene=<scene ID>&request=<request id>`.

A scene needs a scene ID and must be on the book's shared timeline, so turn on **Keep timeline updated** first. A scene can be up to 10,000 words. Pausing Radial Timeline Community sharing pauses scene text too.

On Radial Timeline Community, your scene text goes to an AI provider only when you ask for a feedback summary. Nothing is filtered before it goes up. A reader can report a scene for someone's private information, or for material that isn't yours to share; a person reviews each report, and the scene stays up while it waits. These are the release terms (version 2026-11-22) Radial Timeline shows the first time you choose Level 4.

## A Book From Community

A book you started on Radial Timeline Community can become a book in this vault, and from then on you edit it in Obsidian.

1. **On Radial Timeline Community**, on the book's Share page, choose **Add to my vault**. Select **Include released text** to bring your released scenes' text into their notes.
2. **In Radial Timeline**, the Community → Vault row says "1 book waiting" and opens by itself. Choose **Review**. On the website, **Open in Obsidian** opens the same preview.
3. **New book from Community** shows the book's scenes, acts and subplots, and the folder Radial Timeline creates. Rename the folder if you like; it must be a new folder, clear of your other books. Choose **Create book**.

<p align="center"><img src="images/book-from-community-preview.webp" alt="The New book from Community dialog with the pill COMMUNITY • THE PAPER ORCHARD: Scenes 3, Acts 3, Subplots 1, the folder The Paper Orchard, and Cancel and Create book buttons" width="600"></p>

Radial Timeline writes one scene note per scene, named with its scene number and title. Each note's properties hold the scene's act, story date, synopsis, subplots, cast, narration, publish stage, status and scene ID, under your own property names; the rest of your scene template is added empty. Released text becomes the note's body. The folder joins Book Manager with **Keep timeline updated** on, and Radial Timeline Community follows the timeline as you edit it. Readers, released scenes, questions and answers stay with their scenes, because each note keeps its scene ID.

**Cancel** in the preview closes it, and the book keeps waiting. To withdraw the book, choose **Cancel** on its Share page on Radial Timeline Community; the row then says "No books waiting". A book waits up to 24 hours.

If Obsidian closes partway, the book's row shows **Continue**, and Radial Timeline picks up where it stopped without writing any note twice. If the book is canceled on Radial Timeline Community first, the notes stay in their folder and the row says where they are.

**Recovery.** Radial Timeline Community keeps a copy of the book's timeline from before it came to your vault. To go back to editing it on the website, disconnect the book from the vault on its Share page and restore **Before adding to your vault** under **Recovery**.

What comes down: the book's timeline and, by your choice, its released text. What goes back: the new book's ID and its scene IDs. Nothing is written until you choose **Create book**. See [Privacy and Security](https://github.com/EricRhysTaylor/radial-timeline/blob/main/docs/privacy-and-security.md).

## Pause, Take Offline, Disconnect

*   **Begin sharing / Pause sharing / Resume sharing**, in Vault → Community, puts your level on Radial Timeline Community and keeps it current. While paused, only one notice goes up, saying that this vault paused and when; what you already shared stays visible. The row reads "Paused in Radial Timeline on" with the date. The website also gets a notice when you resume.
*   **Keep timeline updated**, turned off or on, also tells Radial Timeline Community that it changed and when, and nothing else.
*   **Level 1 — Private** takes your current activity share offline. Your profile, books and posts on the website stay as they are; manage them on My Books.
*   **Disconnect**, in the Connection row, stops updates on all your computers and removes this computer's connection key. Your Radial Timeline Community account stays as it is. Reconnecting needs a new one-time code. To stop one computer only, choose **Remove** beside it on the **Plugin** tab of My Books. See [New Mac, Reinstall, Or Synced Vault](#new-mac-reinstall-or-synced-vault).
*   View, download or delete your Radial Timeline Community content on the website.

### Who Paused, And When

Each side says what the other did, with the date:

*   **Paused on Community.** When vault updates for the book are paused on its Share page, the book's block says "Paused on Radial Timeline Community on" the date, and how to resume them there. A pause that came from restoring an earlier timeline says so. A held update and a timeline taken offline show their dates the same way.
*   **Disconnected.** When the vault is disconnected on Radial Timeline Community, or when another vault connects to the book, the badge reads **Community: Disconnected** and the Connection code row says who disconnected it and when. Paste a new connection code to connect again.
*   **A book disconnected from this vault.** The book's block says it was disconnected on Radial Timeline Community, and when. You can still edit it on the website. Turn **Keep timeline updated** on to send this vault's book as a new one.
*   **Sharing history.** Under the book's block, **Sharing history** lists the latest changes, newest first: who paused or resumed what, disconnects, timelines taken offline or published, and scenes taken down (by title only). It starts folded, on one line naming the newest change.

<p align="center"><img src="images/community-sharing-history.webp" alt="Keep timeline updated for The Paper Orchard with the note Paused on Community on November 22, 2026 at 4:07 PM, and below it Sharing history opened: vault updates paused on Community, resumed on Community, the vault disconnected in Radial Timeline, and Keep timeline updated turned on in Radial Timeline" width="600"></p>

## New Mac, Reinstall, Or Synced Vault

Each computer needs its own key to share with Radial Timeline Community. Radial Timeline keeps the key in Obsidian's private storage on that computer. Obsidian Sync, iCloud, git or a copy of the vault brings your Community settings across, but not the key. A vault can have up to 3 computers.

On a computer without a key, Radial Timeline says "This computer isn’t connected to Radial Timeline Community" when it starts. The badge reads **Community: Reconnect this computer**. To connect it:

1. Let the vault finish syncing on this computer.
2. On the website, open **My Books** (signed in with the email on your author profile). On the **Plugin** tab, choose **Add a computer to this vault** and copy the code.
3. In the Connection row, choose **Reconnect**, paste the code into **Connection code**, and choose **Connect**.
4. If **Which vault is this?** opens, pick the vault this computer belongs to and choose **Connect**.

Your other computers stay connected. The **Plugin** tab of My Books lists each one under **Computers**, with its Radial Timeline version and when it last synced. **Remove** beside a computer stops that one only.

A reinstall or a new Mac adds a computer to the list. Remove the one you no longer use. A copy of the vault that you connect, such as a test copy, counts as a computer too.

If a computer sends an older timeline before Sync has caught up, Radial Timeline Community holds it on the book's Share page for your review. See [Writing on several computers](Writing-On-Several-Computers).

## Sharing An APR

From Level 2 upward, an [Author Progress Report](Author-Progress-Report) campaign can send its graphic to Radial Timeline Community, where it arrives privately on My Books. See [Send a report](Author-Progress-Report#send-a-report-to-community).
