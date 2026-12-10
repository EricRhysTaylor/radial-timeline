/*
 * The wiki part of the release notes gate (Eric, 2026-12-10). Releases 8.7.0 to 8.10.0 shipped
 * Manuscript Markers, the Heatmap, Recommended models and spoken clock times with release pictures
 * and no wiki text. So each What's new item now names the wiki page that explains it, on its line in
 * docs/releases/checked-<version>.md:
 *
 *   - **Scene time** shots/reading.png — compared with the mockup — wiki: Scene-Time
 *   - **Timeline** shots/squares.png — compared with Eric's words — wiki: none needed (a visual polish, nothing new to explain)
 *
 * A named page must exist in wiki/ and must have changed since the last release tag: a page that
 * was not touched does not explain a feature that is new.
 *
 * Pure functions, so tests/release-wiki.test.ts can run them without git or the file system.
 */

const MIN_REASON = 10;

/** An item's bold label, lower case: "- **Word export:** you can now…" → "word export". Null for any other line. */
export function labelOf(line) {
    return /^- \*\*([^*]+?):?\*\*/.exec(line)?.[1].replace(/:$/, '').trim().toLowerCase() ?? null;
}

/**
 * The labelled items in a notes draft. `items` is every one, What's new and Fixes alike;
 * `newItems` leaves out those under a "Fixes" heading, which need no wiki page.
 */
export function notesItems(body) {
    const items = [];
    const newItems = [];
    let section = '';
    for (const line of body.split('\n')) {
        // "## Fixes" (the release-notes guide's format) and "### Fixes" (older drafts) both count.
        const heading = /^#{2,3}\s+(.*)/.exec(line);
        if (heading) { section = heading[1].trim(); continue; }
        const label = labelOf(line);
        if (!label) continue;
        items.push(label);
        if (!/^fix/i.test(section)) newItems.push(label);
    }
    return { items, newItems };
}

function pageName(text) {
    return text.trim().replace(/[.;]$/, '').replace(/^`|`$/g, '').replace(/^wiki\//, '').replace(/\.md$/i, '').trim();
}

/** The checked line without its wiki clause, so "compared with" reads only its own words. */
export function withoutWikiClause(line) {
    return line.replace(/\s[—-]\s+wiki:.*$/i, '');
}

/**
 * The wiki clause at the end of a checked line: the pages it names, or the reason none is needed.
 * Null when the line has no clause.
 */
export function wikiClause(line) {
    const text = /\s[—-]\s+wiki:\s*(.*)$/i.exec(line)?.[1].trim();
    if (text === undefined) return null;
    const none = /^none needed\b[\s:,(—-]*(.*?)\)?\.?$/i.exec(text);
    if (none) return { pages: [], none: true, reason: none[1].trim() };
    return { pages: text.split(',').map(pageName).filter(Boolean), none: false, reason: '' };
}

/**
 * What stops the release.
 * labels: the What's new items' labels (lower case), Fixes left out.
 * lines: label → that item's line in the checked file.
 * pageExists(name): whether wiki/<name>.md exists.
 * changedPages: names of the wiki pages changed since lastTag.
 */
export function wikiProblems({ labels, lines, pageExists, changedPages, lastTag, checkedPath }) {
    const problems = [];
    for (const label of new Set(labels)) {
        const line = lines.get(label);
        if (!line) continue; // The gate already reports an item with no line.
        const clause = wikiClause(line);
        const where = `${checkedPath}, "${label}"`;
        if (!clause || (!clause.none && clause.pages.length === 0)) {
            problems.push(`${where}: name the wiki page that explains it at the end of the line ("— wiki: Scene-Time"), or say "— wiki: none needed (why)".`);
            continue;
        }
        if (clause.none) {
            if (clause.reason.length < MIN_REASON) problems.push(`${where}: say why no wiki page is needed ("— wiki: none needed (why)").`);
            continue;
        }
        const missing = clause.pages.filter(page => !pageExists(page));
        if (missing.length > 0) {
            problems.push(`${where}: no such wiki page: ${missing.map(page => `wiki/${page}.md`).join(', ')}.`);
            continue;
        }
        if (lastTag && !clause.pages.some(page => changedPages.has(page))) {
            problems.push(`${where}: ${clause.pages.map(page => `wiki/${page}.md`).join(', ')} has not changed since ${lastTag}. `
                + 'Write the feature into the page and commit it, or say "— wiki: none needed (why)".');
        }
    }
    return problems;
}

/** Page names from `git diff --name-only <tag> HEAD -- wiki`: top-level pages only, pictures left out. */
export function changedWikiPages(nameOnlyOutput) {
    return new Set(nameOnlyOutput.split('\n')
        .map(file => /^wiki\/([^/]+)\.md$/.exec(file.trim())?.[1])
        .filter(Boolean));
}
