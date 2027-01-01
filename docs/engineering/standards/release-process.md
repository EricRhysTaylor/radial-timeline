# Release Process

Authoritative description of how a Radial Timeline release is cut. As of
6.2.2, release assets are built on GitHub-hosted runners and carry a signed
build-provenance attestation. Local machines never build or upload release
assets — CI is the only path (per the no-fallback policy).

## Why CI builds

The Obsidian community directory scorecard verifies artifact attestation:
cryptographic proof that the uploaded `main.js` was built from this repo's
source at a specific commit by GitHub's infrastructure, not assembled by
hand. Attestations can only be signed inside GitHub Actions
(`actions/attest-build-provenance`), so the build must happen there.

## The scan

Eric, 2026-12-31, after 9.7.0 went public with 17 warnings on its Obsidian
Community page: "we must not release until all new features in the release are
checked on the main branch after you have pushed everything up!"

Before every release, patches included:

1. Merge everything the release holds into `main`, its notes and pictures too,
   and push.
2. Start Obsidian's scan of that commit: in Claude in Chrome, open
   community.obsidian.md/account/plugins/radial-timeline, click **Review
   branch**, paste the full 40-character commit ID of `main` and click **Run
   preview scan**. It takes about 15 minutes. Run the other checks meanwhile.
3. When the row says **Completed**, read every line. Fix every warning, error
   and source code recommendation, then scan the new `main`. A warning that the
   last release had too is not an excuse. Only the warnings in `AGREED`
   (`scripts/check-obsidian-scan.mjs`) may stay. Adding one is Eric's decision.
4. Record what the page shows, one `--finding` for each warning or error:

   ```bash
   npm run release:scan -- --commit <full commit ID> --warnings 1 --finding "License: the repository does not have a recognized license"
   ```

   This puts an `obsidian-scan` status on the commit at GitHub.
5. Give Eric the count and each warning that stays in the release message.
   "No errors" is not a report.

`npm run release` stops, starting and finishing, unless the commit it releases
has that record. Only the version bump and the files in `docs/releases/` may
come after the scanned commit. Any other merge needs a new scan.

A preview scan shows the license, source code, CSS and dependencies. File size,
file access and shell use appear only in the scan of a published version: read
that one too, once it is public.

Between releases, `node scripts/lint-obsidian-report.mjs` runs Obsidian's own
rules on every push and fails on any finding. `eslint.config.mjs` adds the two
rules that only the scan's older version has.

## The flow

`npm run release` (release-script.mjs) is still the single entry point and
still runs in two phases:

### Phase 1 — draft

1. Prompts for the new version, bumps `package.json`, syncs
   `src/manifest.json` / `manifest.json` / `versions.json`.
2. Generates a changelog (or uses `docs/releases/draft-for-release-<v>.md`
   if present), updates the embedded release-notes bundle.
3. Commits, then builds `./release` for the new version (the push gates'
   compliance check compares it with `manifest.json`), pushes main, and only
   then tags `<version>` and pushes the tag.
4. Creates a **draft** GitHub release and opens it in the browser.

→ You edit the release notes on GitHub, save the draft (do not publish).

Tag conflicts are checked before main is pushed. If Phase 1 stops after the
version bump is committed (a gate fails on the main push, `gh` is signed
out), fix the cause, committing the fix on top of the bump if needed, and run
`npm run release` again. It finds the "Release version X" commit since the
last release, with no release for X on GitHub and no tag for X on another
commit, and picks up where it stopped. It runs the translation and notes
checks again (fix commits may have changed them), then skips the steps
already done, a tag already pushed included.

### Answers as flags (agents, no terminal)

Agents pass these only after Eric's yes to the release message for that
version (repo CLAUDE.md, "Releases"). One yes covers both stages. Each flag names the approved version and
refuses any other:

- `npm run release -- --version 9.3.0` starts 9.3.0 (and says no to
  repairing the published current version), or picks up its stopped Phase 1.
- `npm run release -- --finish 9.3.0` publishes the waiting 9.3.0 draft.
- `npm run release -- --repair 9.2.0` repairs the published 9.2.0. It refuses
  unless this checkout is at the commit tag 9.2.0 names, here and on GitHub.
  It commits nothing, never moves the tag, and GitHub builds that commit by
  its ID. Once `main` has moved on, ship a new patch version instead.

The `--` matters: without it npm takes the flag for itself.

With no terminal, every answer must come from a flag; a question with no
flag stops the run with exit code 1. Piped answers are not read (they were
lost between questions). Before, a question on closed input made the script
exit 0 having done nothing. Only `y` is yes. Declining "Finish and PUBLISH"
stops with exit 1 and leaves the draft as it is.

A failed GitHub lookup (offline, signed out) stops the run instead of being
read as "no release", which could hide a waiting draft.

The CI build the script waits for is the run its own dispatch started: the
URL `gh workflow run` prints, or else the run whose title carries the random
`nonce` input the script passed (release-build.yml's `run-name`). Another
run on the same commit never stands in for it.

### Phase 2 — finish (run `npm run release` again)

1. Detects the existing draft, syncs the polished notes back into
   `src/data/releaseNotesBundle.json`, commits, pushes main, and force-moves
   the tag so the tagged commit contains the final notes. From here on nothing
   commits: the audit report goes to `.gate-logs/`, and the build skips its
   automatic backup. So if a later step stops, `--repair` still finds this
   checkout on the tag's commit. It stops before changing anything if the
   checkout has uncommitted changes, main on GitHub holds commits this
   checkout doesn't, main holds other changes since the tag, or the tag on
   GitHub isn't part of main.
2. Runs `release:prep` (audits + review readiness + eyeball checklist) and
   `verify` locally as gates.
3. Dispatches `.github/workflows/release-build.yml` and waits for it
   (`gh run watch`, logged; the terminal shows the run link and one line
   when it ends). The workflow:
   - checks out the commit the script checked, by its ID,
   - `npm ci`, then `RT_RELEASE_BUILD=1 node esbuild.config.mjs production`
     (release builds always output to `./release`, even in CI; embedded
     fonts ship as data URIs in `src/styles/font.css`). The variable picks
     the output folder only: every build compiles the same code, so a plain
     `npm run build` reproduces the released `main.js` byte for byte, which
     is what Obsidian's review checks. Beta features key off the
     `beta-features` marker that local builds write into each development
     vault's plugin folder (`src/settings/featureGate.ts`),
   - signs a build-provenance attestation for `main.js`, `manifest.json`,
     and `styles.css`,
   - runs `scripts/check-shipped-assets.mjs` and spot-checks that the
     embedded asset keys are present in the built `main.js`,
   - uploads the three assets to the release with `--clobber`.
4. Publishes the draft, unless the tag on GitHub moved during the build (answering y to "Finish and PUBLISH" in step 1 is
   the decision; there is no later prompt) and checks the three public
   download links.
5. Publishes the wiki (`node scripts/publish-wiki.mjs --ref <version>`):
   mirrors `wiki/`, as committed at the release tag, over the public wiki,
   and starts the docs site's redeploy (also when no page changed: the site
   shows the latest release's version). It runs after the release is public,
   so the wiki never describes a feature authors don't have yet. If it
   fails, the release stays public, the run's last line says what is left
   (the wiki, or only the docs redeploy) with the command to run, and the
   run exits non-zero. The repair path ("Repair or update the assets")
   publishes the wiki too, so a first run stopped at the download check
   doesn't skip it. (Eric, 2026-12-10: 8.7.0 to 8.10.0 went out while the
   public wiki stayed at 5 December.)

`npm run publish-wiki` outside a release publishes `wiki/` as committed at
`HEAD`. Either way only committed files go out, never the folder on disk: a
file git ignores (a private screenshot left in `wiki/`) stays private, and the
run names each wiki file it left out because it isn't committed. `--dry-run`
lists what would change and pushes nothing.

## What a run prints

Owner's request, 2026-11-23: a release prints one line per step, the step
name, PASS or FAIL and its counts, and nothing else.

```
[4/5] Obsidian lint baseline ... PASS (8.2s) 0 findings (baseline 0)
```

- Every step's full output goes to a gitignored folder under `.gate-logs/`,
  named on the runner's first line. Nested runners (the pre-push gates
  during a push, `release:prep`, `verify`) write into that run's folder.
- A failing step prints its last 40 lines and its log path.
- A question waiting for an answer starts with `▶ YOUR ANSWER NEEDED`;
  the end of phase 1 starts with `▶ ACTION REQUIRED`.
- The compliance and CSS drift ratchets print counts and write their full
  listings to `.gate-logs/compliance-report.txt` and
  `.gate-logs/css-drift-report.txt`. They list offenders in the terminal
  only when a rule's count rises above its baseline, the files changed on
  the branch first. Pass `--verbose` to either check, or to any runner, to
  see everything.
- Vitest hides console output from passing tests (`silent: 'passed-only'`
  in `vitest.config.ts`); a failing test still prints its output.
- One runner for all of this: `scripts/lib/step-runner.mjs`.

## Release notes

**How to write them:** [release-notes-guide.md](release-notes-guide.md) gives the format, the wording and the screenshot steps, set with Eric on 2026-12-01 for 8.6.0. It covers Editorialist too. The rules below are what the scripts enforce.

**Every item in the notes is checked in Obsidian Test first**, What's new and Fixes alike (Decision `Command Center/Decisions/2026-12-01 Every change has a check before it ships.md`). Before the release, write `docs/releases/checked-<version>.md` with one line per item, using its bold label from the notes:

```markdown
- **Word export:** Command Center/Agent Runs/2026-12-02 Word export check/dark.png, …/light.png — compared with the mockup Eric approved
```

Each line names at least one screenshot that exists, relative to the workspace or this repo, and says what it was compared with: the approved mockup, the design note or Eric's words. Capture every size and both themes where the feature has them. `scripts/check-release-notes.mjs` refuses the release when an item has no line, no screenshot that exists, or no "compared with".

**Every What's new item names its wiki page** (Eric, 2026-12-10). 8.7.0 to 8.10.0 shipped Manuscript Markers, the Heatmap, Recommended models and spoken clock times with release pictures and no wiki text. Write the feature into the wiki before the release, then end the item's line in the checked file with the page:

```markdown
- **Scene time:** …/reading-dark.png, …/reading-light.png — compared with the Community strip — wiki: Scene-Time
- **Timeline scene numbers:** …/squares.png — compared with Eric's words — wiki: none needed (the squares only changed size)
```

A named page must be in `wiki/` and must have changed since the last release tag. Name several with commas; one of them must have changed. `none needed` takes a reason. Fixes need no wiki clause. `scripts/check-release-notes.mjs` refuses the release otherwise (the rule is in `scripts/lib/release-wiki.mjs`). The release publishes the wiki itself, after the release is public (Phase 2, step 5).

**A fresh reviewer reads the release** (Decision `Command Center/Decisions/2026-12-05 Fresh reviewer and one-way doors.md`). Run `/code-review high` on everything since the last release tag. Its reviewers never saw the code being built. Fix each real finding, then add one line to the same checked file:

```markdown
Reviewed by: /code-review high on 8.6.3..main, 3 findings fixed, 1 answered below
```

**One-way doors.** If the release adds code that writes, renames or deletes notes in an author's vault, the check prints `ONE-WAY DOOR · The plugin changing an author's files` and the files. Test that change on a copy of a real book: several acts, long scenes, real frontmatter. Then add a line to the checked file:

```markdown
One-way doors: author files. <What it writes, renames or deletes, in which notes>; tested on a copy of <demo vault>, <how many scenes and acts>
```

Put that sentence in the release question to Eric, with Obsidian Test screenshots of what the author sees when it happens. Eric never reviews code: never show him a diff or file list. The door list is `Platform/Community Test Environment/one-way-doors.json` in the workspace, shared with the Community release train. `scripts/check-release-notes.mjs` refuses the release with no `Reviewed by:` line, or with a door and no `One-way doors:` line.

Eric's standing rules (2026-11-20). They were added after 8.0.5 shipped the Chronologue Time scale, the PDF style designer and LaTeX template import as a patch release with no screenshots, and was re-released as 8.1.0.

- **The version says what changed.** Choose it from the notes, not from the last tag.
  - A patch release (`x.y.z`) holds fixes and a few small changes.
  - New features or major improvements make a minor release (`x.y.0`).
  - `x.0.0` is a major release.
  - Rule of thumb: if an author would want to hear about it, it isn't a patch.
- **Show the major new features.** A minor or major release carries 1 to 5 screenshots of its biggest changes, so an author can see quickly what changed. A release where nothing important changed needs none.
  - Each screenshot goes right after the item it shows, as `<img src="https://raw.githubusercontent.com/EricRhysTaylor/radial-timeline/<commit>/wiki/images/<file>.webp" alt="…" width="800">` (600 for a timeline alone). GitHub release bodies don't resolve relative paths, so pin the `src` to the commit that added the image.
  - Images are 2x, sRGB, PNG or lossless WebP, with rounded corners in the file cut on the app's own curve (GitHub strips CSS). Take them with `cdp.mjs releaseshot`: [release-notes-guide.md](release-notes-guide.md), "Rounded corners". They live in `wiki/images/`.
  - Alt text says exactly what the picture shows: the book, the mode and what is lit or open.
  - Capture from a test Obsidian on a copy of a demo vault, never Eric's (`Video/tools/capture/README.md`).
- **Enforced.** `scripts/check-release-notes.mjs` runs in phase 1, before anything is committed, tagged or pushed. It stops:
  - a patch whose draft lists more than 6 items outside its Fixes section (since 8.0, patches held at most 5);
  - a minor or major release with no screenshots;
  - more than 5 screenshots;
  - a Markdown image, an unpinned `src` or missing alt text;
  - a screenshot with square corners, or saved as lossy WebP;
  - a checked file with no `Reviewed by:` line, or a one-way door with no `One-way doors:` line;
  - a What's new item whose checked line names no wiki page, or a page that hasn't changed since the last release.
  It reads `docs/releases/draft-for-release-<version>.md`, so write the draft, with its screenshots, before running `npm run release`.
- **Eric approves the version and the notes before Step 1.**
  - Ask once, in one release message, not inside a report. Give the version and why it is a patch, minor or major release, each one-way door in a plain sentence, and what could not be tested.
  - Include a GitHub link to the pushed draft that he can open on his phone.
  - Run the release only after his yes. A correction to the notes or a fix needs no second yes. Ask again only for a different version number, a new feature or a new one-way door. Don't repeat the question in later replies (workspace Decision 2026-12-30, "Eric is asked about three things"). See the repo `CLAUDE.md`, "Releases".

## Announce on the Obsidian forum

Eric's standing rule (2026-12-06): the forum gets one reply a month, not one per minor release. The decision is in `Command Center/Decisions/2026-12-06 Forum posts once a month.md`. It replaces the rule of 2026-11-21, one reply for every minor and major release. Releasing a version no longer includes a forum step.

- **When:** the end of each month. The Daily brief on the last Monday of the month drafts the reply. If that brief is missed, the next brief that month drafts it. (Eric, 2026-12-07: "we're running the forum reply at the end of the month".) The module is `Command Center/Routines/modules/monthly-forum-reply.md`.
- **What it covers:** every minor and major release since the last reply. Patches are never announced on their own.
- **A big release** can still get its own reply the day it ships, if Eric asks for one.
- **Where:** a reply on the plugin's own showcase thread, [Radial Timeline — see your novel's structure at a glance](https://forum.obsidian.md/t/radial-timeline-see-your-novels-structure-at-a-glance/117880), Eric's account ERTaylor. Reply rather than start a new topic: the forum prefers one thread per plugin, and a reply moves the thread back to the top of Share & showcase.
- **Why:** Obsidian users read the forum. Backlinks, Mike Schmitz's weekly Obsidian roundup, gathers its items with a Claude-built tool, and the forum is probably one of its sources.
- **What, built from the release notes:**
  1. A first line that stands on its own: "**Radial Timeline x.y.0 is out**" (or the range, "**Radial Timeline 8.7 and 8.8 are out**"), then the headline in one clause. Roundup tools read the title and first lines.
  2. Three or four of the best features from those releases, each a short section with its release's own pinned picture and a link to that release's notes on GitHub.
  3. **Videos:** new or relevant tutorials. A YouTube link on a line by itself shows as a player.
  4. Any current call (a beta, a survey) with its own `/go/` link (`forum-…`).
- **How:**
  - The brief writes the draft to `Command Center/Agent Runs/Forum/`.
  - An attended session puts it in Eric's Chrome: the thread's Reply composer, switched to the Markdown editor so pictures and links come through exactly.
  - It checks that every picture loads in the preview.
  - **Eric reads it and clicks Reply himself. Agents never post.**
  - 8.7.0 got no reply of its own. Its draft, `Command Center/Agent Runs/2026-12-06 Forum reply - 8.7.0 (draft).md`, feeds the first monthly reply.

## Three files ship. Nothing else.

Obsidian's plugin installer downloads exactly `manifest.json`, `main.js` and
`styles.css` from a release. Extra files attached to the release are ignored,
and files the build copies into `./release/` are not uploaded at all.

This is easy to get wrong, because the dev build also copies into local test
vaults — so a feature that reads a loose file from the plugin folder works on
this machine and is broken for every user who installed through the Community
Plugins browser. That shipped for months: bundled Pandoc fonts and the Word
reference document (GH #29, #34), plus the Inquiry logo and background
texture.

A binary that a feature needs at runtime has exactly two routes:

| Route | Script | Lands in |
|---|---|---|
| Base64 into the JS bundle | `scripts/embed-plugin-assets.mjs` | `main.js` |
| Base64 data URI into the stylesheet | `scripts/bundle-css.mjs` | `styles.css` |

`scripts/check-shipped-assets.mjs` (gate: **Shipped assets**, and inside
`build-only`) fails the build if any binary under `src/` is in neither route,
if a manifest entry points at a deleted file, or if `directoriesToCopy`
reappears in `esbuild.config.mjs`.

Fonts that a TeX distribution already provides (Latin Modern) are deliberately
**not** bundled — `fontResolver.ts` emits the TeX filename form so kpathsea
resolves them from the texmf tree. Note that the family-name form
(`\setmainfont{Latin Modern Roman}`) does *not* resolve on a stock TeX
install; only the filename form does.

## Verifying an attestation

```
gh attestation verify release/main.js --repo EricRhysTaylor/Radial-Timeline
```

Anyone can run this against a downloaded release asset.

## Testing the workflow without touching a release

Dispatch with `dry_run=true` (skips the upload step; build and attestation
still run):

```
gh workflow run release-build.yml --ref main \
  -f version=<existing-tag> -f ref=main -f dry_run=true
```

`ref` overrides what gets built (defaults to the version tag) — useful for
validating workflow changes on main before a tag exists.

## Failure modes

- **Workflow run fails**: fix the cause, then re-run phase 2. If the fix is a
  commit, push main and move the tag to it first; the script names the
  commands. The script re-detects the draft and re-dispatches. Asset upload uses `--clobber`, so
  re-runs are idempotent.
- **Tag content wrong** (e.g. notes committed after tagging): phase 2
  force-moves the tag before dispatching when only the notes differ, so
  re-running phase 2 self-heals.
- **Do not** build locally and `gh release upload` by hand — the asset would
  ship without attestation and regress the scorecard.

## Related

- `release-script.mjs` — orchestrator (draft, notes sync, dispatch, publish).
- `.github/workflows/release-build.yml` — build + attest + upload.
- `scripts/release-checks.mjs` — the checks npm runs before every `npm run release` (branch, nothing else uncommitted, stranded drafts, Obsidian review, lint baseline, PDF layouts). "Nothing else uncommitted" (`scripts/check-release-clean-tree.mjs`) stops the release when any file besides a `docs/releases/draft-for-release-*.md` is uncommitted, because the release stages everything (`git add .`, and the audit's `git add -A`) and would ship another session's work. Commit those files or `git stash push -- <files>` first (Eric, 2026-11-23).
- `scripts/check-release-notes.mjs` — version and screenshot gate for the notes draft (phase 1).
- `scripts/lib/release-wiki.mjs` — the wiki page each What's new item names (part of that gate).
- `scripts/publish-wiki.mjs` — mirrors the committed `wiki/` over the public wiki and redeploys the docs site (phase 2, after publishing; also `npm run publish-wiki`).
- `scripts/release-preflight.mjs` — pre-release audit gates.
- `scripts/verify.mjs` — build, standards and tests (phase 2).
- `scripts/lib/step-runner.mjs` — the one-line-per-step runner and log folders.
- `scripts/release-eyeball-check.mjs` — human review checklist of touched
  surfaces since the last tag.
- `scripts/check-obsidian-review-readiness.mjs` — directory-listing
  compliance (manifests, disclosures, runtime checks).
