## Reorder Scenes

Scenes in Radial Timeline can be reordered in two ways: **by renaming the scene title** or **by dragging scenes in Narrative Mode**.

---

### Prefix Numbering Convention

- **Scenes** use canonical integer prefixes: `1`, `2`, `3`, ...
- **Beats** use decimal minor prefixes between scene integers: `1.01`, `1.02`, ...
- **Front matter** typically uses `0.xx`; **Back matter** uses `200.xx`.
- Use two-digit minor parts (`.01`, `.02`) for stable Obsidian filename sorting.

---

### Method 1: Reorder by Scene Title (All Versions)

Radial Timeline uses the **leading scene number in the scene title** to determine order.

Example:

    1 Tom rides a bike

- `1` = scene order  
- `Tom rides a bike` = scene title  

To move the scene, change the leading number:

    3 Tom rides a bike

The scene is now treated as Scene 3.  
Only the number controls ordering—the text after it is the title.

---

### Acts and Scene Order

Scene order is **act-specific**.

Changing the scene number moves the scene **within its current act**. Update `Act` to move it between acts.

Example YAML:

    Act: 1

With `Act: 1`, the highest-numbered scene appears at the **end of Act 1**.

To move a scene to a different act, update the YAML:

    Act: 3

Always update both:
- the **scene number in the title**
- the **Act field in YAML**, if changing acts

---

### Method 2: Drag & Drop (Narrative Mode Only)

- Switch to **Narrative Mode**
- Start on any copy of a **scene** or on an outer-ring **beat note**. Drop on the **outer ring**.

![Drag scene start](images/ui-drag.png)

- Drop the scene into its new position on the **numbered scene square**

![Drag scene destination](images/ui-drag-arc.png)

- Confirm the change when prompted

This method automatically updates ordering for you.

**Note:** Drop on the **outer ring** to reorder. You can drag into an empty act by dropping onto one of the empty **void** cells for that act.

### Summary

- Scene order is controlled by the **number at the start of the title**
- Scene order is **scoped to the Act**
- Changing acts requires updating the **YAML `Act:` field**
- Narrative Mode supports **drag-and-drop reordering**

## Move Scenes Between Subplots

**Move a scene to another subplot** in Narrative, Chronologue or Progress. Drag any copy of the scene onto a scene or empty cell in a different subplot ring. Review the destination before you confirm.

- **Move** replaces the subplot you dragged from. **Add** keeps all existing subplots. On desktop in Narrative or Progress, hold Shift to preview Add. In Chronologue, Shift compares times. Release the scene and choose Add in the dialog.
- From **All Scenes**, a scene with several subplots defaults to **Add**. Choose the specific subplot to replace if you want a move.
- In **Progress**, the outer ring is a plot, usually Main Plot. Dropping there changes membership. A subplot change leaves the scene's order, act and date alone and offers **Undo**.

![Dragging a scene from Relationship to Investigation: the destination ring highlights and the pointer label previews the membership change](images/release-7-5-subplot-drag.png)

## Change a Scene’s Date

Drag any copy of a scene onto Chronologue’s outer All Scenes ring, then review its new date and whether undated followers should travel with it. See [Chronologue placement](Chronologue-Mode#drag-a-scene-to-change-its-date).

## Manage Subplots in Bulk

Need to rename or delete a subplot across dozens of scenes? Use the **[Subplot manager](Commands#manage-subplots)** command (command palette → "Radial Timeline: Subplot manager"). The panel lets you:

* Rename a subplot and automatically update the frontmatter of every scene using it.
* Delete a subplot and strip the tag from all scenes in one action.

Use it to keep subplot names consistent after reorganizing your story.

## Format Your Text

Every note has a signature icon at the far right of its title bar. It lists Obsidian's formatting, with each one's hotkey and what to type, and every row can be clicked. The key opens in the right gutter, past the end of your text.

Select some words, or put the cursor where you want it, then hover the icon and click a row. The key stays open while the pointer is on it, so you can apply several in a row. It closes when the pointer leaves.

*   **Selected text** wraps the words you selected: bold, italic, strikethrough, highlight, comment and links. **Clear formatting** takes them off again. Highlights come in six colors with Obsidian 1.14 or later.
*   **Whole line** applies to the line the cursor is on: headings, bullet and numbered lists, checkboxes and quotes.
*   **Insert** adds a footnote after the selected words and moves you to its note, ready to type. Tables and dividers go below the line.
*   **Callouts** wrap the selected lines in a colored box. With the cursor in a callout, click another type to change it.

You can also select words and type the mark. `==`, `**`, `*`, `~~` and `[[` wrap the selection and keep it selected, as long as **Auto pair Markdown syntax** is on in Obsidian's Editor settings.

The key shows your own hotkey if you've set one. In Reading view it's a sheet to read; switch to editing to apply formatting.

Comments and callouts are left out of PDF and Word exports by default, so they suit notes to yourself. Highlighted words print as plain text in those exports.

## Search

<p align="center"><img src="images/ui-search-results.png" alt="Search results with highlighted scene numbers on the timeline" width="500"></p>
<p align="center"><sub>Search — matching scenes highlighted in yellow across all subplot rings</sub></p>

Open **Radial Timeline: Timeline search**, choose **Search options**, and press **Enter** to search.

*   **Timeline fields** searches scene titles, synopses, characters, subplots, durations, dates, planetary-time text, and custom properties enabled in hover metadata.
*   **Scene body** searches the prose. Open a matching scene to see the matching passages highlighted in the editor.
*   **Local LLM assist** finds concept matches in the selected scopes using your configured local model. Each accepted match includes a quote verified against the searched text. The panel reports progress, dropped claims, and unreadable scenes; **Cancel** stops a running search.

Timeline fields is selected by default. Your scope choices are saved. A matching scene's number square turns dark gold with a bright yellow number and border, on every subplot ring, and the other number squares dim. Point at a scene to see the whole wheel again. Hover highlights apply to matches in timeline fields. Use **Clear timeline search** to clear the results.

The search stays as you switch between Progress, Narrative and Chronologue. Gossamer shows beats only, so switching to Gossamer clears the search and the search box is greyed there.

Local LLM assist sends the selected material to your configured Local LLM endpoint. Use a server on the same machine to keep manuscript text on-device.
