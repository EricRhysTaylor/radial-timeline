> [!NOTE]
> **Coming in the next release.** This page describes Radial Timeline after its next update. Until then, each computer connects to Community with a new one-time code from My Books, and connecting one disconnects the others.

You can keep one Radial Timeline vault on two or three computers, kept in step by Obsidian Sync or iCloud. Your scene notes and Radial Timeline's settings travel with the vault. Each computer keeps its own Community connection key.

Update Radial Timeline on every computer you write on. An older version can write over settings you changed on another computer.

## Setting Up A New Computer

Let the vault finish syncing before you work in it.

1. Set up Obsidian Sync or iCloud on the new computer, the way their guides describe.
2. With iCloud, wait until the vault folder has finished downloading before you open it in Obsidian.
3. With Obsidian Sync, wait until Sync says the vault is up to date. If Sync brings your plugins, let it bring Radial Timeline too, rather than installing it again.
4. Then open your book and start writing.

Radial Timeline keeps its settings in one file in the vault, `data.json`. It holds your books, export profiles, writing sessions and Community connection. If Radial Timeline starts before that file arrives, it waits for it.

### If Your Settings Haven't Arrived

When the vault has used Radial Timeline before but its settings file isn't there yet, this Notice appears and stays on screen:

> Radial Timeline found no settings in this vault.
> This vault has used Radial Timeline before. Your settings may still be coming through Obsidian Sync, or they may be on another computer. Until they arrive, Radial Timeline uses default settings and saves no changes.

Leave it and let Sync finish. Your notes save as usual; only Radial Timeline's settings wait. When the file arrives, a new Notice says:

> Your Radial Timeline settings have arrived. Reload Obsidian to use them.

Click **Reload Obsidian**. Your books and settings are back.

The first Notice also has **Start with new settings**. Choose it only when you know your old settings are gone, for example a vault that was copied without them. Radial Timeline then saves default settings and says "Radial Timeline saved new settings for this vault." Sync carries them to your other computers too.

## Two Computers Open At Once

When you change a Radial Timeline setting on one computer, the other computer now loads it as soon as Sync brings it. This Notice tells you:

> Your Radial Timeline settings changed on another computer. They’re loaded here now.

The timeline, its colours and an open settings window redraw with the new settings.

If the new settings can't be loaded, you see this instead:

> Radial Timeline couldn’t load the settings changed on another computer. Reload Obsidian to load them. A change you make here before then replaces them.

Reload Obsidian before you change anything else.

If you change settings on both computers at the same moment, Sync decides which change is kept. Writing on one computer at a time avoids this.

## Community On Each Computer

Each computer needs its own key to share with Community. The vault's Community settings travel with it, but the key stays on the computer that connected. A vault can have up to 3 computers.

On a new computer, Radial Timeline shows this Notice when it starts:

> This computer isn’t connected to Community. Your vault’s Community settings came with it, but each computer needs its own key.

The Community tab's badge reads **Community: Reconnect this computer**. To connect this computer:

1. Install the latest Radial Timeline on it, and let the vault finish syncing.
2. Click **Connect this computer in Community settings** in the Notice, or open **Settings → Community Plugins → Radial Timeline → Community**.
3. On the website, open **My Books**. On the **Plugin** tab, choose **Add a computer to this vault** and copy the code.
4. In Radial Timeline's Connection row, choose **Reconnect**. Paste the code into **Connection code** and choose **Connect**.

Your other computers stay connected. The new computer appears under **Computers** on the **Plugin** tab once it connects. Each row shows the computer's name, its Radial Timeline version and when it last synced. A computer you haven't named reads like "Mac, added 30 November".

If the vault hasn't sent a book to Community yet, the **Plugin** tab says: "This vault hasn’t synced a book yet. Open it in Obsidian on a connected computer, then add a computer." With 3 computers listed, it says: "This vault has 3 computers, the most it can have. Remove one to add another."

### Removing A Computer

On the **Plugin** tab of My Books, choose **Remove** beside a computer you no longer use. That computer stops sharing, and your other computers carry on. The next time the removed computer reaches Community, it forgets its key. Its badge then reads **Community: Reconnect this computer**, and you can connect it again the same way.

**Disconnect**, in Radial Timeline's Connection row, stops sharing on all your computers. Use **Remove** to stop just one. The last computer on the list has no **Remove**: disconnect it instead.

### An Older Copy From A Computer That's Behind

Say your laptop has been shut for a week. You open it, and Radial Timeline sends your book's timeline before Sync has brought the week's changes. Community holds that older timeline instead of showing it to readers.

The book's card on My Books says "A vault update is waiting for your review." On the book's Share page, the notice **Your vault sent a different timeline** says why:

> It came from another computer with this vault. That computer’s vault may not have finished syncing.

Under it are how many scenes the held timeline adds or removes, and two choices:

*   **Keep the current one** keeps the timeline your readers see. Choose it when the held timeline is the older copy.
*   **Use the vault’s timeline** replaces it with the held one. Choose it when the held timeline has a change you just made. The current timeline is saved first, under **Recovery**, for up to 30 days.

Once Sync has caught up on that computer, its next update goes through as usual.

## Keep Your Own Backups

Radial Timeline is not a backup, and neither is Sync. A mistake on one computer travels to the others. Keep backups of your vault:

*   **File recovery**, a core Obsidian plugin, keeps snapshots of your notes on each computer. See [File recovery](https://help.obsidian.md/plugins/file-recovery).
*   **Obsidian Sync** keeps earlier versions of each file. See [Version history](https://help.obsidian.md/sync/version-history).
*   Obsidian's [backup guide](https://help.obsidian.md/backup) covers copies outside your vault.

On Community, **Recovery** on a book's Share page keeps earlier copies of its timeline for up to 30 days. It holds the timeline, not your scene notes.
