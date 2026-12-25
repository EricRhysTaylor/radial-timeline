# Layout check

`npm run check-layout` draws the timeline header and Writing Studio in a hidden
browser and measures them. It is a step of `npm run gates` and of the pull
request checks, and takes about 9 seconds.

The unit tests read CSS declarations. They passed on commit `c403cb0`, where the
header's search field, book selector and menu covered each other below about
450 points. This check fails on that commit.

## What it checks

**Timeline header**, every 10 points from 300 to 1300, in all four modes, in a
split pane of a wide window and in a window of its own:

- no control overlaps another (the icon inside the search field must stay inside it)
- no control leaves the header
- every control an author needs is there

**Writing Studio**, every 50 points from 300 to 1300 and on both sides of each
width where the layout changes, in Read and Time:

- from 1000, the contents, the text and the scene details stand side by side
- from 720 to 999, the scene details open from their button, inside the pane
- below 720, the contents fold to a strip above the text, which opens and closes
- the controls above the text do not overlap or leave their column

These are Writing Studio's own widths. Obsidian's padding makes the pane 24 wider.

## When it fails

Each line names the view, the widths and the controls. For a picture:

```
node scripts/check-layout.mjs --widths 360 --picture layout.png
```

Add `--of "Writing Studio, Time"` to pick the view, or `--language de` to try
another language.

## How it works

- `tests/layout/panes.ts` opens the plugin's own `RadialTimelineView` and
  `WritingStudioView` with sample books, so a new control is measured without a
  change here.
- `tests/layout/obsidian.ts` and `tests/layout/obsidian.css` stand in for
  Obsidian: its element helpers, its pane and its sizes. `--obsidian-css
  <app.css>` uses Obsidian's real style sheet instead. Both gave the same result
  on 2026-12-22.
- `scripts/lib/headless-browser.mjs` runs a Chromium or Chrome already on the
  machine, with an empty profile, and adds no package. Set `RT_LAYOUT_BROWSER`
  to choose one. With none installed the check fails and says so.

Obsidian Test is not used: it lives outside this repository, so GitHub and other
checkouts could not run the check.

## What it does not check

- **A known gap.** With Community connected, Mailbox and Desk Lamps make the
  left controls too wide for a pane under about 340, or 380 when the session
  button says Complete. The last ones run off the right edge. In German the
  widths are about 360 and 430. The header with Community is measured only from those widths up: see
  `COMMUNITY_FROM` in `tests/layout/panes.ts`.
- The iPad: its larger buttons, and Safari's engine.
- Languages other than English, unless you ask with `--language`.
- Open menus and pop-ups, and every other view.
