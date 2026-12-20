#!/usr/bin/env node
/*
 * Release notes gate, run by release-script.mjs before anything is committed,
 * tagged or pushed. Two rules from Eric (2026-11-20), after 8.0.5 shipped a
 * new Chronologue Time scale, the PDF style designer and LaTeX template
 * import as a patch release with no screenshots:
 *
 * 1. The version says what changed. A patch (x.y.z) carries fixes and a few
 *    small changes. New features or major improvements make a minor release
 *    (x.y.0); x.0.0 is a major release. A patch draft with more than
 *    MAX_PATCH_ITEMS items outside its Fixes section stops here. Since 8.0
 *    the patches held at most 5; 8.0.5 held 24.
 * 2. A minor or major release shows its major new features: 1 to 5
 *    screenshots, each an <img> with alt text and an https src pinned to a
 *    commit (GitHub release bodies don't resolve relative paths). A patch may
 *    carry up to 5 too.
 *
 * 3. Every item in the notes, What's new and Fixes alike, was checked in Obsidian Test (Decision 2026-12-01,
 *    "Every change has a check before it ships"): docs/releases/checked-<version>.md has a line for each item's bold label,
 *    naming at least one screenshot that exists and what it was compared with:
 *      - **Word export:** Command Center/Agent Runs/2026-12-01 x/word.png — compared with the approved mockup
 *    Paths are relative to the workspace (~/Documents/Radial Timeline LLC) or to this repo.
 *
 * 4. A fresh review read the release (Decision 2026-12-05, "Fresh reviewer and one-way doors"): the same
 *    checked file has a "Reviewed by:" line naming the /code-review that read everything since the last
 *    release tag, by agents that never saw it built, and what it found:
 *      Reviewed by: /code-review high on 8.6.3..main, 3 findings fixed, 1 answered in the notes
 * 5. One-way doors: when code since the last tag adds a call that writes, renames or deletes files in an
 *    author's vault (the "author-files" door in Platform/Community Test Environment/one-way-doors.json),
 *    the checked file has a "One-way doors:" line saying which notes it changes and which copy of a real
 *    book it was tested on. The agent puts that line in the release question to Eric.
 * 6. Every What's new item names the wiki page that explains it (Eric, 2026-12-10, after 8.7.0 to 8.10.0
 *    shipped features with no wiki text): its line in the checked file ends "— wiki: <Page>", a page in
 *    wiki/ that changed since the last release tag, or "— wiki: none needed (why)". Fixes need none.
 *    The rule is in scripts/lib/release-wiki.mjs.
 * 7. Every screenshot is PNG or lossless WebP, with rounded, transparent corners cut on the UI's own curve
 *    (Eric, 2026-12-11, after a page border and a picture's corner disagreed on Community's What's new).
 *    The check reads each picture from the commit its src is pinned to. The rule is in
 *    scripts/lib/release-pictures.mjs.
 *
 * Full rule: docs/engineering/standards/release-process.md, "Release notes".
 *
 * Usage: node scripts/check-release-notes.mjs <version>
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pluginDoorsOpened } from './lib/one-way-doors.mjs';
import { decodePicture, pictureProblems } from './lib/release-pictures.mjs';
import { changedWikiPages, labelOf, notesItems, wikiProblems, withoutWikiClause } from './lib/release-wiki.mjs';

const MAX_PATCH_ITEMS = 6;
const MAX_SCREENSHOTS = 5;
// The company folder. The repo lives in ~/Developer since 2026-12-07, so this is not a parent of the checkout.
const WORKSPACE = path.join(os.homedir(), 'Documents/Radial Timeline LLC');
const DOORS_PATH = path.join(WORKSPACE, 'Platform/Community Test Environment/one-way-doors.json');

const version = process.argv[2] ?? '';
const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if (!parts) {
    console.error(`[release-notes] Usage: node scripts/check-release-notes.mjs <x.y.z> (got "${version}")`);
    process.exit(2);
}
const isPatch = parts[3] !== '0';
const kind = !isPatch ? (parts[2] === '0' ? 'major' : 'minor') : 'patch';

const draftPath = `docs/releases/draft-for-release-${version}.md`;
const body = existsSync(draftPath) ? readFileSync(draftPath, 'utf8') : '';
const problems = [];

// The last release: what the review, the one-way doors and the wiki pages are compared with.
let lastTag = '';
try {
    // Version tags only: the repo also has tags like archive/… and pre-spec-export-stable.
    // Never this version's own tag: when a stopped release is picked up after
    // its tag was pushed, that tag is on HEAD and would compare HEAD with itself.
    lastTag = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', '[0-9]*.[0-9]*.[0-9]*', '--exclude', version],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
    problems.push('No earlier release tag (x.y.z) is reachable from HEAD, so there is nothing to compare this release with. Fetch the tags.');
}

if (!body.trim()) {
    if (!isPatch) problems.push(`A ${kind} release needs a notes draft with screenshots: ${draftPath} is missing or empty.`);
} else {
    let section = '';
    let itemsOutsideFixes = 0;
    for (const line of body.split('\n')) {
        // "## Fixes" (the release-notes guide's format) and "### Fixes" (older drafts) both count.
        const heading = /^#{2,3}\s+(.*)/.exec(line);
        if (heading) { section = heading[1].trim(); continue; }
        if (/^- /.test(line) && !/^fix/i.test(section)) itemsOutsideFixes++;
    }

    const images = [...body.matchAll(/<img\b[^>]*>/g)].map(match => match[0]);
    const markdownImages = body.match(/!\[[^\]]*\]\([^)]*\)/g) ?? [];

    if (isPatch && itemsOutsideFixes > MAX_PATCH_ITEMS) {
        problems.push(
            `${version} is a patch, but its notes list ${itemsOutsideFixes} items outside Fixes (a patch holds at most ${MAX_PATCH_ITEMS}). `
            + `New features or major improvements make this a minor release: ${parts[1]}.${Number(parts[2]) + 1}.0.`
        );
    }
    if (markdownImages.length > 0) {
        problems.push(`Write screenshots as <img src="https://…" alt="…" width="800">, not Markdown images: ${markdownImages.join(', ')}`);
    }
    if (!isPatch && images.length === 0) {
        problems.push(`A ${kind} release shows its major new features: add 1 to ${MAX_SCREENSHOTS} screenshots to ${draftPath}.`);
    }
    if (images.length > MAX_SCREENSHOTS) {
        problems.push(`${images.length} screenshots; keep the ${MAX_SCREENSHOTS} that show the biggest changes.`);
    }
    for (const img of images) {
        const src = /\bsrc="([^"]*)"/.exec(img)?.[1] ?? '';
        const alt = /\balt="([^"]*)"/.exec(img)?.[1] ?? '';
        if (!/^https:\/\/raw\.githubusercontent\.com\/EricRhysTaylor\/radial-timeline\/[0-9a-f]{7,40}\//.test(src)) {
            problems.push(`Screenshot src must be a raw.githubusercontent.com URL pinned to a commit: ${src || img}`);
        }
        if (alt.trim().length < 20) {
            problems.push(`Screenshot needs alt text that says what it shows: ${src || img}`);
        }
        // 7. The picture is PNG or lossless WebP, with rounded corners in the file.
        const pinned = /^https:\/\/raw\.githubusercontent\.com\/EricRhysTaylor\/radial-timeline\/([0-9a-f]{7,40})\/(.+)$/.exec(src);
        if (pinned) {
            const [, commit, file] = pinned;
            let bytes = null;
            try {
                bytes = execFileSync('git', ['show', `${commit}:${file}`], { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
            } catch {
                problems.push(`${file} is not in commit ${commit}: commit the picture, then pin its src to that commit.`);
            }
            if (bytes) problems.push(...pictureProblems(path.basename(file), bytes, decodePicture(bytes)));
        }
    }

    // 3. Every item, What's new and Fixes alike, was checked in Obsidian Test and compared with what Eric
    //    approved (Eric, 2026-12-01: "All touched surfaces must be tested"; a fix round has no What's new).
    // newItems is What's new only: those also name their wiki page (rule 6).
    const { items, newItems } = notesItems(body);
    if (items.length > 0) {
        const checkedPath = `docs/releases/checked-${version}.md`;
        const checked = existsSync(checkedPath) ? readFileSync(checkedPath, 'utf8') : '';
        if (!checked.trim()) {
            problems.push(`${checkedPath} is missing: list each What's new item with its Obsidian Test screenshots and what they were compared with.`);
        } else {
            const lines = new Map(checked.split('\n').map(line => [labelOf(line), line]).filter(([label]) => label));
            for (const label of new Set(items)) {
                const line = lines.get(label);
                if (!line) { problems.push(`${checkedPath} has no line for "${label}".`); continue; }
                const rest = withoutWikiClause(line).replace(/^- \*\*[^*]+\*\*\s*/, '');
                const [paths, compared] = rest.split(/\s+[—-]\s+compared with\s+/i);
                if (!compared?.trim()) problems.push(`${checkedPath}, "${label}": say what the screenshots were compared with ("— compared with …").`);
                const files = (paths ?? '').split(',').map(p => p.trim().replace(/^`|`$/g, '')).filter(Boolean);
                const found = files.filter(p => existsSync(path.resolve(WORKSPACE, p)) || existsSync(p));
                if (found.length === 0) problems.push(`${checkedPath}, "${label}": no screenshot found (${files.join(', ') || 'none named'}).`);
            }
            // 6. Each What's new item names the wiki page that explains it.
            const changedPages = lastTag
                ? changedWikiPages(execFileSync('git', ['diff', '--name-only', lastTag, 'HEAD', '--', 'wiki'], { encoding: 'utf8' }))
                : new Set();
            problems.push(...wikiProblems({
                labels: newItems,
                lines,
                pageExists: page => existsSync(path.join('wiki', `${page}.md`)),
                changedPages,
                lastTag,
                checkedPath,
            }));
        }
    }
}

// 4 and 5. A fresh review read the release, and its one-way doors are named (Decision 2026-12-05).
{
    const checkedPath = `docs/releases/checked-${version}.md`;
    const checked = existsSync(checkedPath) ? readFileSync(checkedPath, 'utf8') : '';
    // [^\w\n] keeps the match on one line: a blank "Reviewed by:" never borrows the line below it.
    const lineAfter = (label) => new RegExp(`^[^\\w\\n]*${label}[^\\w\\n]*:[^\\w\\n]*(.+)$`, 'im').exec(checked)?.[1].trim() ?? '';
    if (lastTag && lineAfter('reviewed[ -]by').length < 10) {
        problems.push(`${checkedPath} needs a "Reviewed by:" line: run /code-review on ${lastTag}..HEAD (fresh agents) and say what it found, `
            + `e.g. "Reviewed by: /code-review high on ${lastTag}..main, 2 findings fixed".`);
    }
    if (!existsSync(DOORS_PATH)) {
        problems.push(`The one-way doors list is missing: ${DOORS_PATH}.`);
    } else if (lastTag) {
        const diff = execFileSync('git', ['diff', '--unified=0', '--no-color', lastTag, 'HEAD'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
        const opened = pluginDoorsOpened(diff, readFileSync(DOORS_PATH, 'utf8'));
        for (const { door, files } of opened) {
            console.log(`[release-notes] ONE-WAY DOOR · ${door.name} · since ${lastTag}: ${files.join(', ')}`);
            console.log(`[release-notes]   Ask Eric in the release question: ${door.ask}`);
        }
        if (opened.length > 0 && lineAfter('one-way doors').length < 10) {
            problems.push(`${checkedPath} needs a "One-way doors:" line: this release opens ${opened.map(o => o.door.name).join(', ')}. `
                + 'Say which notes it writes, renames or deletes, and which copy of a real book it was tested on.');
        }
    }
}

if (problems.length > 0) {
    console.error(`[release-notes] ${version} (${kind}) is not ready:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
}
console.log(`[release-notes] ${version} (${kind}): notes pass.`);
