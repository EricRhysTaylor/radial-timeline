/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Reading one file that holds a whole book. Import a manuscript and the older
 * Manuscript import both read it here, so neither can lose a chapter the other
 * keeps. Nothing here writes.
 */

import { getFrontMatterInfo, parseYaml } from 'obsidian';
import { t } from '../../i18n';
import { countWords } from '../../utils/text';
import { fileExtension } from '../importFlow';
import type { ManuscriptModel } from './manuscriptModel';
import { stripFrontmatter } from './mdAdapter';
import { allDivisions, divisionsToModel } from './singleFileAdapter';

/** Text of one file that may not belong to the book. The review shows it, and the author keeps it or leaves it out. */
export interface DoubtfulText {
    kind: 'before' | 'first' | 'repeat' | 'contents' | 'properties';
    /** A guess, and only for the switch: it starts out of the book. The author sees it either way. */
    startsOut: boolean;
    /** The scenes it became, by their place in the files. */
    scenes: number[];
    /** The heading it is under, when it has one to show. */
    heading: string;
    text: string;
    words: number;
}

export interface OneFileReading {
    /** One scene for each piece of the file, in order. */
    model: ManuscriptModel;
    doubts: DoubtfulText[];
}

export function frontmatterOf(content: string): Record<string, unknown> | null {
    const info = getFrontMatterInfo(content);
    if (!info.exists) return null;
    try {
        const parsed: unknown = parseYaml(info.frontmatter);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null; // SAFE: checked to be a plain object
    } catch {
        return null; // Properties that are not valid YAML: the note's text still reads.
    }
}

/** Properties Obsidian can't read either, such as "Mood: calm: or not". */
export function hasUnreadableProperties(content: string): boolean {
    return !!getFrontMatterInfo(content).frontmatter?.trim() && frontmatterOf(content) === null;
}

/** A contents list repeats the headings of several chapters, with next to nothing under each. */
const CONTENTS = { entries: 3, words: 12 };

/** A line that ends as a sentence does. A page number, a chapter's name or a property hardly ever does. */
const hasSentence = (text: string): boolean => /[.!?…]["'”’)*_]*\s*$/m.test(text);

const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE = /\(?\b\d{2,4}\)?[\s.-]{1,2}\d{3,4}[\s.-]\d{3,4}\b/;

/** A title page or a submission page: short, with how to reach the author. Any doubt keeps it in the book. */
const isTitlePage = (text: string): boolean => countWords(text) <= 60 && (EMAIL.test(text) || PHONE.test(text) && !hasSentence(text));

/**
 * One file that holds the whole book. Every word of it is read: text that may
 * not belong to the book is a scene too, and is named for the author to decide.
 */
export function readOneFile(sourceKind: ManuscriptModel['sourceKind'], name: string, content: string): OneFileReading {
    // Properties come off first, or a # among them would read as a heading. Any that can't be read stay in the text.
    const info = fileExtension(name) === 'md' ? getFrontMatterInfo(content) : null;
    const properties = info?.exists && !hasUnreadableProperties(content) ? info.frontmatter.trim() : null;
    const divisions = allDivisions(properties === null ? content : stripFrontmatter(content)).filter(({ body }) => body.trim());
    const pieces: Array<{ title: string | null; body: string; doubt: DoubtfulText['kind'] | null }> = [
        ...(properties ? [{ title: t('ui.oneDrop.fileProperties'), body: properties, doubt: 'properties' as const }] : []),
        ...divisions.map(piece => piece.doubt === 'before' ? { ...piece, title: t('ui.oneDrop.opening') } : piece),
    ];
    for (let start = 0; start < pieces.length; start++) {
        let end = start;
        while (pieces[end]?.doubt === 'repeat' && countWords(pieces[end].body) <= CONTENTS.words && !hasSentence(pieces[end].body)) end++;
        if (end - start >= CONTENTS.entries) for (const piece of pieces.slice(start, end)) piece.doubt = 'contents';
        start = Math.max(start, end - 1);
    }
    // The book's own title is often a heading, with the author's address under it.
    const first = pieces.find(piece => piece.doubt !== 'properties');
    if (first && first.doubt === null && first.title !== null && isTitlePage(first.body)) first.doubt = 'first';
    const isBook = pieces.some(piece => piece.doubt === null);
    const startsOut = ({ doubt, body }: typeof pieces[number]): boolean => doubt === 'contents' || doubt === 'properties'
        || isBook && (doubt === 'before' || doubt === 'first' || doubt === 'repeat') && isTitlePage(body);
    const doubts: DoubtfulText[] = [];
    pieces.forEach((piece, index) => {
        if (!piece.doubt) return;
        const words = countWords(piece.body);
        const list = doubts[doubts.length - 1];
        // A contents list is one thing to decide on.
        if (piece.doubt === 'contents' && pieces[index - 1]?.doubt === 'contents') {
            list.scenes.push(index);
            list.text += ` · ${piece.title}`;
            list.words += words;
            return;
        }
        doubts.push({ kind: piece.doubt, startsOut: startsOut(piece), scenes: [index], heading: piece.doubt === 'repeat' || piece.doubt === 'first' ? piece.title ?? '' : '', text: piece.doubt === 'contents' ? piece.title ?? '' : piece.body, words }); // SAFE: only a file without headings has a piece without a title, and nothing in it is in doubt
    });
    return { model: divisionsToModel(sourceKind, name, pieces), doubts };
}
