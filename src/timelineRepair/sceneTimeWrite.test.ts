import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import { createInMemoryApp } from '../../tests/helpers/inMemoryObsidian';
import { parseWhenClock } from '../utils/date';
import { writeFrontmatterUpdates } from './frontmatterWriter';

async function frontmatter(app: ReturnType<typeof createInMemoryApp>, path: string): Promise<string> {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`Missing file: ${path}`);
    return (await app.vault.read(file)).split('---')[1];
}

describe('Scene time Save', () => {
    it('leaves a property of the author\'s own in place when it is named Time zone', async () => {
        const path = 'Book/Rome.md';
        const note = '---\nClass: Scene\nWhen: 2026-03-08 01:30\nTime zone: Mara, in the villa\n---\nText.';
        const app = createInMemoryApp({ [path]: note });
        const file = app.vault.getAbstractFileByPath(path) as TFile;
        const save = (timeZone: string) => writeFrontmatterUpdates(app as never, [{
            file, when: parseWhenClock('2026-03-08 02:30')!, whenSource: 'manual', expectedWhenRaw: '2026-03-08 01:30', timeZone,
        }], { logTool: 'scene-time', mappings: { 'Time zone': 'POV' } });
        const refused = await save('Europe/Rome');
        expect(refused.success).toBe(0);
        expect(refused.errors[0]?.error).toContain('Time zone');
        expect(await app.vault.read(file)).toBe(note);
        // With no time zone to write, the new time saves.
        expect((await save('')).success).toBe(1);
        expect((await frontmatter(app, path)).trim()).toBe('Class: Scene\nWhen: 2026-03-08 02:30\nTime zone: Mara, in the villa');
    });

    it.each(['true', 'Mara, in the villa'])('leaves %s in place when Time zone is mapped to Pulse Update', async (held) => {
        const path = 'Book/Rome.md';
        const note = `---\nClass: Scene\nTime zone: ${held}\nWhen: 2026-03-08 01:30\n---\nText.`;
        const app = createInMemoryApp({ [path]: note });
        const save = (timeZone: string) => writeFrontmatterUpdates(app as never, [{
            file: app.vault.getAbstractFileByPath(path) as TFile, when: parseWhenClock('2026-03-08 02:30')!, whenSource: 'manual', expectedWhenRaw: '2026-03-08 01:30', timeZone,
        }], { logTool: 'scene-time', mappings: { 'Time zone': 'Pulse Update' } });
        expect((await save('Europe/Rome')).success).toBe(0);
        expect(await app.vault.read(app.vault.getAbstractFileByPath(path) as TFile)).toBe(note);
        expect((await save('')).success).toBe(1);
        expect(await frontmatter(app, path)).toContain(`Time zone: ${held}`);
    });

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

    it('keeps an aliased Rome clock and its seconds during a Pacific daylight-saving gap', async () => {
        const path = 'Book/Rome.md';
        const app = createInMemoryApp({ [path]: '---\nClass: Scene\nStoryWhen: 2026-03-08 01:30\n---\nText.' });
        const file = app.vault.getAbstractFileByPath(path) as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file, when: parseWhenClock('2026-03-08 02:30:45')!, includeSeconds: true,
            whenSource: 'manual', expectedWhenRaw: '2026-03-08 01:30', timeZone: 'Europe/Rome',
        }], { logTool: 'scene-time', mappings: { StoryWhen: 'When' } });
        expect(result.success).toBe(1);
        expect((await frontmatter(app, path)).trim()).toBe('Class: Scene\nStoryWhen: 2026-03-08 02:30:45\nTime zone: Europe/Rome');
    });

    it('saves a mapped Time zone in place without creating a second clock', async () => {
        const path = 'Book/Rome.md';
        const app = createInMemoryApp({ [path]: '---\nClass: Scene\nSceneClock: Europe/Rome\nStoryWhen: 2026-03-08 01:30\n---\nText.' });
        const file = app.vault.getAbstractFileByPath(path) as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file, when: parseWhenClock('2026-03-08 01:30')!, whenSource: 'manual',
            expectedWhenRaw: '2026-03-08 01:30', timeZone: 'UTC',
        }], { logTool: 'scene-time', mappings: { StoryWhen: 'When', SceneClock: 'Time zone' } });
        expect(result.success).toBe(1);
        expect((await frontmatter(app, path)).trim()).toBe('Class: Scene\nSceneClock: UTC\nStoryWhen: 2026-03-08 01:30');
    });

    it('preflights the full placement before pinning any follower', async () => {
        const first = 'Book/Follower.md';
        const second = 'Book/Source.md';
        const unpinned = '---\nClass: Scene\n---\nText.';
        const newerClock = '---\nClass: Scene\nStoryWhen: 2026-03-08 01:30\nTime zone: Europe/Rome\n---\nText.';
        const app = createInMemoryApp({ [first]: unpinned, [second]: newerClock });
        const follower = app.vault.getAbstractFileByPath(first) as TFile;
        const source = app.vault.getAbstractFileByPath(second) as TFile;
        const when = parseWhenClock('2026-03-08 06:30')!;
        const result = await writeFrontmatterUpdates(app as never, [
            { file: follower, when, whenSource: 'manual', expectedWhenRaw: null },
            { file: source, when, whenSource: 'manual', expectedWhenRaw: '2026-03-08 01:30',
                expectedClock: { timeZone: 'America/Chicago', place: undefined } },
        ], { logTool: 'chronologue', preflight: true, mappings: { StoryWhen: 'When' } });
        expect(result.conflicts).toEqual([source]);
        expect(await app.vault.read(follower)).toBe(unpinned);
        expect(await app.vault.read(source)).toBe(newerClock);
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

    it('preserves a partial When verbatim when saving a Time zone', async () => {
        const app = createInMemoryApp({
            'Book/17 Spring.md': '---\nClass: Scene\nWhen: 2026-03\n---\nText.',
        });
        const file = app.vault.getAbstractFileByPath('Book/17 Spring.md') as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file,
            when: new Date(2026, 2, 1, 12, 0),
            whenRaw: '2026-03',
            dateOnly: true,
            whenSource: 'manual',
            expectedWhenRaw: '2026-03',
            timeZone: 'Europe/Rome',
        }], { logTool: 'scene-time' });
        expect(result.success).toBe(1);
        const lines = (await frontmatter(app, 'Book/17 Spring.md')).trim().split('\n');
        expect(lines).toEqual(['Class: Scene', 'When: 2026-03', 'Time zone: Europe/Rome']);
    });

    it('uses custom mapped property names when inserting missing When and Time zone', async () => {
        const app = createInMemoryApp({
            'Book/18 Mapped.md': '---\nClass: Scene\nTitle: Mapped\n---\nText.',
        });
        const file = app.vault.getAbstractFileByPath('Book/18 Mapped.md') as TFile;
        const result = await writeFrontmatterUpdates(app as never, [{
            file,
            when: new Date(2026, 2, 10, 14, 30),
            whenSource: 'manual',
            expectedWhenRaw: null,
            timeZone: 'Europe/Rome',
        }], {
            logTool: 'scene-time',
            mappings: { 'Story Date': 'When', Zone: 'Time zone' },
        });
        expect(result.success).toBe(1);
        const lines = (await frontmatter(app, 'Book/18 Mapped.md')).trim().split('\n');
        expect(lines).toEqual(['Class: Scene', 'Title: Mapped', 'Story Date: 2026-03-10 14:30', 'Zone: Europe/Rome']);
    });
});
