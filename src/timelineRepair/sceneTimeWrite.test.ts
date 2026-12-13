import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import { createInMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { writeFrontmatterUpdates } from './frontmatterWriter';

async function frontmatter(app: ReturnType<typeof createInMemoryApp>, path: string): Promise<string> {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Missing file: ${path}`);
    return (await app.vault.read(file)).split('---')[1];
}

describe('Scene time Save', () => {
    it('writes Time zone right after When and keeps every other property', async () => {
        const app = createInMemoryApp({
            'Book/13 The Lake Call.md': '---\nClass: Scene\nWhen: 2025-12-09 15:00\nDuration: 1 hour\nPlace: "[[Minneapolis]]"\n---\nText.',
        });
        const file = app.vault.getAbstractFileByPath('Book/13 The Lake Call.md') as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file, when: new Date(2025, 11, 9, 15, 0), whenSource: 'manual', expectedWhenRaw: '2025-12-09 15:00', timeZone: 'Europe/London',
        }], { logTool: 'scene-time' });
        expect(result.success).toBe(1);
        const lines = (await frontmatter(app, 'Book/13 The Lake Call.md')).trim().split('\n');
        expect(lines.slice(0, 3)).toEqual(['Class: Scene', 'When: 2025-12-09 15:00', 'Time zone: Europe/London']);
        expect(lines).toContain('Duration: 1 hour');
    });

    it('saves a scene that spells When in lowercase, in place, without a second When', async () => {
        const app = createInMemoryApp({
            'Book/14 The Villa.md': '---\nClass: Scene\nwhen: 2025-12-09 22:15\n---\nText.',
        });
        const file = app.vault.getAbstractFileByPath('Book/14 The Villa.md') as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file, when: new Date(2025, 11, 9, 22, 45), whenSource: 'manual', expectedWhenRaw: '2025-12-09 22:15', timeZone: 'Europe/Rome',
        }], { logTool: 'scene-time' });
        expect(result.conflicts).toEqual([]);
        expect(result.success).toBe(1);
        const lines = (await frontmatter(app, 'Book/14 The Villa.md')).trim().split('\n');
        expect(lines).toEqual(['Class: Scene', 'when: 2025-12-09 22:45', 'Time zone: Europe/Rome']);
    });

    it('preserves a structured When added after a blank date was reviewed', async () => {
        const path = 'Book/15 The Call.md';
        const original = '---\nClass: Scene\nWhen: [morning, evening]\n---\nText.';
        const app = createInMemoryApp({ [path]: original });
        const file = app.vault.getAbstractFileByPath(path) as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file, when: new Date(2026, 0, 2, 12), whenSource: 'manual', expectedWhenRaw: null,
        }]);
        expect(result.conflicts).toEqual([file]);
        expect(result.success).toBe(0);
        expect(await app.vault.read(file)).toBe(original);
    });

    it('empties a Time zone the way the template writes an empty one', async () => {
        const app = createInMemoryApp({
            'Book/16 Via Giulia.md': '---\nClass: Scene\nWhen: 2025-12-10 09:00\nTime zone: CST\n---\nText.',
        });
        const file = app.vault.getAbstractFileByPath('Book/16 Via Giulia.md') as TFile;
        await writeFrontmatterUpdates(app as never, [{
            file, when: new Date(2025, 11, 10, 9, 0), whenSource: 'manual', expectedWhenRaw: '2025-12-10 09:00', timeZone: '',
        }], { logTool: 'scene-time' });
        const lines = (await frontmatter(app, 'Book/16 Via Giulia.md')).trim().split('\n');
        expect(lines[2]).toMatch(/^Time zone:\s*(null)?$/);
    });
});
