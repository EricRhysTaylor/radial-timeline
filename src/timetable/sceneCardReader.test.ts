import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MarkdownView, type App, type TFile } from 'obsidian';
import { cascade, cascadeNode, splitTop } from '../../tests/helpers/cssCascade';
import { markdownLinkTarget, openScenePopout, readerOffset, readerSentence, renderReaderText } from './sceneCardReader';

vi.mock('../utils/fileUtils', () => ({ revealHighlight: vi.fn() }));

describe('scene card navigation', () => {
    it('finds the hovered sentence by position, even when sentences repeat', () => {
        const text = 'Mr. Bennet smiled. Mr. Bennet smiled!\nA new line.';
        const first = readerSentence(text, text.indexOf('smiled'))!;
        expect(text.slice(first.start, first.end)).toBe('Mr. Bennet smiled.');
        const second = readerSentence(text, text.lastIndexOf('smiled'))!;
        expect(text.slice(second.start, second.end)).toBe('Mr. Bennet smiled!');
        expect(second.start).toBeGreaterThan(0);
        expect(readerSentence(text, text.indexOf('\n'))).toBeNull();
    });
    it('keeps the last sentence when the text ends on an abbreviation', () => {
        const text = 'She left. Then she called the Dr.';
        const last = readerSentence(text, text.indexOf('called'))!;
        expect(text.slice(last.start, last.end)).toBe('Then she called the Dr.');
    });
    it('does not open a stale snapshot', async () => {
        const getLeaf = vi.fn();
        const app = { vault: { read: async () => 'changed' }, workspace: { getLeaf } } as unknown as App;
        expect(await openScenePopout(app, {} as TFile, {} as Document, 'old', 4)).toBe(false);
        expect(getLeaf).not.toHaveBeenCalled();
    });

    it('opens an exact character position in a separate window', async () => {
        const content = 'one word and another word';
        const editor = { getValue: () => content, offsetToPos: vi.fn((offset: number) => ({ line: 0, ch: offset })),
            focus: vi.fn(), setCursor: vi.fn(), scrollIntoView: vi.fn() };
        const view = Object.assign(new MarkdownView(), { editor, containerEl: { ownerDocument: { defaultView: null } } });
        const leaf = { view, openFile: vi.fn(), getViewState: vi.fn() };
        const workspace = { getLeavesOfType: () => [], getLeaf: vi.fn(() => leaf), revealLeaf: vi.fn(), setActiveLeaf: vi.fn() };
        const app = { vault: { read: async () => content }, workspace } as unknown as App;
        expect(await openScenePopout(app, {} as TFile, {} as Document, content, 21)).toBe(true);
        expect(workspace.getLeaf).toHaveBeenCalledWith('window');
        expect(editor.offsetToPos).toHaveBeenCalledWith(21);
        expect(editor.setCursor).toHaveBeenCalledWith({ line: 0, ch: 21 });
    });

    // A scene from Scrivener or Windows keeps "\r\n" on disk; the editor shows "\n".
    it('opens the clicked sentence in a scene saved with Windows line endings', async () => {
        const disk = 'First line.\r\nSecond line.\r\nThird line.';
        const shown = 'First line.\nSecond line.\nThird line.';
        const editor = { getValue: () => shown, offsetToPos: vi.fn((offset: number) => ({ line: 0, ch: offset })),
            focus: vi.fn(), setCursor: vi.fn(), scrollIntoView: vi.fn() };
        const view = Object.assign(new MarkdownView(), { editor, containerEl: { ownerDocument: { defaultView: null } } });
        const leaf = { view, openFile: vi.fn(), getViewState: vi.fn() };
        const workspace = { getLeavesOfType: () => [], getLeaf: vi.fn(() => leaf), revealLeaf: vi.fn(), setActiveLeaf: vi.fn() };
        const app = { vault: { read: async () => disk }, workspace } as unknown as App;
        const third = disk.indexOf('Third');
        expect(await openScenePopout(app, {} as TFile, {} as Document, disk, third)).toBe(true);
        expect(editor.offsetToPos).toHaveBeenCalledWith(shown.indexOf('Third'));
        // A passage ending on a line break ends on the editor's own line break.
        const { revealHighlight } = await import('../utils/fileUtils');
        await openScenePopout(app, {} as TFile, {} as Document, disk, 0, disk.indexOf('\n'));
        expect(vi.mocked(revealHighlight).mock.lastCall?.[2].matches).toEqual([[0, shown.indexOf('\n')]]);
    });

    it('reads a Markdown link written with %20 as the note it names', () => {
        expect(markdownLinkTarget('My%20Note.md')).toBe('My Note.md');
        expect(markdownLinkTarget('Chapter%201.md#The%20storm')).toBe('Chapter 1.md#The storm');
        expect(markdownLinkTarget('100% done.md')).toBe('100% done.md');
        expect(markdownLinkTarget('https://example.com/a%20b')).toBe('https://example.com/a%20b');
    });

    it('opens a card-back link written with %20 without making a new note', () => {
        const shown: string[] = [];
        const anchors: Array<{ text: string; onclick: ((event: unknown) => void) | null; setAttribute: () => void }> = [];
        const reader = {
            replaceChildren: vi.fn(), appendChild: (node: { text: string }) => shown.push(node.text),
            ownerDocument: { createTextNode: (text: string) => ({ text }) },
            createEl: (_tag: string, options: { text: string }) => { const anchor = { text: options.text, onclick: null, setAttribute: vi.fn() }; anchors.push(anchor); shown.push(options.text); return anchor; },
        } as unknown as HTMLElement;
        const openLinkText = vi.fn();
        const app = { workspace: { openLinkText } } as unknown as App;
        renderReaderText(reader, 'See [the map](Places/Old%20Mill.md) first.', app, { path: 'Scene 1.md' } as TFile);
        anchors[0].onclick!({ stopPropagation: vi.fn(), preventDefault: vi.fn() });
        expect(openLinkText).toHaveBeenCalledWith('Places/Old Mill.md', 'Scene 1.md');
        // The card still shows the scene's own characters, so offsets stay exact.
        expect(shown.join('')).toBe('See [the map](Places/Old%20Mill.md) first.');
    });

    it('uses the clicked character location, not the first occurrence of a repeated word', () => {
        const node = {};
        const caret = { offsetNode: node, offset: 18 };
        const before = { selectNodeContents: vi.fn(), setEnd: vi.fn(), toString: () => 'word and then word' };
        const reader = { contains: (value: unknown) => value === node, ownerDocument: {
            caretPositionFromPoint: () => caret, createRange: () => before,
        } } as unknown as HTMLElement;
        expect(readerOffset(reader, 10, 20)).toBe(18);
        expect(before.setEnd).toHaveBeenCalledWith(node, 18);
    });

    it('places no cursor, without an error, on an Obsidian installer older than Chromium 128', () => {
        const reader = { contains: () => true, ownerDocument: { createRange: vi.fn() } } as unknown as HTMLElement;
        expect(readerOffset(reader, 10, 20)).toBeNull();
    });
});

describe('the back of a turned-over panel', () => {
    // Eric, 2026-12-01: the back shows only the scene text, its two buttons and the paragraph rail.
    const css = readFileSync(resolve(process.cwd(), 'src/styles/timetable.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(match => ({ selectors: splitTop(match[1], ','), body: match[2] }));
    const turned = '.ert-timetable .ert-timetable-panels__panel.is-reader-open';
    const back = `${turned} > .ert-timetable-panels__reader`;

    it('hides the whole front in one rule, whatever the panel size, picture or state', () => {
        expect(rules.find(rule => rule.selectors.includes(turned))?.body).toMatch(/visibility:\s*hidden/);
        expect(rules.find(rule => rule.selectors.includes(back))?.body).toMatch(/visibility:\s*visible/);
        // Being read, it stays at full strength when the subplot key fades the panels around it.
        expect(rules.find(rule => rule.selectors.includes(turned))?.body).toMatch(/opacity:\s*1\b/);
        // No case-by-case patches: the turned-over state styles nothing but the panel and its back.
        // The one exception: a drop on a turned-over panel marks its back (border and bar), without showing any front layer.
        const dropOnBack = `${turned}:is(.ert-timetable__drop-before, .ert-timetable__drop-after) > .ert-timetable-panels__reader`;
        const turnedRules = rules.flatMap(rule => rule.selectors).filter(selector => selector.includes('is-reader-open'));
        expect(turnedRules.sort()).toEqual([turned, back, dropOnBack].sort());
        const body = rules.find(rule => rule.selectors.includes(dropOnBack))?.body ?? '';
        expect(body).toContain('border-color: var(--interactive-accent)');
        expect(body).not.toMatch(/visibility|display/);
    });

    it.each([['before', '-1'], ['after', '1']])('marks the %s edge on rows, cards and open readers', (side, sign) => {
        const table = cascadeNode('div', 'ert-timetable');
        const drop = 'ert-timetable__drop-' + side;
        const props = ['--_drop-side', 'box-shadow'];
        const row = { '--_drop-side': sign, 'box-shadow': 'inset 0 calc(-3px * var(--_drop-side)) var(--interactive-accent)' };
        expect(cascade([table, cascadeNode('tr', 'ert-timetable__row', drop)], props).won).toEqual(row);
        const card = cascadeNode('div', 'ert-timetable__row', 'ert-timetable-panels__panel', 'is-out-of-ring', drop);
        expect(cascade([table, cascadeNode('div', 'ert-timetable-panels', 'is-outline'), card], props).won).toEqual(row);
        const panels = [table, cascadeNode('div', 'ert-timetable-panels')];
        expect(cascade([...panels, card], [...props, 'opacity']).won).toEqual({
            '--_drop-side': sign, opacity: '1', 'box-shadow': 'calc(9px * var(--_drop-side)) 0 0 -3px var(--interactive-accent)',
        });
        const open = cascadeNode('div', ...card.classes, 'is-reader-open');
        const reader = cascadeNode('div', 'ert-timetable-panels__reader');
        expect(cascade([...panels, open, reader], ['box-shadow', 'border-left-color', 'visibility']).won).toEqual({
            'box-shadow': 'inset calc(-5px * var(--_drop-side)) 0 var(--interactive-accent)',
            'border-left-color': 'var(--interactive-accent)', visibility: 'visible',
        });
    });

    it('lets nothing but the back opt back into view', () => {
        // The Table's hover controls are the only other elements that do, and they never appear in a panel.
        const visible = rules.filter(rule => /visibility:\s*visible/.test(rule.body)).flatMap(rule => rule.selectors);
        expect(visible.filter(selector => selector !== back && !/ \.ert-timetable__(due-steps|select)$/.test(selector))).toEqual([]);
    });
});
