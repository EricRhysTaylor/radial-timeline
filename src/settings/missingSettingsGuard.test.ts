import { describe, expect, it } from 'vitest';
import { NOTE_READ_LIMIT, isSceneNote, judgeAbsentSettings } from './missingSettingsGuard';

/** A vault on disk as Obsidian's adapter sees it: folder paths and file contents. */
function vault(folders: string[], files: Record<string, string> = {}) {
    const reads: string[] = [];
    const parent = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '/');
    const adapter = {
        exists: async (path: string) => folders.includes(path) || path in files,
        list: async (path: string) => ({
            folders: folders.filter(folder => parent(folder) === path),
            files: Object.keys(files).filter(file => parent(file) === path),
        }),
        read: async (path: string) => { reads.push(path); return files[path]; },
    };
    return { adapter, reads };
}

const SCENE = '---\nID: scn_e50a782a\nClass: Scene\nAct: 1\n---\nWatson meets Holmes.';

describe('what a missing data.json means', () => {
    it('a vault with the Radial Timeline folder has used the plugin: its settings are missing', async () => {
        expect(await judgeAbsentSettings(vault(['Radial Timeline']).adapter, '.obsidian')).toBe('missing_from_used_vault');
    });

    it('a vault without the folder but with a scene note has used the plugin (Sync brought the notes first)', async () => {
        const { adapter } = vault(['Book', 'Book/Act 1'], { 'Book/Act 1/1 Mr. Sherlock Holmes.md': SCENE, 'Notes.md': 'Ideas.' });
        expect(await judgeAbsentSettings(adapter, '.obsidian')).toBe('missing_from_used_vault');
    });

    it('a vault with notes, other plugins and their settings, and no scene, is a fresh install', async () => {
        const { adapter } = vault(['Book 1', '.obsidian', '.obsidian/plugins', '.obsidian/plugins/dataview'], {
            'Book 1/1 Opening.md': '---\ntags: draft\n---\nIt begins.',
            'Book 1/Outline.md': 'No properties.',
            '.obsidian/plugins/dataview/data.json': '{}',
        });
        expect(await judgeAbsentSettings(adapter, '.obsidian')).toBe('fresh_install');
    });

    it('never reads Obsidian\'s folder or hidden folders', async () => {
        const { adapter, reads } = vault(['.obsidian', '.trash'], { '.obsidian/1 Scene.md': SCENE, '.trash/2 Scene.md': SCENE });
        expect(await judgeAbsentSettings(adapter, '.obsidian')).toBe('fresh_install');
        expect(reads).toEqual([]);
    });

    it('a note or folder Sync moved away during the check is passed over, and the rest is still read', async () => {
        const { adapter } = vault(['Book', 'Moved'], { 'Book/1 Gone.md': SCENE, 'Book/2 A Study in Scarlet.md': SCENE });
        const gone = (path: string) => Promise.reject(new Error(`ENOENT: no such file or directory, '${path}'`));
        const syncing = {
            ...adapter,
            list: (path: string) => (path === 'Moved' ? gone(path) : adapter.list(path)),
            read: (path: string) => (path === 'Book/1 Gone.md' ? gone(path) : adapter.read(path)),
        };
        expect(await judgeAbsentSettings(syncing, '.obsidian')).toBe('missing_from_used_vault');
    });

    // Release review 2026-12-11: the hold says the check couldn't finish, not that the vault was used.
    it('a folder or note it could not read leaves the check unfinished, so defaults never overwrite settings on their way', async () => {
        const gone = (path: string) => Promise.reject(new Error(`ENOENT: no such file or directory, '${path}'`));
        // The only scene notes sit in a folder Sync moved away mid-check.
        const { adapter } = vault(['Notes', 'Book'], { 'Notes/Shopping.md': 'Milk.', 'Book/1 The Ball.md': SCENE });
        const folderGone = { ...adapter, list: (path: string) => (path === 'Book' ? gone(path) : adapter.list(path)) };
        expect(await judgeAbsentSettings(folderGone, '.obsidian')).toBe('not_checked');

        // Every note listed, none readable yet.
        const notesGone = { ...adapter, read: (path: string) => gone(path) };
        expect(await judgeAbsentSettings(notesGone, '.obsidian')).toBe('not_checked');

        // Everything readable and no scene note: a fresh install still seeds and saves.
        const plain = vault(['Notes'], { 'Notes/Shopping.md': 'Milk.' });
        expect(await judgeAbsentSettings(plain.adapter, '.obsidian')).toBe('fresh_install');
    });

    it('reads numbered notes first, and stops at the read limit', async () => {
        const files: Record<string, string> = {};
        for (let i = 0; i < NOTE_READ_LIMIT + 50; i++) files[`Notes/Note ${i}.md`] = 'A note.';
        files['Notes/1 Scene.md'] = SCENE;
        const { adapter, reads } = vault(['Notes'], files);
        expect(await judgeAbsentSettings(adapter, '.obsidian')).toBe('missing_from_used_vault');
        expect(reads).toEqual(['Notes/1 Scene.md']);

        delete files['Notes/1 Scene.md'];
        const fresh = vault(['Notes'], files);
        expect(await judgeAbsentSettings(fresh.adapter, '.obsidian')).toBe('fresh_install');
        expect(fresh.reads).toHaveLength(NOTE_READ_LIMIT);
    });
});

describe('a scene note', () => {
    it('carries a scene id or Class: Scene in its properties', () => {
        expect(isSceneNote(SCENE)).toBe(true);
        expect(isSceneNote('---\nid: "scn_1a2b3c4d"\n---\n')).toBe(true);
        expect(isSceneNote('---\nTitle: Ball\nclass: scene\n---\nText')).toBe(true);
        expect(isSceneNote('---\r\nClass: Scene\r\n---\r\nText')).toBe(true);
    });

    it('is not a note that only mentions them in its text, or another class', () => {
        expect(isSceneNote('Class: Scene\nID: scn_1a2b3c4d')).toBe(false);
        expect(isSceneNote('---\nClass: Beat\n---\nClass: Scene')).toBe(false);
        expect(isSceneNote('---\nClass: Scenery\n---\n')).toBe(false);
    });
});

// Code fixes 2026-12-03 (CODEFIX-2026-12-03): on a first install in a very large vault the check listed every folder.
describe('the folder walk in a very large vault', () => {
    it('lists at most FOLDER_LIST_LIMIT folders', async () => {
        const { FOLDER_LIST_LIMIT } = await import('./missingSettingsGuard');
        const folders = Array.from({ length: FOLDER_LIST_LIMIT + 500 }, (_, i) => `Folder ${i}`);
        const { adapter } = vault(folders);
        let listed = 0;
        const counting = { ...adapter, list: async (path: string) => { listed++; return adapter.list(path); } };
        // The folders past the limit are unknown: saving is held rather than defaults written (code review 2026-12-11).
        expect(await judgeAbsentSettings(counting, '.obsidian')).toBe('not_checked');
        expect(listed).toBe(FOLDER_LIST_LIMIT);
        const { adapter: small } = vault(folders.slice(0, FOLDER_LIST_LIMIT - 1));
        expect(await judgeAbsentSettings(small, '.obsidian')).toBe('fresh_install');
    });
});
