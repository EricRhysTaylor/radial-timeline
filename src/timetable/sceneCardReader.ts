import { MarkdownView, Notice, getFrontMatterInfo, type App, type TFile } from 'obsidian';
import { t } from '../i18n';
import { revealHighlight } from '../utils/fileUtils';

/** Keep the note's exact source characters so identical words navigate to their own positions. */
export function sceneBodyStart(source: string): number {
    const info = getFrontMatterInfo(source);
    return info.exists ? info.contentStart : 0;
}

/**
 * A Markdown link's target as a note name: `[x](My%20Note.md)` names "My Note.md".
 * Obsidian writes spaces this way; passed on encoded, opening it would make a new, empty note.
 */
export function markdownLinkTarget(target: string): string {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
    try { return decodeURIComponent(target); } catch { return target; } // A stray % is part of the name.
}

/** The editor holds "\n" line endings; a file written on Windows or by Scrivener may hold "\r\n". */
function editorText(source: string): string {
    return source.replace(/\r\n?/g, '\n');
}

/** Display the exact source, making ordinary note links usable without changing character offsets. */
export function renderReaderText(reader: HTMLElement, source: string, app: App, file: TFile): void {
    reader.replaceChildren();
    const links = /\[\[([^\]\n]+)\]\]|\[([^\]\n]+)\]\(([^)\n]+)\)/g;
    let start = 0;
    for (let match = links.exec(source); match; match = links.exec(source)) {
        if (source[match.index - 1] === '!') {
            links.lastIndex = match.index + 1;
            continue;
        }
        const index = match.index;
        reader.appendChild(reader.ownerDocument.createTextNode(source.slice(start, index)));
        const target = match[1]?.split('|')[0] ?? markdownLinkTarget(match[3]);
        const anchor = reader.createEl('a', { text: match[0], attr: { href: target } });
        if (/^https?:\/\//i.test(target)) {
            anchor.setAttribute('target', '_blank');
            anchor.setAttribute('rel', 'noopener noreferrer');
        }
        anchor.onclick = event => {
            event.stopPropagation();
            if (!/^https?:\/\//i.test(target)) {
                event.preventDefault();
                void app.workspace.openLinkText(target, file.path);
            }
        };
        start = index + match[0].length;
    }
    reader.appendChild(reader.ownerDocument.createTextNode(source.slice(start)));
}

/** Open or reuse a separate window showing this note, then select its exact source position. */
export async function openScenePopout(app: App, file: TFile, origin: Document, snapshot?: string, offset?: number, endOffset?: number): Promise<boolean> {
    const current = await app.vault.read(file);
    if (snapshot !== undefined && current !== snapshot) {
        new Notice(t('ui.timetable.panelReaderChanged'));
        return false;
    }
    let leaf = app.workspace.getLeavesOfType('markdown').find(candidate =>
        candidate.view instanceof MarkdownView && candidate.view.file?.path === file.path
        && candidate.getRoot() !== app.workspace.rootSplit && candidate.view.containerEl.ownerDocument !== origin);
    if (!leaf) {
        leaf = app.workspace.getLeaf('window');
        await leaf.openFile(file, { active: true, state: { mode: 'source' } });
    } else {
        const state = leaf.getViewState();
        await leaf.setViewState({ ...state, state: { ...state.state, mode: 'source' }, active: true });
    }
    await app.workspace.revealLeaf(leaf);
    app.workspace.setActiveLeaf(leaf, { focus: true });
    const view = leaf.view;
    if (view instanceof MarkdownView && offset !== undefined) {
        // The card's offsets count the file as read; the editor's count "\n" line endings.
        const source = snapshot ?? current;
        const text = editorText(source);
        // Each "\r" of a "\r\n" before the offset is one character the editor does not have.
        const toEditor = (at: number) => at - (source.slice(0, at + 1).match(/\r(?=\n)/g)?.length ?? 0);
        // A dirty editor may differ from disk; do not navigate to a misleading location.
        if (snapshot !== undefined && view.editor.getValue() !== text) {
            new Notice(t('ui.timetable.panelReaderChanged'));
            return false;
        }
        // Pop-out layout and the Markdown editor both attach asynchronously.
        const win = view.containerEl.ownerDocument.defaultView;
        if (win) await new Promise<void>(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())));
        const from = toEditor(offset);
        const position = view.editor.offsetToPos(Math.min(from, view.editor.getValue().length));
        view.editor.focus();
        view.editor.setCursor(position);
        view.editor.scrollIntoView({ from: position, to: position }, true);
        // Obsidian's editor scroll does not account for a long Properties block.
        await revealHighlight(app, file, { content: text, matches: [[from, endOffset !== undefined ? toEditor(endOffset) : from + 1]] });
    }
    return true;
}

/** Return a character offset in the source-preserving reader at a pointer position. */
export function readerOffset(reader: HTMLElement, x: number, y: number): number | null {
    const doc = reader.ownerDocument;
    // Chromium 128 added caretPositionFromPoint; an older Obsidian installer lacks it,
    // and the click then places no cursor rather than throwing.
    if (!('caretPositionFromPoint' in doc)) return null;
    const caret = doc.caretPositionFromPoint(x, y);
    if (!caret || !reader.contains(caret.offsetNode)) return null;
    const before = doc.createRange();
    before.selectNodeContents(reader);
    before.setEnd(caret.offsetNode, caret.offset);
    return before.toString().length;
}

let sentenceCache: { text: string; ranges: Array<{ start: number; end: number }> } | null = null;

/** Find the sentence containing a source offset, keeping repeated text distinct. */
export function readerSentence(text: string, offset: number): { start: number; end: number } | null {
    if (offset < 0 || offset >= text.length || /\s/.test(text[offset])) return null;
    if (sentenceCache?.text !== text) {
        const Segmenter = (Intl as unknown as { Segmenter: new (locale: undefined, options: { granularity: 'sentence' }) => { segment(input: string): Iterable<{ index: number; segment: string }> } }).Segmenter;
        const segmenter = new Segmenter(undefined, { granularity: 'sentence' });
        const ranges: Array<{ start: number; end: number }> = [];
        let sentenceStart = 0;
        for (const part of segmenter.segment(text)) {
            if (/\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Rev|St|Col|Gen|Capt|Lt|Sgt)\.\s*$/i.test(part.segment)) continue;
            const sentence = text.slice(sentenceStart, part.index + part.segment.length);
            const leading = sentence.length - sentence.trimStart().length;
            ranges.push({ start: sentenceStart + leading, end: sentenceStart + sentence.trimEnd().length });
            sentenceStart = part.index + part.segment.length;
        }
        // A text ending on an abbreviation ("...said Dr.") leaves its last sentence unclosed.
        const rest = text.slice(sentenceStart);
        if (rest.trim()) {
            const leading = rest.length - rest.trimStart().length;
            ranges.push({ start: sentenceStart + leading, end: sentenceStart + rest.trimEnd().length });
        }
        sentenceCache = { text, ranges };
    }
    return sentenceCache.ranges.find(range => offset >= range.start && offset < range.end) ?? null;
}

/** Highlight a sentence without replacing the text nodes used for navigation and selection. */
export function highlightReaderSentence(reader: HTMLElement, sentence: { start: number; end: number } | null): void {
    const win = reader.ownerDocument.defaultView;
    if (!win || !('highlights' in win.CSS) || !('Highlight' in win)) return;
    const highlights = win.CSS.highlights as unknown as { delete(name: string): void; set(name: string, highlight: Highlight): void };
    highlights.delete('ert-reader-sentence');
    if (!sentence) return;
    const walker = reader.ownerDocument.createTreeWalker(reader, NodeFilter.SHOW_TEXT);
    const range = reader.ownerDocument.createRange();
    let offset = 0;
    let started = false;
    while (walker.nextNode()) {
        const node = walker.currentNode as Text; // SAFE: the walker shows text nodes only (NodeFilter.SHOW_TEXT)
        const end = offset + node.length;
        if (!started && sentence.start < end) { range.setStart(node, sentence.start - offset); started = true; }
        if (started && sentence.end <= end) {
            range.setEnd(node, sentence.end - offset);
            highlights.set('ert-reader-sentence', new Highlight(range));
            break;
        }
        offset = end;
    }
}
