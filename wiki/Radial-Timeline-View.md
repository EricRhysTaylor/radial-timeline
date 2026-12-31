The Radial Timeline View is the main workspace: you work with scenes, subplots, chronology, beats, and scene-level AI feedback directly on the wheel.

<p align="center"><img src="images/view-radialtimeline-chronologue.png" alt="Radial Timeline View in Chronologue mode" width="720"></p>
<p align="center"><sub>Radial Timeline View — shown in Chronologue mode</sub></p>

**Open**: Command palette → **`Radial Timeline: Timeline open`**, or click the Radial Timeline logo icon in the ribbon.

## Overview

Choose **Quick Tour** from the pane’s three dots, or search the command palette for **Radial Timeline Quick Tour** while this pane is active. The tour points out the mode keys, scenes, lookup controls and tools available in your view. Choose **Next** or **Back** to move, or **End tour** to return to your timeline.

A radial manuscript workspace with four modes:

| Mode | Key | Focus |
| :--- | :--- | :--- |
| **[Progress](Progress-Mode)** | `1` | Writing status and revision stages |
| **[Narrative](Narrative-Mode)** | `2` | Manuscript order and subplot structure |
| **[Chronologue](Chronologue-Mode)** | `3` | Story-world chronology and duration |
| **[Gossamer](Gossamer-Mode)** | `4` | Beat-level scoring and comparison |

<p align="center"><img src="images/view-rt-mode-buttons.png" alt="Radial Timeline mode buttons" width="358"></p>
<p align="center"><sub>Mode buttons — Progress, Narrative, Chronologue, and Gossamer</sub></p>

## What You Can Do

*   write, add, or reorganize scenes
*   drag a note from the file explorer onto the wheel to add it to the book; in Narrative or Progress, drop it on a scene to place it right after that scene (see [Add a note to the book](Timetable#add-a-note-to-the-book))
*   switch between books or view an entire Saga from the title-bar book selector
*   open a writing session from the title-bar count/session button
*   use the timeline legend to read scene actions and mode-specific controls
*   compare subplot balance and structure
*   check chronology and elapsed time
*   score beats and compare Gossamer traces
*   review scene-level AI feedback via [AI Pulse Triplet Analysis](AI-Pulse-Analysis)

## Book Selector

The tab title bar includes a book selector. Choose an individual Book Manager profile to focus the timeline on one manuscript, or choose **Saga** to view all configured books together in Narrative Mode.

<p align="center"><img src="images/ui-tab-bar-actions.png" alt="Radial Timeline tab bar actions and book selector" width="720"></p>
<p align="center"><sub>Tab title bar actions — book selector, mode controls, and quick view actions</sub></p>

See [Narrative Mode](Narrative-Mode#book-and-saga-scope) for Saga behavior and limits.

### In a narrow pane

The title bar fits the pane you give it. When the right side needs room, the mode buttons slide left to make it. In a narrower pane the title bar icons (**Writing Studio**, **Timetable**, **Canvas**, commands, manuscript export, bug report, **Help**, and **Settings**) fold into one **Timeline actions** menu button, then the search field and book selector get shorter. Only in the narrowest panes do the inactive modes shrink to their number, such as **1 2 Narrative 3 4**.

## Getting Help

**Help** in the title bar opens the Radial Timeline Community help page: how-to answers, the Guide, private requests to the Radial Timeline team, and known issues, all in one place.

## Bug Reports

The title bar bug icon opens the **Report a bug** window. Describe the issue, and capture, attach or paste one screenshot.

*   **Send to Radial Timeline** files the report from inside Obsidian when this vault is connected to Radial Timeline Community. It sends what you wrote, the screenshot, the view you were in, your Radial Timeline and Obsidian versions, and your operating system. The report appears on your **Requests** page on the website, and replies come back there and show on the **Mailbox** button.
*   **Post on GitHub** opens the GitHub bug form with your versions and current view already filled in.
*   **Email client** opens an email instead, if you have no GitHub account.

## Writing Session Control

The title bar also includes the compact count/session button used for Sessions.

*   Click it to open the **Writing Session** panel.
*   Start an open-ended session or a countdown sprint.
*   Pause, resume, save, stop, or discard the current session from the panel.
*   If you have [Desk Lamps](Desk-Lamps), tick the friends who should see this session under **Desk Lamps** before you press **Begin Session**. While you write, the panel shows who your lamp is lit for.
*   Use the settings icon in that panel to jump straight to **Settings → Core → Sessions**.

## Community Mailbox

On a vault connected to Radial Timeline Community, at any sharing level (Private included), a **Mailbox** button (a mail icon and the word Mailbox) sits just right of the writing-session control. It works like your account menu on the website, in the same colors:

*   **A gold number** counts conversations with new replies (your requests the team has answered, plus your questions someone has replied to) and [Desk Lamp](Desk-Lamps) invites waiting for you.
*   **Click it** to open a menu like the website's: **Requests**, **New replies** (while there are some; it opens your newest question with a reply), and **Desk Lamp invites** (while some wait; it opens Desk Lamps on My Books), each with its own count. Pick one to read or answer it on Radial Timeline Community; that clears its number the next time the plugin checks.
*   **Community sync** shows when your book list last reached My Books and when the next sync runs. Click it to sync now. Your book list syncs each time Obsidian opens and every six hours while your vault stays open.
*   The plugin checks about once an hour while a timeline is open, and again when you come back to Obsidian. It never marks anything as read.
*   If a check fails, its icon dims and its tooltip says why.

The Mailbox appears automatically whenever a vault is connected to Radial Timeline Community, and does not appear on a vault that is not connected.

<a name="desk-lamps"></a>
## Desk Lamps

Once you have a Desk Lamp or an invite waiting, a ceiling-lamp icon sits just right of the Mailbox. Its number counts the friends at their desks, and clicking it lists each one with their city, the kind of writing, and how long they've been at it. See [Desk Lamps](Desk-Lamps) for adding friends and lighting your own lamp for a session.

## Timeline Legend

The legend is a quick visual guide for the current mode.

*   It explains basic scene actions such as **Hover**, **Click**, and **Right click**.
*   It includes mode-specific help for **Narrative**, **Progress**, and **Chronologue**.
*   The right-click guidance includes **Add scene** alongside status, stage, and Pulse actions.

## Touch screens

On a computer with a touch screen, tap a scene to read its synopsis. Tap it again to open the note. Tap an empty part of the timeline to put the synopsis away.

In [Narrative](Narrative-Mode), drag a scene along the outer ring to move it.

## Timetable

The [Timetable](Timetable) opens beside the wheel from its title-bar table button. It follows the active book or saga and links scene rows to the wheel’s hover highlight.

## Writing Studio

Click the open-book button, first in the title bar, to read the active book as one continuous text. See [Writing Studio](Writing-Studio).

## Scene title size

Choose **Settings → Advanced → Readability size → Follow Obsidian** to enlarge scene titles with Obsidian’s **Font size** and **Zoom level**. Each ring grows only as far as its scenes have room, so rings can have slightly different title sizes. See [Timeline display](Settings-Advanced#timeline-display).

Zooming in keeps the scene titles you already see, with **Normal** too.

## Long books

When a book has more scenes than its numbers have room for, the timeline shows round numbers only: every 10th at 300 scenes, every 20th at 1,000. Where space allows, each scene keeps a small mark in its [Pulse](AI-Pulse-Analysis) grade color. In a crowded act the timeline hides overlapping titles, fine borders and grade marks so you can still see the shape of the story.

Point at a scene to see its number. Pause there to read the nearby titles. Move to the next title and pause again to keep reading. Sweep across the ring to move farther away. Scenes you have open, and scenes a search finds, show theirs too.

## Read a crowded ring

Point at a clipped scene title to give it more room. Where several scenes are too narrow to read, nearby titles open together. Move along the ring to read the next scene. Move away to return to the full timeline. Chapter and part markers stay on the same circle around the beat names.

![Reading Second Bell on a timeline with 1,000 scenes](images/release-9-5-titles.webp)
