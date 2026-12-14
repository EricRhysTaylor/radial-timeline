import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { capturePassage, formatMarkerExport, locatePassage, ManuscriptMarker, readMarker } from './model';
import { rebaseVaultPath } from '../utils/pathScope';
import { resolveCapture } from './sceneContext';

const now = '2026-12-08T12:00:00.000Z';
const marker: ManuscriptMarker = {
    schemaVersion: 1, id: 'mrk_0123abcd', bookFolder: 'Books/Second', sourceSceneId: 'scn_1',
    linkedSceneId: null, note: 'Keep [the clue] private.', createdAt: now, updatedAt: now,
};

describe('manuscript marker passages', () => {
    it('finds the selected occurrence using context, even after upstream paragraphs are inserted', () => {
        const body = 'First she sees the key. Later, they find the key in a broken lock.';
        const from = body.lastIndexOf('the key');
        const anchor = capturePassage(body, from - 1, from + 'the key '.length)!;
        const added = 'The storm passes.\n';
        expect(anchor.excerpt).toBe('the key');
        expect(locatePassage(added + body, anchor)).toEqual([added.length + from, added.length + from + 7]);
        expect(locatePassage(body.replace('the key in a broken lock', 'a new key in a broken lock'), anchor)).toBeNull();
    });

    it('maps a selection back to its original offsets after an LF to CRLF change', () => {
        const body = 'After lunch.\nShe finds\nthe key\nunder a plate.';
        const start = body.indexOf('She finds');
        const end = body.indexOf('\nunder');
        const anchor = capturePassage(body, start, end)!;
        const crlf = body.replace(/\n/g, '\r\n');
        const result = locatePassage(crlf, anchor)!;
        expect(crlf.slice(...result)).toBe('She finds\r\nthe key');
    });

    it('returns no match for repeated passages with identical context', () => {
        const context = 'x'.repeat(40);
        const block = context + 'the key' + context;
        const anchor = capturePassage(block, 40, 47)!;
        expect(locatePassage(block + '\n\n' + block, anchor)).toBeNull();
        expect(capturePassage('a   b', 1, 4)).toBeUndefined();
        expect(capturePassage('a'.repeat(240), 0, 240)?.excerpt.length).toBe(200);
    });
});

describe('manuscript marker identity', () => {
    const file = Object.assign(Object.create(TFile.prototype), { path: 'Books/Second/01 Arrival.md', basename: '01 Arrival' }) as TFile;
    const other = Object.assign(Object.create(TFile.prototype), { path: 'Books/Second/02 A clue.md', basename: '02 A clue' }) as TFile;
    function setup(id?: string, duplicate = false, overlap = false) {
        const books = [
            { id: 'first', sourceFolder: 'Books/First' },
            { id: 'second', sourceFolder: 'Books/Second' },
        ];
        if (overlap) books.push({ id: 'parent', sourceFolder: 'Books' });
        return {
            settings: { books, activeBookId: 'first' },
            app: {
                vault: { getMarkdownFiles: () => [file, other] },
                metadataCache: { getFileCache: (note: TFile) => ({
                    frontmatter: { Class: note === file ? 'Scene' : 'Sketch', ID: note === file || duplicate ? id : 'other' },
                }) },
            },
        } as unknown as RadialTimelinePlugin;
    }

    it('uses the edited file’s book instead of the book on the wheel', () => {
        expect(resolveCapture(setup('scn_test'), file)).toEqual({ bookId: 'second', bookFolder: 'Books/Second', sourceSceneId: 'scn_test' });
    });

    it('rejects a missing ID, an ID shared by a sketch, and overlapping books', () => {
        expect(() => resolveCapture(setup(), file)).toThrow('unique ID');
        expect(() => resolveCapture(setup('scn_test', true), file)).toThrow('“02 A clue” has the same ID as this scene');
        expect(() => resolveCapture(setup('scn_test', false, true), file)).toThrow('more than one');
    });
});

describe('portable marker data', () => {
    it('rebases a book when a parent folder moves and leaves similar names alone', () => {
        expect(rebaseVaultPath('Books/Second', 'Books', 'Drafts')).toBe('Drafts/Second');
        expect(rebaseVaultPath('Books New/Second', 'Books', 'Drafts')).toBe('Books New/Second');
    });

    it('rejects corrupt, misnamed or unsupported records independently', () => {
        expect(readMarker(JSON.stringify(marker), marker.id + '.json')).toEqual(marker);
        expect(() => readMarker('bad JSON', marker.id + '.json')).toThrow();
        expect(() => readMarker(JSON.stringify(marker), 'mrk_12345678.json')).toThrow();
        expect(() => readMarker(JSON.stringify({ ...marker, schemaVersion: 2 }), marker.id + '.json')).toThrow();
    });

    it('exports author text and passage as literal Markdown and keeps manuscript order', () => {
        const snapshot = formatMarkerExport('A Study', 'Generated snapshot.', 'Linked scene', [
            { marker: { ...marker, anchor: { excerpt: 'The *blue* key', prefix: '', suffix: '' } }, source: '01 Arrival', linked: '10 Reveal' },
            { marker, source: '02 Departure' },
        ]);
        expect(snapshot.indexOf('01 Arrival')).toBeLessThan(snapshot.indexOf('02 Departure'));
        expect(snapshot).toContain('> The \\*blue\\* key');
        expect(snapshot).toContain('Keep \\[the clue\\] private\\.');
        expect(snapshot).toContain('Linked scene · 10 Reveal');
    });

    it('escapes Markdown layout, comments, math, and entities in marker notes', () => {
        const snapshot = formatMarkerExport('A Study', 'Snapshot.', 'Linked scene', [
            { marker: { ...marker, note: '--- - inspect %%secret%% and $x$ &copy;' }, source: 'Scene' },
        ]);
        expect(snapshot).toContain('\\-\\-\\- \\- inspect \\%\\%secret\\%\\% and \\$x\\$ \\&copy\\;');
    });
});
