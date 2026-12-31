/* A folder picker hands over hidden folders too; the import leaves them where they are, as a drop does. */
import { describe, expect, it } from 'vitest';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { pickedManuscript } from './droppedFiles';
import { readManuscript } from './readManuscript';

async function titlesFrom(paths: string[]): Promise<Array<string | null | undefined>> {
    const files = paths.map(path => Object.defineProperty(new File(['She left.'], path.slice(path.lastIndexOf('/') + 1)), 'webkitRelativePath', { value: path }));
    const reading = await readManuscript(await pickedManuscript(files as unknown as FileList).load()); // SAFE: the picker reads the list as an array
    if (reading.kind !== 'read') throw new Error(JSON.stringify(reading));
    return flattenScenes(reading.model).map(scene => scene.title);
}

describe('a folder chosen in the picker', () => {
    it('brings in nothing from a hidden folder', async () => {
        expect(await titlesFrom(['Book/01 Opening.md', 'Book/.trash/02 Deleted.md', 'Book/.obsidian/plugins/notes/03 Readme.md', 'Book/04 Ending.md'])).toEqual(['Opening', 'Ending']);
    });

    it('reads folders and names with a dot elsewhere', async () => {
        expect(await titlesFrom(['Book/1. Part One/01 Opening.md', 'Book/1. Part One/02 Mr. Hall.md'])).toEqual(['Opening', 'Mr. Hall']);
    });
});
