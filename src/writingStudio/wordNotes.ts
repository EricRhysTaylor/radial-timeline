import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { isClosed, locate, type ReviewMark } from './reviewModel';

export function shareable(marks: readonly ReviewMark[]) {
    return marks.filter(mark => mark.kind !== 'reference' && !isClosed(mark));
}

// Use an explicit allow-list. Paths, pass title, IDs of notes, local tags,
// receipts and source Markdown have no place in a Word comment.
export function wordComment(mark: ReviewMark, kind: string): string {
    if (mark.kind === 'reference' || isClosed(mark)) throw new Error('Private mark');
    return printedComment(mark, kind);
}

// A reply may arrive after the author closed the mark.
export function printedComment(mark: ReviewMark, kind: string) {
    // A bare Cut, Expand or Condense still needs a complete prompt.
    const detail = mark.kind === 'edit' ? mark.replacement : mark.note.trim() ? '' : mark.quote;
    return ['Studio', kind, detail, mark.note]
        .map(value => value.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
}

export type WordNote = { mark: ReviewMark; text: string };
export type WordScene = { heading: string; notes: WordNote[] };

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const elements = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS(W, tag));
const visible = (p: Element) => elements(p, 't').map(t => t.textContent).join('');

// Pandoc smartens punctuation and folds runs of whitespace. Keep the offsets
// into the rendered Word runs so a match never edits manuscript characters.
function normalized(value: string) {
    const offsets: number[] = [];
    let text = '';
    for (const m of value.matchAll(/\s+|\.\.\.|---?|[\s\S]/g)) {
        offsets.push(m.index);
        const s = m[0];
        text += /^\s/.test(s) ? ' ' : s === '...' ? '…' : s === '---' ? '—' : s === '--' ? '–'
            : s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    }
    offsets.push(value.length);
    return { text, offsets };
}

export function wordRange(text: string, mark: ReviewMark) {
    if (!mark.quote) {
        const first = /\S+/.exec(text);
        return first && { from: first.index, to: first.index + first[0].length };
    }
    const doc = normalized(text);
    const quote = normalized(mark.quote).text;
    const start = locate(doc.text, { quote, prefix: normalized(mark.prefix).text, suffix: normalized(mark.suffix).text });
    return start === null ? null : { from: doc.offsets[start], to: doc.offsets[start + quote.length] };
}

// Split a plain text run at a boundary, carrying its character style across
// both halves. Never clone fields, drawings, bookmarks or other run content.
function boundary(node: Element, at: number, end: boolean, error: Error) {
    const run = node.parentElement;
    if (!run || run.localName !== 'r' || run.parentElement?.localName !== 'p') throw error;
    const text = node.textContent ?? '';
    if (!at || at === text.length) return run;
    if (Array.from(run.children).some(el => el !== node && el.localName !== 'rPr')) throw error;
    const right = run.cloneNode(true) as Element; // SAFE: clone of the validated Word run.
    elements(right, 't')[0].textContent = text.slice(at);
    node.textContent = text.slice(0, at);
    run.after(right);
    return end ? run : right;
}

function place(doc: XMLDocument, paragraphs: Element[], note: WordNote, id: string, error: Error) {
    let text = '';
    const spans: { node: Element; start: number; end: number }[] = [];
    for (const p of paragraphs) {
        if (text) text += '\n\n';
        for (const node of elements(p, 't')) {
            const start = text.length;
            text += node.textContent;
            spans.push({ node, start, end: text.length });
        }
    }
    const range = wordRange(text, note.mark);
    const a = range && spans.find(s => s.start <= range.from && range.from < s.end);
    const b = range && spans.find(s => s.start < range.to && range.to <= s.end);
    if (!range || !a || !b) throw error;
    const marker = (name: string) => {
        const el = doc.createElementNS(W, 'w:' + name);
        el.setAttributeNS(W, 'w:id', id);
        return el;
    };
    // End first so both boundaries may safely land inside the same run.
    const ref = doc.createElementNS(W, 'w:r');
    ref.append(marker('commentReference'));
    boundary(b.node, range.to - b.start, true, error).after(marker('commentRangeEnd'), ref);
    boundary(a.node, range.from - a.start, false, error).before(marker('commentRangeStart'));
}

// Only process the Word file just made (by Pandoc, or by markdownToWord on a
// tablet), before it is saved. Its package already registers the comments part.
export function addWordNotes(bytes: Uint8Array, scenes: WordScene[], author: string, failed: (note?: WordNote) => Error) {
    const parts = unzipSync(bytes);
    function read(name: string) {
        if (!parts[name]) throw failed();
        const doc = new DOMParser().parseFromString(strFromU8(parts[name]), 'application/xml');
        if (doc.querySelector('parsererror')) throw failed();
        return doc;
    }
    const doc = read('word/document.xml');
    const comments = read('word/comments.xml');
    if (elements(comments, 'comment').length || elements(doc, 'commentReference').length) throw failed();
    const paragraphs = elements(doc, 'p');
    const starts: number[] = [];
    const headings = new Set(scenes.map(s => s.heading));
    for (const [i, p] of paragraphs.entries()) {
        if (headings.has(visible(p))) starts.push(i);
    }
    if (starts.length !== scenes.length) throw failed();
    let serial = 0;
    for (const [index, scene] of scenes.entries()) {
        if (visible(paragraphs[starts[index]]) !== scene.heading) throw failed();
        const body = paragraphs.slice(starts[index] + 1, starts[index + 1]);
        for (const note of scene.notes) {
            const id = String(++serial);
            place(doc, body, note, id, failed(note));
            const comment = comments.createElementNS(W, 'w:comment');
            comment.setAttributeNS(W, 'w:id', id);
            comment.setAttributeNS(W, 'w:author', author);
            comment.setAttributeNS(W, 'w:date', new Date().toISOString());
            const p = comments.createElementNS(W, 'w:p');
            const run = comments.createElementNS(W, 'w:r');
            const t = comments.createElementNS(W, 'w:t');
            t.textContent = note.text;
            run.append(t);
            p.append(run);
            comment.append(p);
            comments.documentElement.append(comment);
        }
    }
    if (!serial) throw failed();
    const xml = new XMLSerializer();
    parts['word/document.xml'] = strToU8(xml.serializeToString(doc));
    parts['word/comments.xml'] = strToU8(xml.serializeToString(comments));
    return zipSync(parts);
}
