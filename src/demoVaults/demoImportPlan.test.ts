import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { BONUS_VAULTS, type BonusVaultDef } from '../settings/bonusVaults';
import { demoBookDefinitions, demoProjectFolder, prepareDemoImport } from './demoImportPlan';
import { INQUIRY_SIDECAR_PATH } from '../inquiry/InquiryArtifactStore';

async function fixture(extra: Record<string, string> = {}) {
    const baseKey = 'setup-core::standard::sig::book::Book::';
    const entries: Record<string, string> = {
        'Demo/Book/1 Start.md': '---\nClass: Scene\nID: scene-one\n---\n[[2 [Finish]#End]] [[Character]]',
        'Demo/Book/2 [Finish].md': '---\nClass: Scene\nID: scene-two\n---\nFinish.',
        'Demo/Characters/Character.md': 'A character.',
        'Demo/Brief.md': '[[Book/1 Start\\|Start]]',
        [`Demo/${INQUIRY_SIDECAR_PATH}`]: JSON.stringify({ schemaVersion: 1, savedAt: 1, sessions: [{
            key: `${baseKey}::fingerprint`, baseKey, activeBookId: 'Book', createdAt: 1, targetSceneIds: [], briefPath: 'Brief.md', cacheWindowExpiresAt: 9999999999999,
            result: { scopeLabel: 'B1', findings: [{ span: 'B1', evidenceQuote: '[[1 Start]] must stay literal.', supportingRefs: [{ refPath: 'Book/1 Start.md' }] }], evidenceDocumentMeta: [{ path: 'Book/2 [Finish].md', sceneId: 'scene-two' }] }
        }] }),
        ...extra
    };
    const bytes = zipSync(Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, strToU8(value)])));
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)).toString('hex');
    const demo: BonusVaultDef = { id: 'test', title: 'Test', author: 'Author', countLabel: '2 scenes', status: 'available', books: [{ title: 'Book', sourceFolder: 'Book' }], archive: { url: 'https://example.com/demo.zip', downloadUrl: 'https://example.com/go/demo', root: 'Demo', bytes: bytes.length, sha256: hash } };
    return { bytes, demo, numbers: new Map([['Demo Projects/Test/Book', 4]]) };
}

describe('reviewed demo import plan', () => {
    it('imports a timetable and map with paths rebased to the demo project', async () => {
        const { bytes, demo, numbers } = await fixture({
            'Demo/Radial Timeline/Timetables/Book.base': 'filters:\n  and:\n    - file.inFolder("Book")\nviews:\n  - type: radial-timeline-timetable\n    name: Radial Timetable\n',
            'Demo/Radial Timeline/Story Maps/Book - Subplot Map.canvas': JSON.stringify({ nodes: [{ id: 'a', type: 'file', file: 'Book/1 Start.md' }], edges: [] }),
        });
        const plan = await prepareDemoImport(bytes, demo, numbers);
        expect(strFromU8(plan.files.get('Radial Timeline/Timetables/Book.base')!)).toContain('file.inFolder("Demo Projects/Test/Book")');
        const canvas = JSON.parse(strFromU8(plan.files.get('Radial Timeline/Story Maps/Book - Subplot Map.canvas')!));
        expect(canvas.nodes[0].file).toBe('Demo Projects/Test/Book/1 Start.md');
    });
    it('writes each book\'s narration and home time zone into the imported collection manifest', async () => {
        const { bytes, demo, numbers } = await fixture();
        demo.books = [{ title: 'Book', sourceFolder: 'Book', narrationMode: 'first', homeTimeZone: 'Europe/London' }];
        const plan = await prepareDemoImport(bytes, demo, numbers);
        const config = strFromU8(plan.files.get('Sample Vault Config.md')!);
        expect(config).toContain('    narration_mode: "first"\n    home_time_zone: "Europe/London"');
    });

    it('moves the story\'s time marks to its scenes\' new paths, outside the story folder', async () => {
        const marks = { morning: { action: 'clock', minutes: 540 } };
        const { bytes, demo, numbers } = await fixture({
            'Demo/Radial Timeline/Scene Time/decisions.json': JSON.stringify({ schemaVersion: 4, scenes: { 'Book/1 Start.md': marks } })
        });
        const plan = await prepareDemoImport(bytes, demo, numbers);
        expect(plan.sceneTimeMarks).toEqual({ 'Demo Projects/Test/Book/1 Start.md': marks });
        expect(plan.files.has('Radial Timeline/Scene Time/decisions.json')).toBe(false);
    });
    it('preserves place changes when moving version 5 time marks', async () => {
        const marks = { 'zone-start-v1:"Landed."': { action: 'zone', minutes: 0, name: 'London', zone: 'Europe/London' } };
        const { bytes, demo, numbers } = await fixture({
            'Demo/Radial Timeline/Scene Time/decisions.json': JSON.stringify({ schemaVersion: 5, scenes: { 'Book/1 Start.md': marks } })
        });
        expect((await prepareDemoImport(bytes, demo, numbers)).sceneTimeMarks).toEqual({ 'Demo Projects/Test/Book/1 Start.md': marks });
    });
    it.each(['Author/Private.md', 'Radial Timeline/Inquiry/Sessions/sessions.json'])('rejects time marks for a note the story does not bring: %s', async path => {
        const { bytes, demo, numbers } = await fixture({
            'Demo/Radial Timeline/Scene Time/decisions.json': JSON.stringify({ schemaVersion: 3, scenes: { [path]: { k: { action: 'exclude', minutes: 0 } } } })
        });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow(`name a note it does not bring: ${path}`);
    });
    it('rejects time marks saved in an older format', async () => {
        const { bytes, demo, numbers } = await fixture({
            'Demo/Radial Timeline/Scene Time/decisions.json': JSON.stringify({ schemaVersion: 2, scenes: { 'Book/1 Start.md': { k: { action: 'exclude', minutes: 0 } } } })
        });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow('older format');
    });
    it('rejects a Canvas card targeting a file outside the package', async () => {
        const { bytes, demo, numbers } = await fixture({ 'Demo/Bad.canvas': JSON.stringify({ nodes: [{ type: 'file', file: 'Private.md' }], edges: [] }) });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow('Missing or ambiguous');
    });
    it('rebases a portable map baseline together with its Canvas and book folder', async () => {
        const canvasPath = 'Radial Timeline/Story Maps/Book - Subplot Map.canvas';
        const node = { id: 'a', type: 'file', file: 'Book/1 Start.md', x: 0, y: 0, width: 100, height: 100 };
        const sidecar = { schemaVersion: 1, bookFolder: 'Book', provenance: { version: 1, generatedAt: '2026-11-21', act: null, subplot: null, layout: 'horizontal', initialFocus: 'all', scenes: [{ path: 'Book/1 Start.md', act: 1, subplots: ['Main Plot'] }], generated: { nodes: [node], edges: [] } } };
        const { bytes, demo, numbers } = await fixture({ [`Demo/${canvasPath}`]: JSON.stringify({ nodes: [node], edges: [] }), [`Demo/${canvasPath}.storymap.json`]: JSON.stringify(sidecar) });
        const plan = await prepareDemoImport(bytes, demo, numbers);
        const restored = JSON.parse(strFromU8(plan.files.get(`${canvasPath}.storymap.json`)!));
        expect(restored.bookFolder).toBe('Demo Projects/Test/Book');
        expect(restored.provenance.scenes[0].path).toBe('Demo Projects/Test/Book/1 Start.md');
        expect(restored.provenance.generated.nodes[0].file).toBe('Demo Projects/Test/Book/1 Start.md');
    });
    it('rejects a map baseline that refers outside its declared book', async () => {
        const canvasPath = 'Radial Timeline/Story Maps/Book - Subplot Map.canvas';
        const node = { id: 'a', type: 'file', file: 'Characters/Character.md', x: 0, y: 0, width: 100, height: 100 };
        const sidecar = { schemaVersion: 1, bookFolder: 'Book', provenance: { version: 1, generatedAt: '2026-11-21', act: null, subplot: null, layout: 'horizontal', initialFocus: 'all', scenes: [{ path: 'Characters/Character.md', act: 1, subplots: [] }], generated: { nodes: [node], edges: [] } } };
        const { bytes, demo, numbers } = await fixture({ [`Demo/${canvasPath}`]: JSON.stringify({ nodes: [node], edges: [] }), [`Demo/${canvasPath}.storymap.json`]: JSON.stringify(sidecar) });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow('Invalid demo subplot map details');
    });
    it('rebases links, bracketed filenames, brief references and book scope without changing quotations', async () => {
        const { bytes, demo, numbers } = await fixture();
        const plan = await prepareDemoImport(bytes, demo, numbers);
        expect(strFromU8(plan.files.get('Book/1 Start.md')!)).toContain('[[Demo Projects/Test/Book/2 [Finish]#End|2 [Finish]]]');
        expect(strFromU8(plan.files.get('Brief.md')!)).toContain('[[Demo Projects/Test/Book/1 Start\\|Start]]');
        const session = JSON.parse(strFromU8(plan.files.get(INQUIRY_SIDECAR_PATH)!)).sessions[0];
        expect(session.activeBookId).toBe('Demo Projects/Test/Book');
        expect(session.result.scopeLabel).toBe('B4');
        expect(session.result.findings[0].span).toBe('B4');
        expect(session.result.findings[0].evidenceQuote).toBe('[[1 Start]] must stay literal.');
        expect(session.result.findings[0].supportingRefs[0].refPath).toBe('Demo Projects/Test/Book/1 Start.md');
        expect(session.cacheWindowExpiresAt).toBeUndefined();
        expect(plan.ids.size).toBe(2);
    });
    it('rejects a changed edition before unpacking', async () => {
        const { bytes, demo, numbers } = await fixture();
        bytes[20] ^= 1;
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow('reviewed edition');
    });
    it.each(['Demo/../escape.md', 'Demo/.obsidian/data.json', '/absolute.md', 'Demo/script.js'])('rejects unsafe or unsupported entries: %s', async path => {
        const { bytes, demo, numbers } = await fixture({ [path]: 'unsafe' });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow();
    });
    it('rejects duplicate manuscript IDs', async () => {
        const { bytes, demo, numbers } = await fixture({ 'Demo/Book/3 Duplicate.md': '---\nClass: Scene\nID: scene-one\n---\nDuplicate.' });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow('duplicate ID');
    });
    it('rejects saved evidence pointing outside the package', async () => {
        const { bytes, demo, numbers } = await fixture({ [`Demo/${INQUIRY_SIDECAR_PATH}`]: JSON.stringify({ schemaVersion: 1, sessions: [{ key: 'q::book::Book::::h', baseKey: 'q::book::Book::', activeBookId: 'Book', result: { evidenceDocumentMeta: [{ path: 'Author/Private.md' }] } }] }) });
        await expect(prepareDemoImport(bytes, demo, numbers)).rejects.toThrow('Missing or ambiguous');
    });
});

// Explicit integration run uses downloaded, pinned editions without adding ZIPs to the repo.
const archiveDirectory = process.env.RT_DEMO_ARCHIVE_DIRECTORY;
describe.skipIf(!archiveDirectory)('published demo editions', () => {
    it.each(BONUS_VAULTS.filter(demo => demo.archive))('imports $title with all saved evidence rebased', async demo => {
        const bytes = new Uint8Array(readFileSync(`${archiveDirectory}/${demo.id}.zip`));
        const numbers = new Map(demoBookDefinitions(demo).map((book, index) => [book.sourceFolder, index + 3]));
        const plan = await prepareDemoImport(bytes, demo, numbers);
        const sessions = JSON.parse(strFromU8(plan.files.get(INQUIRY_SIDECAR_PATH)!)).sessions;
        expect(sessions).toHaveLength(demoBookDefinitions(demo).length * 3);
        for (const session of sessions) {
            expect(session.activeBookId.startsWith(`${demoProjectFolder(demo)}/`)).toBe(true);
            expect(session.result.scopeLabel).toBe(`B${numbers.get(session.activeBookId)}`);
            for (const meta of session.result.evidenceDocumentMeta) {
                expect(meta.path.startsWith(`${demoProjectFolder(demo)}/`)).toBe(true);
                expect(plan.files.has(meta.path.slice(demoProjectFolder(demo).length + 1))).toBe(true);
            }
        }
    });
});

const sherlockArchive = process.env.RT_SHERLOCK_CANDIDATE_ARCHIVE;
describe.skipIf(!sherlockArchive)('four-book release candidate import', () => {
    it('rebases all four novels and twelve saved Inquiry results', async () => {
        const bytes = new Uint8Array(readFileSync(sherlockArchive!));
        const collection = BONUS_VAULTS.find(demo => demo.id === 'sherlock-holmes')!;
        expect(collection.status).toBe('available');
        expect(collection.archive).toBeDefined();
        const demo = collection;
        const books = demoBookDefinitions(demo);
        const numbers = new Map(books.map((book, index) => [book.sourceFolder, index + 3]));
        const plan = await prepareDemoImport(bytes, demo, numbers);
        const sessions = JSON.parse(strFromU8(plan.files.get(INQUIRY_SIDECAR_PATH)!)).sessions;
        expect(sessions).toHaveLength(12);
        for (const book of books) {
            const answers = sessions.filter((session: { activeBookId: string }) => session.activeBookId === book.sourceFolder);
            expect(answers).toHaveLength(3);
            for (const answer of answers) expect(answer.result.scopeLabel).toBe(`B${numbers.get(book.sourceFolder)}`);
        }
        expect(plan.indexedPaths).toHaveLength(97);
    });
});
