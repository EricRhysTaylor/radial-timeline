# Import a Scrivener manuscript

1. In Scrivener, select your manuscript in the binder and choose **File → Export → Files…** as plain text, with numbered files. A raw `.scriv` project cannot be imported.
2. Choose **File → Export → Outliner Contents as CSV…** with Title, Synopsis and the columns you want to bring. Save it next to the exported folder.
3. On the empty timeline, or on the Welcome screen, choose **Import a manuscript**. Drop the exported folder and the CSV on the timeline together. If the export is already in your vault, choose it under **Found in this vault**.
4. Review the wheel, book title, stage and scene order. Check the outline columns and the acts and subplots they produce. **Review in depth** lets you check dates, cast, places and scene boundaries without leaving the draft.
5. Choose **Import** to create a new `<Title> RT` folder and open the timeline.

## Character and place notes

To create profiles from the outline, start with **Advanced folder review** in the import tab. Select the export folder in this vault. Check the sample values and where each column goes. Turn on the character or place notes you want under **Your timeline**. Choose **Import**. This export route needs no AI.

[See the folder review with both profile options](images/import-profiles.png)

## Outline details

- Order comes from the outline CSV. Without one, numbered file names give the order; if numbering restarts in each folder, the folders must be numbered too. If both are present and disagree (the binder changed between the two exports), the review says so and uses the outline.
- A cell with several values (`Grief; Sisters` or `Mara, Ines`) gives the scene each of them. A column used as a per-subplot checkbox can be set to **Subplot “<column>” for filled cells**; a scene filled in several such columns joins each subplot. Scenes with no subplot go to Main Plot.
- Acts come from a column you send to Act, otherwise from `ACT 1`, `ACT 2`… export folders, otherwise the book is split evenly into the configured number of acts.
- Word Count and Scrivener's other bookkeeping columns are not imported. Scrivener's Status column is kept as `Scrivener Status`, because Radial Timeline's Status is its own writing state.
- If the outline and the files don't line up (a file missing from the outline, a document with text but no file, two documents with one title, files with no clear order), **Check this export** lists each problem and what continuing would do. Fix it in Scrivener and choose **Check again**, or choose **Continue anyway**: the review then shows those consequences as warnings. Only an export with no scene text cannot be imported.
- Synopses come from the outline. Reading and mapping it requires no AI.
- If you close the advanced review tab, open **Import a manuscript** and choose **Resume review** in the same Obsidian session.
