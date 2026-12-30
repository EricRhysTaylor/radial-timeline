import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { describe, expect, it } from 'vitest';
import type { App, TFile } from 'obsidian';
import { updateSceneWordCounts } from './manuscript';
import { frontmatterValues, readFrontmatterText } from './frontmatterText';

function makeApp(frontmatterByPath: Record<string, Record<string, unknown>>, writes: string[] = []): App {
    return {
        vault: {
            process: async (file: TFile, change: (content: string) => string) => {
                const lines = Object.entries(frontmatterByPath[file.path] ?? {}).map(([key, value]) => `${key}: ${String(value)}\n`);
                const text = readFrontmatterText(change(`---\n${lines.join('')}---\nProse.\n`));
                frontmatterByPath[file.path] = text ? frontmatterValues(text) : {};
                writes.push(file.path);
            }
        }
    } as unknown as App;
}

/** One scene note as text: what it holds after an export counts 22 words in it. */
async function noteAfter(content: string, mappings?: Record<string, string>, savedMappings?: Record<string, string>): Promise<string> {
    let note = content;
    const file = makeFile('Story/1 Scene.md');
    const app = {
        vault: { process: async (_file: TFile, change: (text: string) => string) => { note = change(note); } },
        // Obsidian's own property writer drops comments, as this one does.
        fileManager: {
            processFrontMatter: async (_file: TFile, change: (fm: Record<string, unknown>) => void) => {
                const text = readFrontmatterText(note);
                if (!text) return;
                const values = frontmatterValues(text);
                change(values);
                note = text.open + Object.entries(values).map(([key, value]) => `${key}: ${String(value)}\n`).join('') + text.tail;
            },
        },
    } as unknown as App;
    await updateSceneWordCounts(app, [file], [{ title: 'scene', bodyText: '', wordCount: 22 }], mappings, savedMappings);
    return note;
}

describe('updateSceneWordCounts', () => {
    it('skips an unchanged scene count, including a custom field casing', async () => {
        const file = makeFile('Story/1 Scene.md');
        const writes: string[] = [];
        const app = makeApp({ [file.path]: { Class: 'Scene', words: 22 } }, writes);
        expect(await updateSceneWordCounts(app, [file], [{ title: 'scene', bodyText: '', wordCount: 22 }])).toBe(0);
        expect(writes).toEqual([]);
    });

    it('updates scene notes and skips matter/beat classes without deleting fields', async () => {
        const matterFile = makeFile('Story/0.01 Front Matter.md');
        const sceneFile = makeFile('Story/1 Scene.md');
        const beatFile = makeFile('Story/5 Midpoint Beat.md');

        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [matterFile.path]: { Class: 'Matter', Words: 99 },
            [sceneFile.path]: { Class: 'Scene' },
            [beatFile.path]: { Class: 'Beat' }
        };

        const app = makeApp(frontmatterByPath);
        const updated = await updateSceneWordCounts(
            app,
            [matterFile, sceneFile, beatFile],
            [
                { title: 'matter', bodyText: '', wordCount: 11 },
                { title: 'scene', bodyText: '', wordCount: 22 },
                { title: 'beat', bodyText: '', wordCount: 33 }
            ]
        );

        expect(updated).toBe(1);
        expect(frontmatterByPath[matterFile.path].Words).toBe(99);
        expect(frontmatterByPath[beatFile.path].Words).toBeUndefined();
        expect(frontmatterByPath[sceneFile.path].Words).toBe(22);
    });

    it('preserves existing words key casing', async () => {
        const sceneFile = makeFile('Story/2 Lowercase Words Scene.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [sceneFile.path]: { class: 'scene', words: 5 }
        };

        const app = makeApp(frontmatterByPath);
        const updated = await updateSceneWordCounts(
            app,
            [sceneFile],
            [{ title: 'scene', bodyText: '', wordCount: 77 }]
        );

        expect(updated).toBe(1);
        expect(frontmatterByPath[sceneFile.path].words).toBe(77);
        expect(frontmatterByPath[sceneFile.path].Words).toBeUndefined();
    });

    it('updates notes without a class field (legacy scene fallback)', async () => {
        const legacyFile = makeFile('Story/3 Legacy Scene.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [legacyFile.path]: {}
        };

        const app = makeApp(frontmatterByPath);
        const updated = await updateSceneWordCounts(
            app,
            [legacyFile],
            [{ title: 'legacy', bodyText: '', wordCount: 101 }]
        );

        expect(updated).toBe(1);
        expect(frontmatterByPath[legacyFile.path].Words).toBe(101);
    });

    it('matches assembled scene word counts by source path when synthetic BookMeta pages precede scenes', async () => {
        const sceneFile = makeFile('Story/1 Opening.md');
        const frontmatterByPath: Record<string, Record<string, unknown>> = {
            [sceneFile.path]: { Class: 'Scene' }
        };

        const app = makeApp(frontmatterByPath);
        const updated = await updateSceneWordCounts(
            app,
            [sceneFile],
            [
                { title: 'Title Page', bodyText: '', wordCount: 8 },
                { title: 'Copyright', bodyText: '', wordCount: 12 },
                { title: '1 Opening', bodyText: '', wordCount: 345, sourcePath: sceneFile.path }
            ]
        );

        expect(updated).toBe(1);
        expect(frontmatterByPath[sceneFile.path].Words).toBe(345);
    });

    it('writes the count to the property the author mapped to Words', async () => {
        const file = makeFile('Story/1 Scene.md');
        const notes: Record<string, Record<string, unknown>> = { [file.path]: { Class: 'Scene', Count: 5 } };
        const updated = await updateSceneWordCounts(makeApp(notes), [file], [{ title: 'scene', bodyText: '', wordCount: 22 }], { Count: 'Words' });
        expect(updated).toBe(1);
        expect(notes[file.path]).toEqual({ Class: 'Scene', Count: 22 });
    });

    it('leaves a Words property that the author uses for another field', async () => {
        const file = makeFile('Story/1 Scene.md');
        const writes: string[] = [];
        const notes: Record<string, Record<string, unknown>> = { [file.path]: { Class: 'Scene', Words: 'She opens the letter.' } };
        const scene = [{ title: 'scene', bodyText: '', wordCount: 22 }];
        expect(await updateSceneWordCounts(makeApp(notes, writes), [file], scene, { Words: 'Synopsis' })).toBe(0);
        expect(notes[file.path]).toEqual({ Class: 'Scene', Words: 'She opens the letter.' });
        expect(writes).toEqual([]);
        const mapped: Record<string, Record<string, unknown>> = { [file.path]: { Class: 'Scene', Words: 'She opens the letter.', Count: 5 } };
        expect(await updateSceneWordCounts(makeApp(mapped), [file], scene, { Words: 'Synopsis', Count: 'Words' })).toBe(1);
        expect(mapped[file.path]).toEqual({ Class: 'Scene', Words: 'She opens the letter.', Count: 22 });
    });

    it('changes only the count and keeps every comment in the properties', async () => {
        const note = '---\nClass: Scene\n# ask Ana about the letter\nWords: 5 # last count\nSynopsis: "Kept, as typed"\n---\nProse.\n';
        expect(await noteAfter(note)).toBe(note.replace('Words: 5', 'Words: 22'));
        const without = '---\nClass: Scene\n# ask Ana about the letter\nSynopsis: Kept\n---\nProse.\n';
        expect(await noteAfter(without)).toBe(without.replace('Kept\n', 'Kept\nWords: 22\n'));
    });

    it.each(['She opens the letter.', '12 letters arrive', '[letter, storm]', 'true', '|\n  She opens\n  the letter.', '3, 2, 1...', '3.4.2025', '3.5', '-4', '|- # do not shorten\n  12', '|- # to come'])('leaves the author\'s own text in Words, even with no mapping (%s)', async words => {
        const note = `---\nClass: Scene\nWords: ${words}\n---\nProse.\n`;
        expect(await noteAfter(note)).toBe(note);
        const mapped = note.replace('Words:', 'Count:');
        expect(await noteAfter(mapped, { Count: 'Words' })).toBe(mapped);
    });

    it('leaves a number in Words that a switched-off mapping gives to another field', async () => {
        const note = '---\nClass: Scene\nWords: 2\n---\nProse.\n';
        expect(await noteAfter(note, undefined, { Words: 'Chapter' })).toBe(note);
        expect(await noteAfter(note, undefined, { Count: 'Words' })).toBe(note.replace('2', '22'));
    });

    it('fills an empty count that has a comment', async () => {
        expect(await noteAfter('---\nClass: Scene\nWords: # to come\n---\nProse.\n')).toBe('---\nClass: Scene\nWords: 22 # to come\n---\nProse.\n');
    });

    it.each(['', '""', 'null', '5', '"5"', '3,412', '0'])('updates an empty or number count (%s)', async words => {
        expect(await noteAfter(`---\nClass: Scene\nWords: ${words}\n---\nProse.\n`)).toBe('---\nClass: Scene\nWords: 22\n---\nProse.\n');
    });
});
