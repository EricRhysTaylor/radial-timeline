import { describe, expect, it } from 'vitest';
import { type App, TFile } from 'obsidian';
import { ReviewConflict, ReviewStore } from './reviewStore';
import { decisionFor, inMarginWindow, isClosed, type ReviewMark } from './reviewModel';
import { checkSource } from './reviewSource';
import { proseMap } from './reviewRanges';

const mark: ReviewMark = { id: 'one', sceneId: 'scn_aaaa1234', path: '2 Door.md', kind: 'edit',
    quote: 'She nearly stopped.', replacement: 'She paused.', position: 0, prefix: '', suffix: '',
    resolved: false, tags: ['Character arc'], note: 'Pacing' };

describe('Writing Studio handoff', () => {
    it.each(['*nearly*', '**nearly**', '_nearly_', '[nearly](note.md)', '[[Note|nearly]]'])('maps %s back to a complete source span', emphasis => {
        const source = 'She ' + emphasis + ' stopped.';
        const check = checkSource(source);
        expect(check(mark)).toMatchObject({ item: { quote: source }, formatted: true });
        expect(check({ ...mark, kind: 'question' })).toMatchObject({ item: { quote: source }, formatted: false });
        expect(check({ ...mark, quote: 'She near' }).blocked).toBe('formatting');
    });
    it('preserves surrounding emphasis on word replacement and includes it on a cut', () => {
        const check = checkSource('She *nearly* stopped.');
        expect(check({ ...mark, quote: 'nearly' }).item.quote).toBe('nearly');
        expect(check({ ...mark, kind: 'cut', quote: 'nearly' }).item.quote).toBe('*nearly*');
    });
    it('includes additional short scenes only while visible', () => {
        expect(inMarginWindow(5, 1, 1100, true)).toBe(true);
        expect(inMarginWindow(5, 1, 1100, false)).toBe(false);
        expect(inMarginWindow(5, 1, 640, true)).toBe(false);
    });
    it('reports every repeated and missing item independently', () => {
        const check = checkSource('Hi! Hi! She nearly stopped.');
        expect(['Hi!', 'Gone', mark.quote].map(quote => check({ ...mark, quote }).blocked)).toEqual(['repeated', 'changed', undefined]);
        expect(checkSource('Hi! *Hi!*')({ ...mark, quote: 'Hi!' }).blocked).toBe('repeated');
    });
    it('keeps known decisions after cleanup and allows local resolution of lost links', () => {
        const linked = { ...mark, receipt: { type: 'batch' as const, key: 'test' }, decision: 'accepted' };
        expect(decisionFor(linked, 'cleaned')).toBe('accepted');
        expect(decisionFor(linked, 'unavailable')).toBe('accepted');
        expect(isClosed({ ...linked, decision: 'unavailable', resolved: true })).toBe(true);
        expect(isClosed({ ...linked, decision: 'deferred' })).toBe(false);
    });
    it('maps a rendered selection across two paragraphs and ignores margin controls', () => {
        const node = (textContent: string) => ({ textContent, length: textContent.length });
        const a = node('She '), b = node('nearly'), c = node('stopped.');
        const block = (nodes: unknown[], pin = false) => ({ nodes, matches: () => pin });
        const prose = {
            children: [block([a, b]), block([c]), block([node('1')], true)],
            contains: () => true,
            ownerDocument: { createTreeWalker: (el: { nodes: unknown[] }) => {
                let i = 0;
                return { nextNode: () => el.nodes[i++] };
            } },
        } as unknown as HTMLElement;
        const map = proseMap(prose);
        expect(map.text).toBe('She nearly\n\nstopped.');
        expect(map.capture({ startContainer: a, startOffset: 2, endContainer: c, endOffset: 4,
            intersectsNode: () => true } as unknown as Range)?.quote).toBe('e nearly\n\nstop');
    });
});

describe('conflicting review writes', () => {
    it.each([true, false])('reloads without overwriting another author change (same note %s)', async same => {
        const file = new TFile('review.json');
        const data = { schemaVersion: 1, bookId: 'b', current: 'p', passes: [{ id: 'p', title: 'Draft', author: 'A', marks: [mark] }] };
        let raw = JSON.stringify(data);
        const app = { vault: { getFileByPath: () => file, getAbstractFileByPath: () => file, read: async () => raw,
            process: async (_: TFile, save: (source: string) => string) => { raw = save(raw); } } } as unknown as App;
        const store = new ReviewStore(app, 'b');
        await store.load();
        const next = { ...mark, id: same ? mark.id : 'two', note: 'My draft' };
        const before = same ? mark : undefined;
        raw = raw.replace('Pacing', 'Their version');
        await expect(store.saveMark('p', before, next, false)).rejects.toThrow(ReviewConflict);
        expect(raw).not.toContain('My draft');
        await store.saveMark('p', before, next, true);
        expect(store.pass?.marks.map(entry => entry.note)).toEqual(['Their version', 'My draft']);
        expect(new Set(store.pass?.marks.map(entry => entry.id)).size).toBe(2);
    });
});
