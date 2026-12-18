/*
 * Chronologue draws its backdrop bands under the names Backdrop and
 * MicroBackdrop, so no subplot may take them (Eric, 2026-12-12: "Reserve the
 * name"). Every way of naming a subplot refuses them, in any letter case.
 */
import { describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { isReservedSubplotName, subplotNameProblem } from './SubplotCreation';
import { renameProblem } from '../modals/ManageSubplotsModal';
import { CanvasNewSubplotModal } from '../timetable/CanvasNewSubplotModal';
import { BookDesignerModal } from '../modals/BookDesignerModal';

const RESERVED_MESSAGE = 'The timeline uses the name Backdrop for its backdrop ring. Choose another name.';

describe('reserved subplot names', () => {
    it('reserves Backdrop and MicroBackdrop in any letter case, and nothing else', () => {
        for (const name of ['Backdrop', 'backdrop', ' BACKDROP ', 'MicroBackdrop', 'microbackdrop']) {
            expect(isReservedSubplotName(name)).toBe(true);
        }
        for (const name of ['Backdrops', 'The Backdrop', 'Micro Backdrop', 'Main Plot', '']) {
            expect(isReservedSubplotName(name)).toBe(false);
        }
    });

    it('Create subplot refuses them', () => {
        expect(subplotNameProblem('Backdrop', ['Main Plot'])).toEqual({ kind: 'reserved' });
    });

    it('the Subplot Manager will not rename a subplot to them', () => {
        expect(renameProblem('Backdrop', () => false)).toBe(RESERVED_MESSAGE);
        expect(renameProblem('MicroBackdrop', () => false)).toContain('MicroBackdrop');
        expect(renameProblem('Courtship', () => false)).toBeNull();
    });

    it('the Timetable\'s new subplot refuses them', () => {
        const modal = new CanvasNewSubplotModal({} as App, {
            bookTitle: 'Book', directory: [], plugin: {} as RadialTimelinePlugin, palette: () => [], name: 'Backdrop', confirm: 'Choose', onChoose: () => undefined,
        });
        expect((modal as unknown as { nameProblem: () => string | null }).nameProblem()).toBe(RESERVED_MESSAGE);
    });

    it('Scene Builder finds one in its subplot list, so Create Book stays open and writes nothing', () => {
        const plugin = { settings: { books: [{ id: 'b1', title: 'Storm', sourceFolder: 'Storm' }], activeBookId: 'b1', actCount: 3 } } as unknown as RadialTimelinePlugin; // SAFE: the name check reads only the subplot list
        const designer = new BookDesignerModal({} as App, plugin);
        const set = (list: string) => {
            Object.assign(designer, { draft: { subplots: list.split('\n') } });
        };
        set('Main Plot\nbackdrop\nRomance');
        expect(designer.reservedSubplotName()).toBe('backdrop');
        set('Main Plot\nRomance');
        expect(designer.reservedSubplotName()).toBeNull();
    });
});
