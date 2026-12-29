import { describe, expect, it } from 'vitest';
import { privateTask, sameMarker, taskProvider } from './markerTask';
import type { ManuscriptMarker } from './model';

const marker: ManuscriptMarker = {
    schemaVersion: 1, id: 'mrk_one', bookFolder: 'Book', sourceSceneId: 'scn_one', linkedSceneId: 'scn_other',
    note: 'private detail', anchor: { excerpt: 'text', prefix: 'prefix', suffix: 'suffix' }, createdAt: '', updatedAt: ''
};

describe('Editorialist private tasks', () => {
    it('hands off only the new wording and scoped references', () => {
        expect(privateTask(marker, '  Check the timeline  ')).toEqual({
            text: 'Check the timeline', markerId: 'mrk_one', sceneId: 'scn_one', bookFolder: 'Book'
        });
    });
    it('stops on deleted, moved, reattached or duplicate markers', () => {
        expect(sameMarker([marker], marker)).toBe(true);
        for (const records of [[], [marker, marker], [{ ...marker, bookFolder: 'Other' }], [{ ...marker, sourceSceneId: 'new' }]]) {
            expect(sameMarker(records, marker)).toBe(false);
        }
    });
    it('leaves the action out for missing and older versions', () => {
        expect(taskProvider({} as never)).toBeUndefined();
        expect(taskProvider({ plugins: { plugins: { editorialist: {} } } } as never)).toBeUndefined();
    });
});
