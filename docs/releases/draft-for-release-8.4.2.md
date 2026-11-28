## Radial Timeline 8.4.2

Restore Last Snapshot puts your dates back, Timeline Date Audit shows its findings first, and each story beat lights the scenes it covers.

### Changes

- **Story beats light what they cover.** Hover a beat with one place in the book, such as Catalyst at 10%, and it lights its own scene. Hover a beat that covers a stretch, such as Debate at 10–20%, and it lights every scene up to the next stretch. In Writing Studio, **Beat stage** names the stretch a scene is in.
- **Timeline Date Audit, findings first.** The findings now start near the top of the dialog. **Apply accepted changes** stays at the bottom while you scroll and shows how many you accepted. An accepted scene shows the date it will get.
- **AI scan on one line.** The AI chronology scan shows its name, what it will read and **Run AI scan**. Click **Scan options** to choose which scenes it reads. While a scan runs, **Stop scan** ends it.
- **Accept each suggested date on its scene.** Open a finding and click **Apply**. **Accept safe suggestions** is gone: a phrase in the text can describe something a character remembers, so each date needs your look.
- **Restore asks first.** **Restore Last Snapshot** now asks before it changes your scenes. Timeline Date Scaffold also asks before it closes a review with changes you have not applied.

### Fixes

- **Restore Last Snapshot removed dates.** After **Apply Scaffolded Dates** changed a scene that already had a date, restoring the snapshot removed that date. Restore now puts the earlier date back. This also works for snapshots saved before this release.
- **If Restore removed a date of yours:** open **Timeline date scaffold**, click **Preview Scaffold**, then click the history button on that scene's row. Pick the change to get the earlier date back, and click **Apply Scaffolded Dates**.
- **Apply and Restore leave newer edits alone.** If you change a scene's date while a review is open, Apply leaves that scene as it is. Restore leaves a scene as it is when its date changed after Apply. A notice names those scenes.
- **Apply Scaffolded Dates stayed greyed out.** In a book where every scene had a date, the button stayed off after you changed one. It now turns on with your first change, also when you arrive from **Adjust with ripple**.
- **`[` and `]` in the review.** They now move the selected scene, and it stays selected. Before, they could move a different scene.
- **Undo and Ripple.** Undoing a change to one of your own dates makes it **Authored** again, so Ripple holds it. A scaffolded date that Ripple moved stays **Scaffolded**, so the next Ripple moves it too. Flashbacks are no longer marked **Needs Review** after an undo.
- **Dates without a time.** A date such as `1811-09-23` now shows as a day, and moving it one day writes `1811-09-24` with no time added. Two such scenes on one day are no longer marked as sharing a time.
- **Text cues.** "At 9:30 pm" now sets 21:30. "The following morning" sets a morning. "3 hours later" adds three hours.
- **Anchor.** A year below 100, such as 0044, stays as typed. When some scenes have dates, the preview now says the scaffold starts from them.
- **Timeline Date Audit.** A scene set "the next morning" after a late-night scene is no longer flagged. **Apply accepted changes** with nothing accepted now says so and stays open. A finding you click stays under the pointer. After an AI scan, an accepted date is kept only if the scan suggests the same one.
