import { describe, expect, it, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ManuscriptMarker } from '../markers/model';
import { type Note } from './DesignerStore';
import { type Entry } from './designerIndex';
import { emptyContinuity, threadFor } from './designerModel';
import { canMoveSetup, SetupChecks } from './designerSetup';

function fixture() {
    const text = 'The compass pointed north.';
    const cachedRead = vi.fn(async () => text);
    const app = { vault: { cachedRead }, workspace: { iterateAllLeaves: () => {} } } as unknown as App;
    const file = { stat: { mtime: 1 } } as TFile;
    const source: Note = { id: 'scn_12345678', file, kind: 'Scene', book: 'one', plots: [], act: 1, synopsis: '' };
    const marker: ManuscriptMarker = {
        id: 'mrk_12345678', schemaVersion: 1, sourceSceneId: source.id!, linkedSceneId: 'scn_23456789',
        bookFolder: 'First', note: 'The compass', anchor: { excerpt: text, prefix: '', suffix: '' },
        createdAt: '2026-12-01T02:00:00Z', updatedAt: '2026-12-01T02:00:00Z',
    };
    const key = 'scn_34567890';
    const thread = threadFor(emptyContinuity(),key);
    const entry: Entry = { key, marker, source, title: marker.note, thread, targets: [], inherited: [], missing: [] };
    const checks = new SetupChecks();
    return { app, source, entry, marker, checks, cachedRead };
}

describe('Saga setup checks', () => {
    it('reads a shared source once and checks again after a revision or a repair', async () => {
        const { app, entry, source, marker, checks, cachedRead } = fixture();
        const second = { ...entry, marker: { ...marker, id: 'mrk_11111111' } };
        expect(await Promise.all([entry,second].map(e => checks.check(app,e)))).toEqual(['setup','setup']);
        await checks.check(app,entry);
        expect(cachedRead).toHaveBeenCalledTimes(1);
        source.file.stat.mtime++;
        cachedRead.mockResolvedValue('The compass pointed south.');
        expect(await checks.check(app,entry)).toBe('setupChanged');
        const anchor = { ...marker.anchor!, excerpt: 'The compass pointed south.' };
        expect(await checks.check(app,{ ...entry, marker: { ...marker, anchor } })).toBe('setup');
        expect(marker.anchor?.excerpt).toBe('The compass pointed north.');
    });
    it('distinguishes missing sources, whole-scene markers and temporary read errors', async () => {
        const { app, entry, marker, checks, cachedRead } = fixture();
        expect(await checks.check(app,{ ...entry, source: undefined })).toBe('setupMissing');
        expect(await checks.check(app,{ ...entry, marker: { ...marker, anchor: undefined } })).toBe('setup');
        expect(cachedRead).not.toHaveBeenCalled();
        cachedRead.mockRejectedValueOnce(new Error('unavailable'));
        expect(await checks.check(app,entry)).toBe('setupUnreadable');
        expect(await checks.check(app,entry)).toBe('setup');
    });
    it('excludes the existing setup, working note and continuations from move targets', () => {
        const { entry, source, marker } = fixture();
        entry.thread.links.push('scn_45678901');
        for (const id of [entry.key, marker.sourceSceneId, marker.linkedSceneId!, ...entry.thread.links, undefined]) {
            expect(canMoveSetup(entry,{ ...source,id })).toBe(false);
        }
        const other = { ...source, id: 'scn_99999999' };
        expect(canMoveSetup(entry,other)).toBe(true);
        expect(canMoveSetup(entry,{ ...other,kind: 'Sketch' })).toBe(false);
    });
});
