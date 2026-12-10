# How to write release notes

The format for every Radial Timeline and Editorialist release. It follows the Editorialist notes, with the changes Eric made while releasing Radial Timeline 8.6.0 on 1 December 2026: "this is very good". The model is the [8.6.0 release](https://github.com/EricRhysTaylor/radial-timeline/releases/tag/8.6.0).

The rules for versions, screenshots and approval are in [release-process.md](release-process.md), "Release notes". This guide is about what the notes say and how they look. Write every sentence with the `plain-writing` skill.

## The shape

```markdown
A short summary: what kind of release this is, and where Radial Timeline is heading. Two or three sentences.

## What's new

- **Area:** you can now do the thing. Where to find it. Before, what used to happen.

<p align="center"><img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/<commit>/wiki/images/<file>.webp" alt="…" width="…"></p>

- **Area:** the next feature, in one or two sentences.

<p align="center"><img …></p>

## Fixes

- **Area:** what now works. One sentence.
```

- **Title:** `<version> — <headline in a few words>`, for example "8.6.0 — One vault on several computers, and Word manuscripts your way". The release script names the release with the bare version, so set the title with `gh release edit <version> --title "…"` before you finish the release.
- **Summary first:** see below. Every release has one, a fix round too.
- **What's new:** about five features, the ones an author would want to hear about.
- **Fixes:** five or six lines at most. Leave out the rest; the commits keep them.
- No heading with the plugin name, no Screenshots section at the end.

## The summary

Before the details, tell the author where they are. Say what kind of release this is (a new feature, a polish round, a step in a larger change) and what it is working towards. Then the list gives the specifics. Eric asked for this on 3 December 2026, to move away from notes that read as a list of cryptic changes. His example:

> This is a polish round that irons out bugs as we move to better integrate Community as an independent author environment that can live with or without the Obsidian plugin.

- Two or three sentences, no heading, above **What's new**.
- Name the direction in the author's terms: what they will be able to do, not which part of the code changed.
- The title stays short; the summary is where the big picture goes.

## Each feature

1. **Start with the area the author knows:** **Community**, **Word export**, **Export window**, **Scene reader**, **Timeline Date Scaffold**. Use the name on screen.
2. **Say what they can now do**, in the reader's words: "you can now choose how each scene begins".
3. **Say where to find it** if that isn't obvious from the area: "under **Scenes in Word**", "On My Share, click **Add a computer to this vault**".
4. **Give context in one short sentence when it helps:** "Before, the Scaffold replaced it." Skip it when the feature is plainly new.
5. **Put its screenshot right after it.** Almost every feature gets one. Radial Timeline allows five at most, so five features with pictures is the usual release.

One or two sentences per feature. If it needs more, it is two features, or the extra belongs in the wiki.

## Words

- **Name the real case.** "A missing or expired key", not "a key problem". "While you're still deciding where your chapters break", not "while your chapters are only a trial".
- **Bold the names on screen**, spelled as the app spells them.
- **Say what it does, never what it doesn't.** Leave out reassurances nobody asked for.
- **Read the screenshots too.** A cryptic label or note in a picture is a bug: fix the string in the plugin, retake the picture, then release. (8.6.0 changed the note under **Chapter and part headings** this way.)

## Screenshots

- Capture in Obsidian Test on a copy of a demo vault, never Eric's Obsidian: `Video/tools/capture/README.md`, "Background capture".
- Build only with the release target so nothing reaches Eric's vaults: `RT_RELEASE_BUILD=1 node esbuild.config.mjs production`, then copy `release/` into the vault copy. A plain `npm run build` copies into his own vaults.
- Crop to the panel that shows the feature, not the whole window.
- Use native 2× PNG captures in sRGB for release notes, the wiki, and other public screenshots. Keep the original pixels through cropping and export. Publish PNG or lossless WebP. Recapture from Obsidian Test if the only available source is JPEG, lossy WebP, or an enlarged 1× screenshot.
- Keep the rounded corners at about 12 CSS px (24 image px at 2×). Save release images under `wiki/images/release-<major>-<minor>-<what>.webp` or `.png`. Check the result at full pixel size and at its display width. Text and fine strokes should remain clear.
- Commit the images first, then pin each `src` to that commit. Set `width` to at most half the image's pixel width and preserve its aspect ratio.
- Alt text says exactly what is shown: the book, the panel and the labels you can read.
- A screen built from a native menu (a dropdown's open list) can't be captured. Show the control closed and name the choices in the text.

## Before you ask Eric

1. Every What's new item was checked in Obsidian Test: `docs/releases/checked-<version>.md` lists each one with its screenshots and what they were compared with ([release-process.md](release-process.md), "Release notes"). A release screenshot shows a feature. It doesn't prove the feature was checked: capture the check separately, at every size and in both themes.
2. Every What's new item is written into the wiki, and its line in that list ends with the page: `— wiki: Scene-Time`, or `— wiki: none needed (why)`. The release publishes the wiki after it goes public.
3. `node scripts/check-release-notes.mjs <version>` passes. It checks the notes and that list.
4. The draft is pushed to `main` as `docs/releases/draft-for-release-<version>.md`, so he can open it on his phone.
5. Ask with a dedicated question: the version, why it is a patch, minor or major release, the link and the title.
