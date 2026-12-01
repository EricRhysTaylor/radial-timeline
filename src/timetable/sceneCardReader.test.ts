import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MarkdownView, type App, type TFile } from 'obsidian';
import { openScenePopout, readerOffset, readerSentence } from './sceneCardReader';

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

    it('uses the clicked character location, not the first occurrence of a repeated word', () => {
        const node = {};
        const selection = { startContainer: node, startOffset: 18 };
        const before = { selectNodeContents: vi.fn(), setEnd: vi.fn(), toString: () => 'word and then word' };
        const reader = { contains: (value: unknown) => value === node, ownerDocument: {
            caretRangeFromPoint: () => selection, createRange: () => before,
        } } as unknown as HTMLElement;
        expect(readerOffset(reader, 10, 20)).toBe(18);
        expect(before.setEnd).toHaveBeenCalledWith(node, 18);
    });
});

describe('the back of a turned-over panel', () => {
    // Eric, 2026-12-01: the back shows only the scene text, its two buttons and the paragraph rail.
    const css = readFileSync(resolve(process.cwd(), 'src/styles/timetable.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(match => ({ selectors: match[1].split(',').map(s => s.trim()), body: match[2] }));
    const turned = '.ert-timetable .ert-timetable-panels__panel.is-reader-open';
    const back = `${turned} > .ert-timetable-panels__reader`;

    it('hides the whole front in one rule, whatever the panel size, picture or state', () => {
        expect(rules.find(rule => rule.selectors.includes(turned))?.body).toMatch(/visibility:\s*hidden/);
        expect(rules.find(rule => rule.selectors.includes(back))?.body).toMatch(/visibility:\s*visible/);
        // Being read, it stays at full strength when the subplot key fades the panels around it.
        expect(rules.find(rule => rule.selectors.includes(turned))?.body).toMatch(/opacity:\s*1\b/);
        // No case-by-case patches: the turned-over state styles nothing but the panel and its back.
        // The one exception: a drop on a turned-over panel marks its back (border and bar), without showing any front layer.
        const dropOnBack = ['before', 'after'].map(side => `${turned}.ert-timetable__drop-${side} > .ert-timetable-panels__reader`);
        const turnedRules = rules.flatMap(rule => rule.selectors).filter(selector => selector.includes('is-reader-open'));
        expect(turnedRules.sort()).toEqual([turned, back, ...dropOnBack].sort());
        for (const selector of dropOnBack) {
            const body = rules.find(rule => rule.selectors.includes(selector))?.body ?? '';
            expect(body).toMatch(/border-color:\s*var\(--interactive-accent\)/);
            expect(body).not.toMatch(/visibility|display/);
        }
    });

    it('marks a drop target with a bar in the gap, at full strength even when faded', () => {
        // Eric, 2026-12-01: "dragging should make it clear where the drop is taking place."
        for (const [side, sign] of [['before', '-'], ['after', '']] as const) {
            const selector = `.ert-timetable .ert-timetable-panels:not(.is-outline) .ert-timetable-panels__panel.ert-timetable__drop-${side}`;
            const body = rules.find(rule => rule.selectors.includes(selector))?.body ?? '';
            expect(body).toMatch(new RegExp(`box-shadow:\\s*${sign}9px 0 0 -3px var\\(--interactive-accent\\)`));
            expect(body).toMatch(/opacity:\s*1\b/);
        }
    });

    it('lets nothing but the back opt back into view', () => {
        // The Table's hover controls are the only other elements that do, and they never appear in a panel.
        const visible = rules.filter(rule => /visibility:\s*visible/.test(rule.body)).flatMap(rule => rule.selectors);
        expect(visible.filter(selector => selector !== back && !/ \.ert-timetable__(due-steps|select)$/.test(selector))).toEqual([]);
    });
});
