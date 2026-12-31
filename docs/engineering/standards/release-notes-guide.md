# How to write release notes

The format for every Radial Timeline and Editorialist release. It follows the Editorialist notes, with the changes Eric made while releasing Radial Timeline 8.6.0 on 1 December 2026: "this is very good". The model is the [8.6.0 release](https://github.com/EricRhysTaylor/radial-timeline/releases/tag/8.6.0).

The rules for versions, screenshots and approval are in [release-process.md](release-process.md), "Release notes". This guide is about what the notes say and how they look. Write every sentence with the `plain-writing` skill.

## The release name (Eric, 15 and 16 December 2026)

From 9.0.0 on, each major Radial Timeline release (`x.0.0`) is named for a short story writer, favouring the less famous. Eric picks the writer. Minor and patch releases get no writer (Eric, 16 December: "No new name for anything other than major x.0.0 releases"). Their title is the version and a few plain words, such as `9.0.1 — Hover fixes and sample story clocks`, with no italic line in the notes.
- **Propose the writer:** choose one whose story fits what the release does, and say why in one sentence. For 9.0.0, Jewett's "A White Heron" climbs the tallest pine to see the whole world at once, which suits time zones and the map.
- **The title:** the writer, a colon, then a few plain words that say what's inside: `9.0.0 — Jewett: scene details, time zones and other worlds`. `npm run release` titles the draft with only the version. Set the full title with `gh release edit <version> --title "…"` before publishing.
- **The notes:** one italic line after the summary, saying who the release is named for and why.

Used so far: 9.0.0 Jewett. Candidates suggested: Ambrose Bierce, Ryūnosuke Akutagawa, Mary E. Wilkins Freeman, Kate Chopin, Zitkála-Šá, Saki, Katherine Mansfield, Lu Xun, Machado de Assis and Bruno Schulz. Never use the same writer twice.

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
- Save release images under `wiki/images/release-<major>-<minor>-<what>.webp` or `.png`. Check the result at full pixel size and at its display width. Text and fine strokes should remain clear.

### Rounded corners (Eric, 11 December 2026)

Every release and wiki picture has rounded corners in the file, cut on the same curve the app draws. GitHub shows a picture as it is, so the corners can't come from a page's CSS.

- **Take the picture with `releaseshot`:** `node Video/tools/capture/cdp.mjs <port> releaseshot "<selector>" wiki/images/<file>.webp`. It saves lossless WebP (or PNG, if the name ends in `.png`).
- **A panel, card or window:** give its selector. The picture uses that element's own corner radius from the CSS, so the picture's edge is the element's edge. A border line on the element follows the corner all the way round.
- **Part of a view** (a slice of the timeline, the glyph with its card): give a rectangle in CSS px, `"x,y,w,h"`, or a margin (`pad`). The picture gets 12 CSS px corners.
- **Never round with a guessed radius.** When the picture's curve and the element's curve differ, the corner shows a sliver of background or a border line that stops short.
- **Pages that show these pictures draw no border around them.** GitHub, Community's What's new and the docs site show the picture as it is. A page may round it at 8 px or less, but a border line can't follow the picture's own curve. Community's What's new follows this since 11 December 2026.
- **`check-release-notes.mjs` stops a release** whose picture has square corners, or is lossy WebP (which blurs text). It reads each picture from the commit its `src` is pinned to.
- Commit the images first, then pin each `src` to that commit. Set `width` to at most half the image's pixel width and preserve its aspect ratio.
- Alt text says exactly what is shown: the book, the panel and the labels you can read.
- A screen built from a native menu (a dropdown's open list) can't be captured. Show the control closed and name the choices in the text.

## Before you ask Eric

1. Every What's new item was checked in Obsidian Test: `docs/releases/checked-<version>.md` lists each one with its screenshots and what they were compared with ([release-process.md](release-process.md), "Release notes"). A release screenshot shows a feature. It doesn't prove the feature was checked: capture the check separately, at every size and in both themes.
2. Every What's new item is written into the wiki, and its line in that list ends with the page: `— wiki: Scene-Time`, or `— wiki: none needed (why)`. The release publishes the wiki after it goes public.
3. `node scripts/check-release-notes.mjs <version>` passes. It checks the notes and that list.
4. Push `docs/releases/draft-for-release-<version>.md` on the task branch and link it on GitHub for phone review. The lead merges the reviewed draft, verification record and wiki changes before the release runs from clean, current `main`.
5. Ask once, in the one release message: the version, why it is a patch, minor or major release, the link and the title.
