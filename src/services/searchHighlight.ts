/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * Carrying a body-search match through to the opened scene.
 *
 * A yellow number square tells the author *which* scene matched; this tells them
 * *where*. Without it, body scope finds a hit in sixty thousand words of prose
 * and then leaves them to find it again by eye.
 */

import { TFile, type App } from 'obsidian';
import { extractBodyAfterFrontmatter } from '../utils/frontmatterDocument';
import { bodyEvidence } from './SceneBodyIndex';
import type { TimelineSearchState } from './searchState';
import type { OpenMatchHighlight } from '../utils/fileUtils';

export interface Passage {
    content: string;
    range: [number, number];
}

/** Re-anchor to the same surrounding prose. Never silently move to a different occurrence. */
export function resolvePassage(content: string, ranges: Array<[number, number]>, selected: Passage) {
    const [start, end] = selected.range;
    if (content === selected.content) return ranges.find(([a, b]) => a === start && b === end);
    const quote = selected.content.slice(start, end);
    const before = selected.content.slice(Math.max(0, start - 36), start);
    const after = selected.content.slice(end, end + 36);
    const candidates = ranges.filter(([a, b]) => content.slice(a, b) === quote &&
        content.slice(0, a).endsWith(before) && content.slice(b, b + after.length) === after);
    return candidates.length === 1 ? candidates[0] : undefined;
}

export async function readPassages(app: App, file: TFile, evidence: string[]) {
    const content = await app.vault.cachedRead(file);
    const cache = app.metadataCache.getFileCache(file);
    const frontmatterBounds = cache?.frontmatterPosition
        ? { position: cache.frontmatterPosition }
        : (cache?.frontmatter ?? {});
    const body = extractBodyAfterFrontmatter(content, frontmatterBounds);
    return { content, bodyStart: content.length - body.length, ...bodyEvidence(content, body, evidence) };
}

/**
 * Build the highlight for a scene about to be opened, or `undefined` when there
 * is nothing to mark.
 *
 * Returns `undefined` — rather than an empty match list — when the evidence has
 * been edited away, so the scene opens normally instead of with a highlight
 * state that marks nothing.
 */
export async function buildSearchHighlight(
    app: App,
    file: TFile,
    search: TimelineSearchState,
    selected?: Passage
): Promise<OpenMatchHighlight | undefined> {
    if (!search.active) return undefined;

    const hit = search.hits.get(file.path);
    // Timeline-field hits carry no evidence: the match is already visible on the
    // timeline and in the hover synopsis, so there is nothing to point at in the
    // prose.
    if (!hit || hit.evidence.length === 0) return undefined;

    try {
        const { content, matches, occurrences } = await readPassages(app, file, hit.evidence);
        if (!matches.length) return undefined;
        if (!selected) return { content, matches };
        const target = resolvePassage(content, occurrences, selected);
        return target ? { content, matches, target } : undefined;
    } catch (error) {
        // Opening the scene matters more than highlighting inside it.
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[Search] Could not build highlight for "${file.path}": ${message}`);
        return undefined;
    }
}
