Radial Timeline 9 is a major update, just in time for the holidays. After about two years of development, the scene details you see when you hover a scene are rebuilt. They are easier to read, and you can pin one scene’s details to compare two scenes at once.

Next come time zones, with full support for time on other planets. Linked sketches, PDF style previews and Inquiry question sets are here too. And for the more technical among you, Settings and the dialogs now have a slimmer, all-business layout.

Thanks to Devin Newby for continued, thoughtful suggestions, from bug fixes to feature ideas. We hope everyone benefits from these improvements, and we welcome feedback of any sort.

*Each feature release is now named for a short story writer. 9.0.0 is named for Sarah Orne Jewett, whose “A White Heron” (1886) climbs the tallest pine to see the whole world at once.*

## What's new

- **Pinned Scene Details** let you keep a scene’s synopsis, cast and Pulse findings beside the wheel while you open and edit another scene. Hover a scene and press **P** with the timeline focused, or choose **Pin scene details** in its right-click menu. A pushpin marks the scene on the wheel. Other scenes still highlight on hover and expand if **Auto-expand clipped scene titles** is enabled. The hover preview has a clear background behind the text and both pin hints. Use **Swap with editor** to trade places with the scene open beside the timeline.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/5aad657b1413dd6aaa27e18cdede832cb0305064/wiki/images/release-9-0-scene-details.webp" alt="Scene Details pinned to Bingley Arrives in Pride and Prejudice, with its synopsis, POV, cast and Pulse notes" width="499"></p>

- **Time zones in Chronologue** let you order scenes by when they happen, even when they’re written on different clocks. Right-click a scene and choose **Edit scene time**, or click the clock in the scene note’s title bar. Then choose a place under **Where**. If your book has a **Home time zone**, use **TZ** in Chronologue to switch between **Home** and **Local**.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/5aad657b1413dd6aaa27e18cdede832cb0305064/wiki/images/release-9-0-scene-time-zones.webp" alt="Scene time for The Villa in Rome, showing the same moment in Minneapolis, London and Rome on a day and night map" width="635"></p>

- **Scenes on other worlds** take their place in Chronologue beside your Earth scenes. Write a scene’s **When** on its world’s calendar. Then right-click a scene on the timeline and choose **Link Mars through this scene…** (it names your world), and say how far apart it is from an Earth scene. **Planet time** shows the book on Earth’s and the world’s clocks, and one day in every time zone the book uses. Set up a world in **Settings → Core → Planetary calendar system**, and open Planet time with the **Planetary time calculator** command.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/b0959a39e3e73a10b17ec6992d923ceef7cc0ef3/wiki/images/release-9-0-planet-time.webp" alt="Planet time for Winter Letters: Earth and Mars bars from Dec 8 to Dec 10, 2025, linked through 12 The Letter and 18 Morning Edition, and one day with lanes for the book’s clock, Rome, Minneapolis and Tharsis Gate on Mars" width="760"></p>

- **Linked sketches in Markers** help you follow through on a thriller clue, a promise in a romance, or a detail that matters later in a historical novel. On a marker, choose **Link scene… → Create linked sketch…**, name it, and return to the same spot in your draft. The card keeps the link. Use **Promote to scene** and choose its position when you’re ready to show the destination on the mini-wheel.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/5aad657b1413dd6aaa27e18cdede832cb0305064/wiki/images/release-9-0-linked-sketch-before.webp" alt="Before placement in A Study in Scarlet, The blood test pays off is linked as an off-timeline sketch and only the source is marked on the mini-wheel" width="328"></p>
<p align="center"><sub>Before placement. The sketch is linked on the card.</sub></p>

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/5aad657b1413dd6aaa27e18cdede832cb0305064/wiki/images/release-9-0-linked-sketch-after.webp" alt="After placement in A Study in Scarlet, scene 15 is linked on the marker card and the mini-wheel shows both ends of the connection" width="328"></p>
<p align="center"><sub>After placement. The mini-wheel shows where the detail pays off.</sub></p>

- **PDF styles** now show each layout as sample pages, so you can compare them before you export. Choose a style, or click **Customize a copy** to make your own and see an approximate page as you change it. Find it in **Settings → Publish → PDF styles**.

- **One place for your book's public name.** Type it as **Title** in **Settings → Publish → Book details**. Community and the shared timeline now use that Title. The book's **Description** for Community is there too. A book with an old **Public label** and no Title shows it once in Book details: click **Use as Title** to keep it. In **Settings → Core → Books**, the button on each book now opens **Book setup**, with its narration and home time zone.

- **Inquiry question sets** let you start with **Starter 12** or **Full 27** questions, nine at most per zone. Reword, add or replace a question, and your whole list is saved as **Custom**. Switch to Starter or Full at any time: **Custom** brings your list back. Every question is open to everyone. Find them in **Settings → Inquiry → Questions**, with books and source rules under **Sources & corpus**.

- **Settings and dialogs** have a new layout, with short tabs across the top and a title bar that names the active book. In **AI**, one switch turns AI features on and off, and a pill beside the title shows **ON** or **OFF**. The pill turns amber when a key is missing or the provider can’t be reached. **What gets sent** shows how much of your book each Inquiry and Gossamer run sends. In **Core**, each Advanced property is one row: click its icon to choose another from a grid. **Social** gives each report campaign its own tab. When a dialog needs a step you haven’t set up, such as Pandoc, it says what is missing and links to the setting.

## Fixes

- **Dragging in Chronologue** keeps the original dates of nearby scenes Chronologue can’t place. If a scene’s date or clock changes while you review a move, Chronologue asks you to review it again.
- **Scene time** preserves seconds in the **When** property, including when the scene and your computer use different time zones.
- **Resume** in Pulse and Summary continues with the scenes still due in that run, even if you ran another pass earlier that day.
- **Pulse run window** shows a compact scene map with grades as updates are saved. Select a grade to read its suggestion, or choose **Show latest** to return to the newest result.
- **Monthly progress bars** show again in **Settings → Core → Progress and status**, one line per month. When you haven’t completed a scene for a while, the months ahead turn amber and then red, and the pace line says it is the last known pace.
- **Hover in Progress and Gossamer.** In Progress, the scene you point at gets an outline, and the other half of the wheel dims scene by scene, as in Narrative. In Gossamer, pointing at a beat fades every scene evenly on both halves of the wheel.
- **Open export tools** now opens Settings on **Publish**.
- **Color fields in Settings** now accept names such as Forest Green. The swatch previews the color as you type. Press Enter or Tab to save.
- **Tooltips** fit their text and move to the other side of a control when they would run past the edge of the window.
- **Author Progress Report** publishes only from a working preview. It now tells you whether the file saved and whether Community received it. Click **Retry send** to try the upload again.
- **Export** includes the whole scene when its properties block is empty. Before, such a scene lost its text above any later `---` line. Scenes imported from Markdown no longer start with a stray `---`.
- **A copied scene gets its own ID.** When you copy a scene with Obsidian's **Make a copy**, the copy now gets a new ID, and a message names it. Before, the copy kept the original's ID, and adding a marker to either one failed. For a scene copied earlier, the marker message now has a **Give the copy a new ID** button.
- **AI runs use the model you picked.** If that model isn't certified for the job, the run window says so and names one that is. Before, Gossamer could quietly switch to a more expensive model.
- **Gossamer** has a **Stop** button in its run window.
- **Inquiry** says **Can't estimate** and why, instead of staying on **Estimating…**.
- **Beats and backdrops in Settings.** **Delete** and **Reset to built-in** ask first. A renamed beat shows which note it no longer matches, with a **Rename note** button.
- **The Scene time map** keeps labels for nearby places apart. Tap a pin to see its time.
- **Review sharing details** shows the active book.
- **Settings in a narrow window** scrolls its tabs sideways instead of overlapping them.
