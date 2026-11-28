# Radial Timeline plugin roadmap

Updated November 28, 2026, after release 8.4.0. Eric sets the order. Items marked **Proposed** wait for his yes, and every release still needs his approval of the version and the notes.

This page gives the order of work, not dates. Each item's detail lives in the plan it links to.

## Where things stand

- **There is no beta.** Everything an author can see is released. Publish, **Design your own…**, Timeline Date Scaffold, Timeline Date Audit and Inquiry carry no Beta label. Development copies of the plugin also show a few **Dev —** commands and AI jobs, which authors never see.
- **Writing Studio** (8.3.0, 8.4.0) shows the whole book as one text, with the small wheel, the contents and the scene details beside it. You read in the studio, and **Open source note** opens the scene to edit beside it.
- **Community** (8.2.0, 8.2.1) works both ways:
  - **Keep timeline updated** sends a book's timeline to Community.
  - **Add to my vault** on Community brings a book into the vault as new scene notes.
  - **Send scene to Community** answers a scene Community asks for.
  - **Pause sharing** and its history say who paused, and when, on both sides.

## Now: Writing Studio

Plan: [Writing Studio for Obsidian](plans/manuscript-reading-view-plan.md).

1. **Finish reading.** Settle the plan's open questions:
   - Should text written in a beat note show in the studio? Today only scene notes do.
   - Eric confirms that no book of his relied on the old Chapter rule. Before 8.3.0, a repeated Chapter title started a new chapter.
2. **Write in the studio. Proposed.** Edit the scene you are reading in the center column, in Obsidian's own editor. The wheel, the contents and the scene details stay beside it. **Open source note** stays for authors who want the note in its own pane.
3. **One studio, two places. Proposed.** The plugin's Writing Studio and Community's Writing Studio use the same names, controls and wheel. An author who writes on both sees one tool.

## Next: Radial Timeline and Community

Plan: *One book, two sides* (Command Center, Agent Runs, 2026-11-21 Stage 0 spec). A plugin change that needs a Community change says so. The Community side goes live on its release train before the plugin release that relies on it.

1. **"Deleted on Community" in Settings → Community.** When an author deletes a book on Community, its row in the plugin says so, with the date. This is a small piece left over from the stage that added book deletion on Community.
2. **Writing Studio drafts come to the vault. Proposed.** A book with drafts written in Community's Writing Studio can't come to the vault yet. **Add to my vault** doesn't carry drafts. Next: each draft becomes its scene note's text in the new book.
3. **Move a book's editing to Community and back (Stage C).** An author can hand a vault book to Community, edit it in the browser, then bring it back. When both sides changed the same scene, Radial Timeline shows both versions and the author picks. This needs a plugin release and a Community release together.
4. **Scene text both ways (proposed order: last).** A scene's text written on Community reaches its note in the vault, and the reverse. This is a separate step from the timeline. It comes last because it touches the author's words: it ships only after tests for both-sides edits, lost connections and restoring an earlier version pass.

Community's own order (Author Classic, Author Garden, Circles, serials) is in `Platform/COMMUNITY-SERVICES-ROADMAP.md`. Joining two books that both have timelines (Stage D) is Community-side work with no plugin change.

## Later

- **AI jobs: release or remove.** Built, and shown only in development copies. **Prepare AI jobs…** hands a book's AI work to an AI app the author already pays for, such as Claude Code or Codex. Eric decides whether it ships. Draft wiki page: [ai-jobs.md](../product/ai-jobs.md).
- **Chronology checks in Chronologue.** The Timeline Date Audit's findings would show on the timeline, and a character placed in two scenes at the same story time would be flagged. Today the findings appear only in the audit's dialog. Plan: [character lanes and chronology findings](plans/character-lanes-and-chronology-findings-plan.md), phases 2 to 4. Phase 1, the character lanes in Narrative, is built.
- **Time References found for you.** Today the author adds each reference by hand, such as a remembered fire or a quoted letter. Next, Radial Timeline would find them in the scene's text and offer each one to confirm. Plan: [time references](plans/chronologue-time-references-plan.md).
- **Workflow videos.** Short how-to videos opened from the setting they explain. Eric records them, and each gets a play button. Plan: [workflow videos](plans/workflow-videos-plan.md).
- **Translations before 9.0.** One translation pass brings every language back to full coverage before the next major release. Until then new strings are English only. Rule: [i18n](standards/i18n.md).

## Done and closed

- **Design your own…** in Settings → Publish: released. The PDF build test covers every setting it offers. Its plan is closed.
- **Character lanes** in Narrative: built October 29, 2026.
- **Beta labels:** removed from Timeline Date Scaffold, Timeline Date Audit and Inquiry on November 28, 2026.

## Keeping this page current

- At each release, move what shipped to **Where things stand** and take it off the lists.
- A new plan goes in `docs/engineering/plans/` and gets one line here.
- A plan that is finished or dropped says so at its top, and its line moves to **Done and closed**.
