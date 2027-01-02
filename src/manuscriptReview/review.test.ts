import { directory, castField, linkFor, revise } from './cast';
import { describe, expect, it } from 'vitest';
import { MarkdownView } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { clockImpact } from './clockImpact';
import { validDate, validSpan, checkedEdit } from './duration';
import { inspect, selection, currentBook, reviewFindings } from './inspect';
import { commitReview, preview, restoreTarget, ReviewStore, type Target } from './journal';

const scope = { id: 'novel', folder: 'Novel' };
const makeNote = (key: string, id = 'first') =>
    '---\nClass: Scene\n' + (id ? 'ID: ' + id + '\n' : '') + 'When: "1812-03-06" # leave\n' + key +
    'Unrelated: "a # b"\n---\n\nThe ball lasted two hours.\n';

function fixture(notes = [makeNote('Duration:\n')]) {
    const files = notes.map((text, index) => ({
        name: index + ' Ball.md', basename: index + ' Ball', path: 'Novel/' + index + ' Ball.md', text, stat: { mtime: 1, size: text.length }
    }));
    const settings = { ...DEFAULT_SETTINGS, books: [{ id: 'novel', sourceFolder: 'Novel', title: 'Novel' }],
        activeBookId: 'novel', enableCustomMetadataMapping: true, frontmatterMappings: { Elapsed: 'Duration' } };
    let stored: unknown;
    const hooks = { beforeWrite: () => {}, afterWrite: () => {}, failStorage: false, writes: 0 };
    const app = {
        metadataCache: { unresolvedLinks: {}, getFirstLinkpathDest: () => undefined },
        workspace: { iterateAllLeaves: () => {} },
        vault: {
            getMarkdownFiles: () => files,
            getFileByPath: (path: string) => files.find(file => file.path === path),
            read: async (file: typeof files[number]) => file.text,
            process: async (file: typeof files[number], edit: (text: string) => string) => {
                hooks.beforeWrite();
                file.text = edit(file.text);
                file.stat.mtime++;
                file.stat.size = file.text.length;
                hooks.writes++;
                hooks.afterWrite();
            }
        },
        loadLocalStorage: () => structuredClone(stored),
        saveLocalStorage: (_: string, data: unknown) => {
            if (hooks.failStorage) throw new Error('Full');
            stored = structuredClone(data);
        }
    };
    const plugin = { app, settings, getActiveBook: () => settings.books[0] } as unknown as RadialTimelinePlugin; // SAFE: test double for the inspected vault
    const state = () => new ReviewStore(plugin.app, scope);
    const read = () => inspect(plugin, scope);
    const store = state();
    const plan = async () => {
        const book = await read();
        const choices = book.rows.map(row => selection(row, '2 h'));
        store.save(choices);
        return choices.map((pick, i) => preview(book.rows[i], pick, book)).filter((target): target is Target => target !== null);
    };
    const commit = (targets: Target[], current = store) => commitReview(plugin, scope, current, targets, () => true);
    return { files, store, state, read, plan, commit, settings, hooks, plugin, stored: () => JSON.stringify(stored) };
}

describe('Saved manuscript review', () => {
    it('separates timing, unresolved links and note issues without counting a scene twice', async () => {
        const { rows } = await fixture().read();
        const cue = rows[0];
        const clean = { ...cue, span: '2 h' };
        const linked = { ...clean, references: ['Place', 'Character'] };
        const editing = { ...clean, editing: true };
        expect(reviewFindings([cue, clean, linked, editing])).toEqual({
            flagged: [cue, linked, editing], timing: 1, links: 1, notes: 1, overlap: false
        });
        const combined = { ...cue, references: ['Place'], duplicate: true };
        expect(reviewFindings([combined])).toEqual({
            flagged: [combined], timing: 1, links: 1, notes: 1, overlap: true
        });
        expect(reviewFindings([clean]).flagged).toEqual([]);
    });

    it('explains the change from two timing questions to 29 saved scenes', async () => {
        const { rows } = await fixture().read();
        const links = Array.from({ length: 27 }, (_, i) => ({ ...rows[0], path: i + '.md', span: '2 h', references: ['Place'] }));
        const findings = reviewFindings([...rows, { ...rows[0], span: '2 h', earlier: 'Opening' }, ...links]);
        expect(findings.flagged).toHaveLength(29);
        expect(findings).toMatchObject({ timing: 2, links: 27, notes: 0, overlap: false });
    });

    it('checks a mapped date against neighbours and restores exactly with a quoted comment', async () => {
        const original = makeNote('').replace('When:', 'Date:');
        const f = fixture([original, makeNote('', 'second')]);
        Object.assign(f.settings.frontmatterMappings, { Date: 'When' });
        Object.assign(f.settings.books[0], { homeTimeZone: 'UTC' });
        const book = await f.read();
        const row = book.rows[0];
        const value = '1812-03-07 12:15';
        const impact = clockImpact(f.plugin, scope.folder, book.rows, 0, { ...row.frontmatter, When: value });
        expect(impact.warning).toBe(true);
        const pick = { ...selection(row, value), when: true as const, impact: impact.stamp };
        expect(preview(row, { ...pick, impact: 'stale' }, book)).toBeNull();
        f.store.save([pick]);
        const target = preview(row, f.state().pending[0], book)!;
        expect((await f.commit([target])).applied).toHaveLength(1);
        expect(f.files[0].text).toBe(original.replace('1812-03-06', value));
        const fresh = await f.read();
        await f.commit([restoreTarget(fresh.rows[0], f.store.history[0], fresh)!]);
        expect(f.files[0].text).toBe(original);
        expect(validDate('1812-02-30')).toBe(false);
    });

    it('names a clock only when the book or the scene has one', async () => {
        const f = fixture([makeNote('')]);
        const book = await f.read();
        const impact = () => clockImpact(f.plugin, scope.folder, book.rows, 0, { ...book.rows[0].frontmatter, When: '1812-03-07' });
        expect(impact()).toMatchObject({ text: '', warning: false });
        Object.assign(f.settings.books[0], { homeTimeZone: 'Europe/London' });
        expect(impact().text).toContain('Europe/London');
    });

    it.each([['1812-03-09', 2], ['1812-03-07', 1]] as const)('applies compatible neighbours only (%s)', async (second, count) => {
        const f = fixture([makeNote('').replace('1812-03-06', ''), makeNote('', 'second').replace('1812-03-06', '')]);
        Object.assign(f.settings.books[0], { homeTimeZone: 'UTC' });
        const book = await f.read();
        const choices = book.rows.map((row, i) => {
            const value = i ? second : '1812-03-08';
            return { ...selection(row, value), when: true as const, impact: clockImpact(f.plugin, scope.folder,
                book.rows, i, { ...row.frontmatter, When: value }).stamp };
        });
        f.store.save(choices);
        const result = await f.commit(choices.map((pick, i) => preview(book.rows[i], pick, book)!));
        expect(result.applied).toHaveLength(count);
        expect(f.store.pending).toHaveLength(2 - count);
    });

    it.each([true, false])('rechecks place clocks, preserves the written date and restores links (stale %s)', async stale => {
        const original = makeNote('').replace('1812-03-06', '2025-03-06 13:00');
        const f = fixture([original]);
        Object.assign(f.settings.books[0], { homeTimeZone: 'America/New_York' });
        const place = { name: 'Park.md', basename: 'Park', path: 'Places/Park.md', stat: { mtime: 1, size: 1 }, text: '' };
        f.files.push(place);
        const fm = { Class: 'Place', 'Time zone': 'Europe/London' };
        Object.assign(f.plugin.app.metadataCache, {
            getFileCache: (file: typeof place) => file === place ? { frontmatter: fm } : null,
            getFirstLinkpathDest: (name: string) => name === 'Park' ? place : null
        });
        const book = await f.read();
        const row = book.rows[0];
        const field = castField(row.rawFields, book.mapping, false, 'Place')!;
        const proof = directory(f.plugin.app, book.mapping, 'Place').proof('estate', 'Park', field, row.path)!;
        const edit = { name: 'estate', target: 'Park', place: true as const, mode: 'alias' as const, proof };
        const effect = clockImpact(f.plugin, scope.folder, book.rows, 0, { ...row.frontmatter, Place: [linkFor(edit)] });
        expect(effect.text).toContain('Europe/London');
        const choice = { ...selection(row, linkFor(edit)), cast: [edit], impact: effect.stamp };
        f.store.save([choice]);
        if (stale) f.hooks.beforeWrite = () => { fm['Time zone'] = 'Asia/Tokyo'; };
        const result = await f.commit([preview(row, choice, book)!]);
        if (stale) expect(result.skipped).toEqual([row.path]);
        else {
            expect(f.files[0].text).toContain('[[Park|estate]]');
            expect(f.files[0].text).toContain('2025-03-06 13:00');
            const fresh = await f.read();
            const undo = restoreTarget(fresh.rows[0], f.store.history[0], fresh);
            expect(undo).not.toBeNull();
            await f.commit([undo!]);
        }
        expect(f.files[0].text).toBe(original);
    });
    it.each([
        ['Elapsed: "1 hour" # keep\n', 'Elapsed: "2 h" # keep\n'],
        ["duration: '1 h'\n", "duration: '2 h'\n"],
        ['Duration:  # empty\n', 'Duration: 2 h  # empty\n'],
        ['Duration:\n', 'Duration: 2 h\n'],
        ['', 'Elapsed: 2 h\n'],
    ])('previews and restores exactly, including absent and empty fields (%s)', async (field, expected) => {
        const before = makeNote(field).replaceAll('\n', '\r\n');
        const f = fixture([before]);
        const targets = await f.plan();
        expect(targets).toHaveLength(1);
        expect(f.files[0].text).toBe(before);
        const result = await f.commit(targets);
        expect(result.applied).toHaveLength(1);
        const after = field ? before.replace(field.trimEnd(), expected.trimEnd()) :
            before.replace('\r\n---\r\n\r\n', '\r\nElapsed: 2 h\r\n---\r\n\r\n');
        expect(f.files[0].text).toBe(after);
        expect(f.stored()).not.toContain('The ball');
        const reopened = f.state();
        const fresh = await f.read();
        const undo = restoreTarget(fresh.rows[0], reopened.history[0], fresh);
        expect(undo).not.toBeNull();
        expect((await f.commit([undo!], reopened)).applied).toHaveLength(1);
        expect(f.files[0].text).toBe(before);
        expect(reopened.history).toHaveLength(0);
    });

    it('allows a path with no ID only for the exact same file and content', async () => {
        const f = fixture([makeNote('', '')]);
        const targets = await f.plan();
        expect(targets).toHaveLength(1);
        f.files[0].path = 'Novel/Elsewhere.md';
        expect((await f.commit(targets)).skipped).toHaveLength(1);
    });

    it('blocks duplicate IDs, ambiguous and complex fields and unsafe duration inputs', async () => {
        expect(await fixture([makeNote(''), makeNote('')]).plan()).toHaveLength(0);
        for (const field of ['Elapsed: 3 h\nDuration: 1 h\n', 'Duration: &span 1 h\n', 'Duration: [1 h]\n', 'Duration: |\n  2 hours\n']) {
            expect(await fixture([makeNote(field)]).plan()).toHaveLength(0);
        }
        for (const value of ['0', '0 h', '-1 h', '1.2.3 h', '3 hours\nOther: x']) expect(validSpan(value)).toBe(false);
    });

    it('rechecks the editor revision, scope, mappings and source even inside process', async () => {
        for (const mutation of ['text', 'clock', 'mapping', 'book', 'revision', 'duplicate', 'editor']) {
            const f = fixture();
            const targets = await f.plan();
            f.hooks.beforeWrite = () => {
                if (mutation === 'text') f.files[0].text += 'Later text';
                if (mutation === 'mapping') f.settings.frontmatterMappings = { Elapsed: 'When' };
                if (mutation === 'clock') Object.assign(f.settings.books[0], { homeTimeZone: 'Europe/Rome' });
                if (mutation === 'book') f.settings.activeBookId = 'another';
                if (mutation === 'revision') f.files[0].stat.mtime++;
                if (mutation === 'editor') {
                    const view = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { file: f.files[0], getViewData: () => 'Unsaved' });
                    Object.assign(f.plugin.app.workspace, { iterateAllLeaves: (cb: (leaf: unknown) => void) => cb({ view }) });
                }
                if (mutation === 'duplicate') f.files.push({ ...f.files[0], path: 'Novel/New.md' });
            };
            expect((await f.commit(targets)).skipped).toHaveLength(1);
            expect(f.hooks.writes).toBe(0);
            expect(f.store.history).toHaveLength(0);
            if (mutation === 'book') expect(currentBook(f.plugin)).toBeNull();
        }
    });

    it('can unwind consecutive duration edits on the same scene', async () => {
        const f = fixture();
        const original = f.files[0].text;
        await f.commit(await f.plan());
        const book = await f.read();
        const pick = selection(book.rows[0], '3 h');
        f.store.save([pick]);
        await f.commit([preview(book.rows[0], pick, book)!]);
        for (const index of [1, 0]) {
            const latest = await f.read();
            const undo = restoreTarget(latest.rows[0], f.store.history[index], latest);
            expect(undo).not.toBeNull();
            expect((await f.commit([undo!])).applied).toHaveLength(1);
        }
        expect(f.files[0].text).toBe(original);
    });

    it('keeps unrelated approvals across a date edit and refuses later changes on undo', async () => {
        const f = fixture([makeNote(''), makeNote('', 'other')]);
        const targets = await f.plan();
        f.files[0].text = f.files[0].text.replace('1812', '1813');
        const result = await f.commit(targets);
        expect(result.skipped).toEqual([f.files[0].path]);
        expect(result.applied).toEqual([f.files[1].path]);
        const book = await f.read();
        const undo = restoreTarget(book.rows[1], f.store.history[0], book)!;
        f.files[1].text += 'Authored later';
        expect((await f.commit([undo])).skipped).toHaveLength(1);
        expect(f.files[1].text).toContain('Authored later');
    });

    it('stops before writing if the verified recovery record is unavailable', async () => {
        const f = fixture();
        const targets = await f.plan();
        f.hooks.failStorage = true;
        expect((await f.commit(targets)).failed).toHaveLength(1);
        expect(f.hooks.writes).toBe(0);
    });

    it('recovers an interrupted write with a pending second scene without duplicating either', async () => {
        const f = fixture([makeNote(''), makeNote('', 'other')]);
        const targets = await f.plan();
        f.hooks.afterWrite = () => { throw new Error('Interrupted'); };
        const result = await f.commit(targets);
        expect(result.failed).toHaveLength(1);
        expect(result.pending).toHaveLength(1);
        const fresh = await f.read();
        const resumed = f.state();
        resumed.reconcile(fresh.rows);
        expect(resumed.pending.map(p => p.path)).toEqual([f.files[1].path]);
        expect(restoreTarget(fresh.rows[0], resumed.history[0], fresh)).not.toBeNull();
        expect(checkedEdit(f.files[0].text, { ...resumed.history[0], original: 'foreign' }, fresh.mapping, true)).toBeNull();
    });
});

describe('Scene cast links', () => {
    function mockCast(body: string) {
        const f = fixture([body]);
        Object.assign(f.settings, { frontmatterMappings: { Players: 'Character' } });
        Object.assign(f.plugin.app.metadataCache, { getFileCache: () => null });
        return f;
    }
    async function prepare(f: ReturnType<typeof mockCast>) {
        const book = await f.read();
        const row = book.rows[0];
        const field = castField(row.rawFields, book.mapping)!;
        const proof = directory(f.plugin.app, book.mapping).proof('Lizzy', 'Elizabeth Bennet', field, row.path)!;
        const choice = { name: 'Lizzy', target: 'Elizabeth Bennet', mode: 'alias' as const, proof };
        const pick = { ...selection(row, linkFor(choice)), cast: [choice] };
        f.store.save([pick]);
        return preview(row, pick, book);
    }

    it.each([
        ['', '"Players": ["[[Elizabeth Bennet|Lizzy]]"]'],
        ['Players: []\n', 'Players: ["[[Elizabeth Bennet|Lizzy]]"]'],
        ['Character: # empty\n', 'Character: ["[[Elizabeth Bennet|Lizzy]]"] # empty'],
        ['Players: Lizzy\n', 'Players: ["[[Elizabeth Bennet|Lizzy]]"]'],
        ['Players: ["[[Darcy]]", "Lizzy"] # keep\n', 'Players: ["[[Darcy]]", "[[Elizabeth Bennet|Lizzy]]"] # keep'],
        ['Players:\n  - "[[People/Jane|Jane]]" # keep\n  - "[[Lizzy]]" # her\n',
            'Players:\n  - "[[People/Jane|Jane]]" # keep\n  - "[[Elizabeth Bennet|Lizzy]]" # her'],
        ['Players:\n  - "[[People/Jane|Jane]]" # keep\n', 'Players:\n  - "[[People/Jane|Jane]]" # keep\n  - "[[Elizabeth Bennet|Lizzy]]"']
    ])('round-trips character links without reformatting neighboring values (%s)', async (field, expected) => {
        const original = makeNote(field).replace('The ball', 'Lizzy said the ball').replaceAll('\n', '\r\n');
        const f = mockCast(original);
        const target = await prepare(f);
        expect(target).not.toBeNull();
        expect(f.files[0].text).toBe(original);
        expect((await f.commit([target!])).applied).toHaveLength(1);
        expect(f.files[0].text).toContain(expected.replaceAll('\n', '\r\n'));
        expect(f.files[0].text).toContain('Lizzy said the ball');
        expect(f.stored()).not.toContain('said the ball');
        const reopened = f.state();
        const book = await f.read();
        const undo = restoreTarget(book.rows[0], reopened.history[0], book);
        expect(undo).not.toBeNull();
        expect((await f.commit([undo!], reopened)).applied).toHaveLength(1);
        expect(f.files[0].text).toBe(original);
    });

    it('skips a changed profile, claimed alias, ambiguous links, and a later edit on undo', async () => {
        const f = mockCast(makeNote('Players: []\n'));
        const target = await prepare(f);
        const bio = { ...f.files[0], basename: 'Elizabeth Bennet', path: 'Profiles/Elizabeth Bennet.md' };
        Object.assign(f.plugin.app.metadataCache, { getFileCache: () => ({ frontmatter: { Class: 'Character' } }),
            getFirstLinkpathDest: () => bio });
        f.files.push(bio);
        expect((await f.commit([target!])).skipped).toHaveLength(1);
        const linked = await prepare(f);
        f.hooks.beforeWrite = () => { bio.stat.mtime++; };
        expect((await f.commit([linked!])).skipped).toHaveLength(1);
        f.hooks.beforeWrite = () => {};
        const fresh = await prepare(f);
        expect((await f.commit([fresh!])).applied).toHaveLength(1);
        const book = await f.read();
        const undo = restoreTarget(book.rows[0], f.store.history[0], book)!;
        f.files[0].text += 'Later';
        expect((await f.commit([undo])).skipped).toHaveLength(1);
        expect(f.files[0].text).toContain('Later');
        const field = castField({}, undefined)!;
        const proof = () => directory(f.plugin.app, undefined).proof('Lizzy', 'Elizabeth Bennet', field, 'Novel/Ball.md');
        f.files.push({ ...bio, path: 'Other/Elizabeth Bennet.md' });
        expect(proof()).toBeNull();
        f.files.pop();
        Object.assign(f.plugin.app.metadataCache, { getFileCache: (file: typeof bio) => ({
            frontmatter: { Class: 'Character', aliases: file === bio ? [] : ['Lizzy'] }
        }) });
        expect(proof()).toBeNull();
        Object.assign(f.plugin.app.metadataCache, { getFileCache: (file: typeof bio) => ({
            frontmatter: { Class: 'Character', aliases: file === bio ? [] : 'Jenny, LIZZY' }
        }) });
        expect(proof()).toBeNull();
    });

    it('keeps every approved link in order when the character property is absent', async () => {
        const f = mockCast(makeNote(''));
        const first = await prepare(f);
        const book = await f.read();
        const row = book.rows[0];
        const field = castField(row.rawFields, book.mapping)!;
        const proof = directory(f.plugin.app, book.mapping).proof('Jane', 'Jane Bennet', field, row.path)!;
        const second = { name: 'Jane', target: 'Jane Bennet', mode: 'alias' as const, proof };
        const pick = { ...selection(row, linkFor(second)), cast: [...first!.change.cast!, second] };
        f.store.save([pick]);
        const target = preview(row, pick, book)!;
        expect(target.change.absent).toBe(true);
        expect(target.change.replacement.trim()).toBe('"Players": ["[[Elizabeth Bennet|Lizzy]]","[[Jane Bennet|Jane]]"]');
        expect((await f.commit([target])).applied).toHaveLength(1);
        expect(f.files[0].text).toContain(target.change.replacement);
    });

    it('preserves linked paths and refuses conflicting identities or malformed properties', async () => {
        const edit = { name: 'Lizzy', target: 'Elizabeth Bennet', mode: 'merge' as const, proof: 'test' };
        expect(revise(['[[Lizzy]]'], [edit])).toEqual(['[[Elizabeth Bennet]]']);
        expect(revise(['[[Sisters/Jane|Lizzy]]'], [edit])).toBeNull();
        expect(revise([], [{ ...edit, target: 'X]]\nWhen: 1' }])).toBeNull();
        expect(castField({ Character: [], Players: ['Jane'] }, { Players: 'Character' })).toBeNull();
        for (const bad of ['Players: &cast ["Lizzy"]\n', 'Players: ["[[Other|Lizzy]]"]\n']) {
            expect(await prepare(mockCast(makeNote(bad)))).toBeNull();
        }
    });
});
