/**
 * Book from Community, written (contract "Plugin", spec section 9 and 14):
 * resumed, never half-finished, never two editors. The vault, Community and
 * plugin data are in-memory stand-ins, so each test can stop the run at the
 * step it names.
 */

import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getConfiguredActCount } from '../utils/acts';
import { CommunityShareError } from './communityShareClient';
import { obsidianBookTransferDeps, runBookTransfer, settleUnreadableTransfer, type BookTransferDeps, type BookTransferStart } from './bookTransferWriter';
import type { PlannedSceneNote } from './bookTransferPlan';
import type { BookTransferState } from './bookTransferDocument';
import type { CommunityBookTransferRecord } from '../types/settings';

const TRANSFER_ID = '55555555-5555-4555-8555-555555555555';
const FOLDER = 'Books/The Lighthouse';

const note = (sceneId: string, fileName: string, body = ''): PlannedSceneNote => ({
    sceneId,
    fileName,
    content: `---\nID: ${sceneId}\nClass: Scene\nAct: 1\n---\n\n${body}`,
    text: body ? 'exact' : 'none',
});

const NOTES = [note('scn_0a1b2c3d', '01 The Docks.md'), note('scn_0a1b2c3e', '02 Night Watch.md', 'It was cold.\n'), note('scn_0a1b2c3f', '03 Landfall.md')];

const start = (extra: Partial<BookTransferStart> = {}): BookTransferStart => ({
    transferId: TRANSFER_ID,
    notes: NOTES,
    folder: FOLDER,
    title: 'The Lighthouse',
    profileId: 'profile-1',
    connectionId: 'conn-1',
    ...extra,
});

interface World {
    deps: BookTransferDeps;
    files: Map<string, string>;
    folders: Set<string>;
    records: Map<string, CommunityBookTransferRecord>;
    /** Every step, in order: what the run did to the vault, plugin data and Community. */
    log: string[];
    creates: Map<string, number>;
    server: {
        done: (sceneIds: string[], bookKey: string) => Promise<void>;
        state: () => Promise<BookTransferState>;
    };
    registered: CommunityBookTransferRecord[];
    /** What Book Manager says against the folder becoming a book (a book added since the preview overlaps it). */
    registerProblem: string | null;
    /** Settings saves are held: this vault's settings file is missing or unreadable. */
    settingsHeld?: boolean;
    /** Make the next plugin-data save throw, as if the app closed there. */
    closeAppOnPut?: (record: CommunityBookTransferRecord) => boolean;
}

/**
 * The record is saved, and the app closes before the folder is made: the store keeps the record as it was saved.
 * (A folder that fails to be made while the app runs ends the record instead: see "a folder that can't be made".)
 */
async function appClosesBeforeFolderIsMade(w: World): Promise<void> {
    const { createFolder } = w.deps.vault;
    const { put } = w.deps.store;
    let saved: CommunityBookTransferRecord | undefined;
    w.deps.store.put = async (transferId, record) => { saved = record; await put(transferId, record); };
    w.deps.vault.createFolder = async () => { throw new Error('The app closed.'); };
    await runBookTransfer(w.deps, start());
    w.deps.vault.createFolder = createFolder;
    w.deps.store.put = put;
    if (saved) w.records.set(TRANSFER_ID, saved);
}

function world(folders: string[] = ['Books']): World {
    const w: World = {
        files: new Map(),
        folders: new Set(folders),
        records: new Map(),
        log: [],
        creates: new Map(),
        registered: [],
        registerProblem: null,
        server: {
            done: async () => undefined,
            state: async () => ({ state: 'open', expiresAt: '2026-11-22T12:00:00Z' }),
        },
    } as unknown as World; // SAFE: deps is set just below
    w.deps = {
        vault: {
            exists: async path => w.files.has(path) || w.folders.has(path),
            isEmptyFolder: async path => w.folders.has(path) && ![...w.files.keys(), ...w.folders].some(entry => entry.startsWith(`${path}/`)),
            createFolder: async path => {
                if (w.folders.has(path) || w.files.has(path)) throw new Error('Folder already exists.');
                w.log.push(`createFolder ${path}`);
                w.folders.add(path);
            },
            create: async (path, content) => {
                if (w.files.has(path)) throw new Error('File already exists.');
                w.log.push(`create ${path}`);
                w.creates.set(path, (w.creates.get(path) ?? 0) + 1);
                w.files.set(path, content);
            },
            read: async path => {
                const content = w.files.get(path);
                if (content === undefined) throw new Error('No such file.');
                return content;
            },
            notesIn: async folder => [...w.files.keys()].filter(path => path.startsWith(`${folder}/`) && path.endsWith('.md')),
        },
        server: {
            done: async (_transferId, done) => {
                w.log.push(`done ${done.pluginBookKey} ${done.sceneIds.join(',')}`);
                await w.server.done(done.sceneIds, done.pluginBookKey);
                return { projectId: '33333333-3333-4333-8333-333333333333', pluginBookKey: done.pluginBookKey };
            },
            state: async () => {
                w.log.push('state');
                return w.server.state();
            },
        },
        store: {
            get: transferId => w.records.get(transferId),
            put: async (transferId, record) => {
                if (w.closeAppOnPut?.(record)) {
                    w.closeAppOnPut = undefined;
                    throw new Error('The app closed.');
                }
                w.log.push(`put ${record.phase} ${Object.keys(record.notes).length}`);
                w.records.set(transferId, record);
            },
            remove: async transferId => {
                w.log.push('remove');
                w.records.delete(transferId);
            },
        },
        registerProblem: () => w.registerProblem,
        register: async record => {
            w.log.push('register');
            w.registered.push(record);
        },
        registered: record => w.registered.some(book => book.bookId === record.bookId),
        settingsHeld: () => w.settingsHeld === true,
        now: () => '2026-11-21T12:00:00Z',
    };
    return w;
}

const insideFolder = (path: string) => path === FOLDER || path.startsWith(`${FOLDER}/`);

describe('writing a book from Community', () => {
    it('while settings saves are held, writes nothing and says why', async () => {
        const w = world();
        w.settingsHeld = true;
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({ kind: 'stopped', message: t('ui.bookFromCommunity.settingsHeld') });
        expect(w.log).toEqual([]);
        expect(w.records.size).toBe(0);
    });

    it('saves its record first, writes one note per scene in a new folder, checks, tells Community, then registers', async () => {
        const w = world();
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'done', title: 'The Lighthouse', folder: FOLDER });
        const bookId = (outcome as { bookId: string }).bookId;
        expect(w.log).toEqual([
            'put writing 0',
            `createFolder ${FOLDER}`,
            'put writing 0',
            `create ${FOLDER}/01 The Docks.md`, 'put writing 1',
            `create ${FOLDER}/02 Night Watch.md`, 'put writing 2',
            `create ${FOLDER}/03 Landfall.md`, 'put writing 3',
            'put written 3',
            `done ${bookId} scn_0a1b2c3d,scn_0a1b2c3e,scn_0a1b2c3f`,
            'register',
            'remove',
        ]);
        expect(w.files.get(`${FOLDER}/02 Night Watch.md`)).toBe(NOTES[1].content);
        expect(w.registered).toEqual([expect.objectContaining({ bookId, folder: FOLDER, title: 'The Lighthouse' })]);
        expect(w.records.size).toBe(0);
    });

    it('the record holds where the notes go and which were written, never the timeline or any text', async () => {
        const w = world();
        let seen: CommunityBookTransferRecord | undefined;
        w.server.done = async () => { seen = w.records.get(TRANSFER_ID); };
        await runBookTransfer(w.deps, start());
        expect(seen).toEqual({
            schemaVersion: 1,
            profileId: 'profile-1',
            connectionId: 'conn-1',
            bookId: expect.any(String),
            folder: FOLDER,
            title: 'The Lighthouse',
            folderCreated: true,
            notes: {
                scn_0a1b2c3d: `${FOLDER}/01 The Docks.md`,
                scn_0a1b2c3e: `${FOLDER}/02 Night Watch.md`,
                scn_0a1b2c3f: `${FOLDER}/03 Landfall.md`,
            },
            drafts: [],
            phase: 'written',
            startedAt: '2026-11-21T12:00:00Z',
        });
        expect(JSON.stringify(seen)).not.toContain('It was cold');
    });

    it('names the Writing Studio drafts the notes carry when telling Community, also after a restart', async () => {
        const w = world();
        const sent: Array<readonly unknown[]> = [];
        const done = w.deps.server.done;
        w.deps.server.done = async (transferId, body) => { sent.push(body.drafts); return done(transferId, body); };
        w.server.done = async () => { throw new Error('offline'); };
        const drafts = [{ sceneId: 'scn_0a1b2c3e', revision: 4 }];
        expect(await runBookTransfer(w.deps, start({ drafts }))).toMatchObject({ kind: 'stopped' });
        expect(w.records.get(TRANSFER_ID)?.drafts).toEqual(drafts);
        // Continue after a restart has no plan: the record names the drafts.
        w.server.done = async () => undefined;
        expect(await runBookTransfer(w.deps, start({ notes: undefined, drafts: undefined }))).toMatchObject({ kind: 'done' });
        expect(sent).toEqual([drafts, drafts]);
    });

    it('Continue names the plan\'s newer draft revisions for the notes still to write', async () => {
        const w = world();
        const sent: Array<readonly unknown[]> = [];
        const done = w.deps.server.done;
        w.deps.server.done = async (transferId, body) => { sent.push(body.drafts); return done(transferId, body); };
        // The app closes once the first note is written and recorded.
        w.closeAppOnPut = record => Object.keys(record.notes).length === 2;
        const first = [{ sceneId: 'scn_0a1b2c3d', revision: 1 }, { sceneId: 'scn_0a1b2c3f', revision: 2 }];
        await expect(runBookTransfer(w.deps, start({ drafts: first }))).rejects.toThrow('The app closed.');
        // The author edited both drafts on Community before choosing Continue.
        const plan = [{ sceneId: 'scn_0a1b2c3d', revision: 3 }, { sceneId: 'scn_0a1b2c3f', revision: 7 }];
        expect(await runBookTransfer(w.deps, start({ drafts: plan }))).toMatchObject({ kind: 'done' });
        expect(sent).toEqual([[{ sceneId: 'scn_0a1b2c3d', revision: 1 }, { sceneId: 'scn_0a1b2c3f', revision: 7 }]]);
    });

    it('a second run of the same book while the first is writing writes nothing', async () => {
        const w = world();
        let release: () => void = () => undefined;
        const held = new Promise<void>(resolve => { release = resolve; });
        const createFolder = w.deps.vault.createFolder;
        w.deps.vault.createFolder = async path => { await held; await createFolder(path); };
        const first = runBookTransfer(w.deps, start());
        const second = await runBookTransfer(w.deps, start());
        expect(second).toEqual({ kind: 'stopped', message: 'Radial Timeline is writing this book in another window. Its progress shows there.' });
        release();
        expect(await first).toMatchObject({ kind: 'done' });
        expect([...w.creates.values()].every(count => count === 1)).toBe(true);
    });

    it('writes nothing outside the new folder', async () => {
        const w = world();
        await runBookTransfer(w.deps, start());
        const touched = w.log.filter(step => step.startsWith('create')).map(step => step.slice(step.indexOf(' ') + 1));
        expect(touched.length).toBeGreaterThan(0);
        expect(touched.every(insideFolder)).toBe(true);
    });

    it('refuses a planned name that would leave the folder, before writing it', async () => {
        const w = world();
        const outside = [NOTES[0], { ...NOTES[1], fileName: '../Elsewhere.md' }];
        await expect(runBookTransfer(w.deps, start({ notes: outside }))).rejects.toThrow(/outside the new book folder/);
        expect([...w.files.keys()].every(insideFolder)).toBe(true);
        expect(w.files.has('Books/Elsewhere.md')).toBe(false);
        expect(w.log).not.toContain('register');
    });
});

describe('resuming', () => {
    it('continues after the app closed mid-write, and never writes a note twice', async () => {
        const w = world();
        w.closeAppOnPut = record => Object.keys(record.notes).length === 2;
        await expect(runBookTransfer(w.deps, start())).rejects.toThrow('The app closed.');
        expect(w.log).not.toContain('register');
        // The second note is on disk; the record saved before the close lists only the first.
        expect(Object.keys(w.records.get(TRANSFER_ID)!.notes)).toEqual(['scn_0a1b2c3d']);

        const again = await runBookTransfer(w.deps, start({ folder: 'Ignored/Because a record exists' }));
        expect(again).toMatchObject({ kind: 'done', folder: FOLDER });
        expect([...w.creates.values()].every(count => count === 1)).toBe(true);
        expect(w.creates.size).toBe(3);
    });

    it('continues in the record\'s folder with the record\'s book id', async () => {
        const w = world();
        w.closeAppOnPut = record => Object.keys(record.notes).length === 1;
        await expect(runBookTransfer(w.deps, start())).rejects.toThrow();
        const bookId = w.records.get(TRANSFER_ID)!.bookId;
        const again = await runBookTransfer(w.deps, start({ folder: 'Somewhere Else' }));
        expect(again).toMatchObject({ kind: 'done', bookId, folder: FOLDER });
        expect(w.folders.has('Somewhere Else')).toBe(false);
    });

    it('stops at a note it did not write, and replaces nothing', async () => {
        const w = world();
        w.closeAppOnPut = record => Object.keys(record.notes).length === 1;
        await expect(runBookTransfer(w.deps, start())).rejects.toThrow();
        // While the app was closed, the author's own note took the second name.
        w.files.set(`${FOLDER}/02 Night Watch.md`, 'The author\'s own note.');
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({ kind: 'stopped', message: expect.stringContaining('02 Night Watch.md is in the folder') });
        expect(w.files.get(`${FOLDER}/02 Night Watch.md`)).toBe('The author\'s own note.');
        expect(w.log).not.toContain('register');
    });

    it('a failed write stops with the reason, and Continue writes the rest', async () => {
        const w = world();
        const create = w.deps.vault.create;
        let failOnce = true;
        w.deps.vault.create = async (path, content) => {
            if (failOnce && path.endsWith('03 Landfall.md')) {
                failOnce = false;
                throw new Error('Disk full.');
            }
            return create(path, content);
        };
        const first = await runBookTransfer(w.deps, start());
        expect(first).toEqual({ kind: 'stopped', message: 'Could not write 03 Landfall.md (Disk full). Choose Continue to write the rest.' });
        expect(await runBookTransfer(w.deps, start())).toMatchObject({ kind: 'done' });
        expect(w.creates.get(`${FOLDER}/01 The Docks.md`)).toBe(1);
    });
});

describe('the folder', () => {
    it('is never written into when it is already in the vault', async () => {
        const w = world(['Books', FOLDER]);
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.records.size).toBe(0);
        expect(w.files.size).toBe(0);
    });

    it('a folder with something in it that appeared after the record, before the folder was made, ends the record with nothing written', async () => {
        const w = world();
        // The record is saved; the app closes before the folder is made.
        await appClosesBeforeFolderIsMade(w);
        expect(w.records.get(TRANSFER_ID)?.folderCreated).toBe(false);
        w.folders.add(FOLDER);
        w.files.set(`${FOLDER}/Someone else.md`, 'Not this book.');
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.records.size).toBe(0);
        expect(w.files.size).toBe(1);
        expect(w.files.get(`${FOLDER}/Someone else.md`)).toBe('Not this book.');
    });

    it('a folder made just before the app closed, before the record said so, is the run\'s own: Continue writes into it', async () => {
        const w = world();
        w.closeAppOnPut = record => record.folderCreated;
        await expect(runBookTransfer(w.deps, start())).rejects.toThrow('The app closed.');
        expect(w.folders.has(FOLDER)).toBe(true);
        expect(w.records.get(TRANSFER_ID)?.folderCreated).toBe(false);

        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'done', folder: FOLDER });
        expect(w.log.filter(step => step.startsWith('createFolder'))).toHaveLength(1);
        expect(w.creates.size).toBe(3);
    });

    it('an empty folder at another spelling of the record\'s folder is not taken as the run\'s own', async () => {
        const w = world();
        await appClosesBeforeFolderIsMade(w);
        // A file system that ignores case reports the other spelling as the same folder.
        w.folders.add('Books/the lighthouse');
        w.deps.vault.exists = async path => [...w.folders, ...w.files.keys()].some(entry => entry.toLowerCase() === path.toLowerCase());
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.records.size).toBe(0);
        expect(w.files.size).toBe(0);
    });
});

describe('a folder deleted while the run was stopped, and one of the author\'s own made at its path', () => {
    const stopAfterFirstNote = async (w: World): Promise<void> => {
        w.closeAppOnPut = record => Object.keys(record.notes).length === 2;
        await expect(runBookTransfer(w.deps, start())).rejects.toThrow('The app closed.');
    };
    const replaceFolder = (w: World): void => {
        for (const path of [...w.files.keys()]) if (insideFolder(path)) w.files.delete(path);
        w.files.set(`${FOLDER}/My own chapter.md`, '---\nClass: Scene\n---\nThe author\'s own words.');
    };

    it('Continue adds nothing to it, never makes it a book, and the record goes', async () => {
        const w = world();
        await stopAfterFirstNote(w);
        replaceFolder(w);
        const creates = w.log.filter(step => step.startsWith('create ')).length;
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({
            kind: 'stopped', folderGone: true,
            message: `${FOLDER} is no longer the folder this book was being written into, so it stays as it is. Choose a folder for the book, then Add to vault.`,
        });
        expect(w.log.filter(step => step.startsWith('create ')).length).toBe(creates);
        expect([...w.files.keys()].filter(insideFolder)).toEqual([`${FOLDER}/My own chapter.md`]);
        expect(w.log.some(step => step.startsWith('done'))).toBe(false);
        expect(w.registered).toEqual([]);
        expect(w.records.size).toBe(0);
    });

    /** Every note written, done sent, and neither its answer nor the state check came back. */
    const writtenAndAnswerLost = async (w: World): Promise<string> => {
        w.server.done = async () => { throw new Error('offline'); };
        w.server.state = async () => { throw new Error('offline'); };
        expect(await runBookTransfer(w.deps, start())).toMatchObject({ kind: 'stopped' });
        const record = w.records.get(TRANSFER_ID)!;
        expect(record.phase).toBe('written');
        replaceFolder(w);
        w.server.done = async () => undefined;
        return record.bookId;
    };

    it('the same once every note was written, when Community says the transfer is still open', async () => {
        const w = world();
        await writtenAndAnswerLost(w);
        w.server.state = async () => ({ state: 'open', expiresAt: 'x' });
        const outcome = await runBookTransfer(w.deps, start({ notes: undefined }));
        expect(outcome).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.log.filter(step => step.startsWith('done'))).toHaveLength(1);
        expect(w.registered).toEqual([]);
        expect(w.records.size).toBe(0);
    });

    it.each<[string, () => Promise<BookTransferState>]>([
        ['cancelled', async () => ({ state: 'cancelled', cancelReason: 'cancelled_by_author', expiresAt: 'x' })],
        ['expired', async () => ({ state: 'expired', expiresAt: 'x' })],
        ['done for another book', async () => ({ state: 'done', pluginBookKey: 'another-book', expiresAt: 'x' })],
        ['no longer held', async () => { throw new CommunityShareError('transfer_not_found', 'Community has no such transfer.'); }],
    ])('the same once every note was written, when Community says the transfer ended (%s)', async (_case, state) => {
        const w = world();
        await writtenAndAnswerLost(w);
        w.server.state = state;
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.registered).toEqual([]);
        expect(w.records.size).toBe(0);
    });

    it('Community took the book but its answer was lost: the record and its book id stay, and the author is told what to do', async () => {
        const w = world();
        const bookId = await writtenAndAnswerLost(w);
        w.server.state = async () => ({ state: 'done', pluginBookKey: bookId, expiresAt: 'x' });
        const outcome = await runBookTransfer(w.deps, start({ notes: undefined }));
        expect(outcome).toEqual({
            kind: 'stopped',
            message: `Radial Timeline Community now edits this book from this vault. Put its scene notes back in ${FOLDER}, then choose Continue. To edit the book on the website instead, choose Disconnect this book from the vault under Recovery on its Share page.`,
        });
        expect(w.records.get(TRANSFER_ID)).toMatchObject({ phase: 'written', bookId });
        expect(w.registered).toEqual([]);
        // The author's own folder is left as it is.
        expect([...w.files.keys()].filter(insideFolder)).toEqual([`${FOLDER}/My own chapter.md`]);

        // The notes put back, Continue registers the book under the id Community holds.
        w.files.delete(`${FOLDER}/My own chapter.md`);
        for (const planned of NOTES) w.files.set(`${FOLDER}/${planned.fileName}`, planned.content);
        w.server.done = async () => { throw new CommunityShareError('transfer_done', 'Already done.'); };
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toMatchObject({ kind: 'done', bookId });
        expect(w.registered).toEqual([expect.objectContaining({ bookId })]);
        expect(w.records.size).toBe(0);
    });

    it.each<[string, () => Promise<BookTransferState>, string]>([
        ['not answered', async () => { throw new Error('offline'); }, 'Radial Timeline Community has not confirmed yet. Choose Continue to ask again.'],
        ['done for a book it does not name', async () => ({ state: 'done', expiresAt: 'x' }), 'The Radial Timeline Community website sent an unexpected answer for this book. Try again.'],
    ])('Community %s: the record stays as it was', async (_case, state, message) => {
        const w = world();
        const bookId = await writtenAndAnswerLost(w);
        w.server.state = state;
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toEqual({ kind: 'stopped', message });
        expect(w.records.get(TRANSFER_ID)).toMatchObject({ phase: 'written', bookId });
        expect(w.registered).toEqual([]);
    });

    it('a book Book Manager already holds: the record that was left goes, without asking Community', async () => {
        const w = world();
        const bookId = await writtenAndAnswerLost(w);
        w.registered.push({ ...w.records.get(TRANSFER_ID)! });
        const asked = w.log.filter(step => step === 'state').length;
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toMatchObject({ kind: 'done', bookId });
        expect(w.log.filter(step => step === 'state').length).toBe(asked);
        expect(w.records.size).toBe(0);
    });

    it('a folder made but deleted before any note was written: the record goes', async () => {
        const w = world();
        w.closeAppOnPut = record => record.folderCreated && Object.keys(record.notes).length === 1;
        await expect(runBookTransfer(w.deps, start())).rejects.toThrow('The app closed.');
        expect(w.records.get(TRANSFER_ID)).toMatchObject({ folderCreated: true, notes: {} });
        w.folders.delete(FOLDER);
        w.files.clear();
        expect(await runBookTransfer(w.deps, start())).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.records.size).toBe(0);
        expect(w.files.size).toBe(0);
    });

    it('one written note gone after writing finished: restore it, the folder is still the book\'s', async () => {
        const w = world();
        w.server.done = async () => { throw new Error('offline'); };
        w.server.state = async () => { throw new Error('offline'); };
        await runBookTransfer(w.deps, start());
        w.files.delete(`${FOLDER}/02 Night Watch.md`);
        w.server.done = async () => undefined;
        expect(await runBookTransfer(w.deps, start({ notes: undefined })))
            .toEqual({ kind: 'stopped', message: '02 Night Watch.md is missing or its ID line changed. Restore it, then choose Continue.' });
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
        expect(w.registered).toEqual([]);
    });
});

describe('a folder Book Manager cannot take as a book yet', () => {
    const overlap = 'Books/The Lighthouse now overlaps the book Books in Book Manager. Change that book’s source folder, or remove it from Book Manager, then choose Continue.';

    it('a book added since the preview overlaps the folder: Community is not told, and Continue finishes once it is put right', async () => {
        const w = world();
        w.registerProblem = overlap;
        expect(await runBookTransfer(w.deps, start())).toEqual({ kind: 'stopped', message: overlap });
        // Community still edits the book: nothing was sent to move it.
        expect(w.log.some(step => step.startsWith('done'))).toBe(false);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
        w.registerProblem = null;
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toMatchObject({ kind: 'done' });
        expect(w.registered).toHaveLength(1);
    });

    it('Book Manager failing after Community confirmed keeps the record, and Continue registers', async () => {
        const w = world();
        const register = w.deps.register;
        w.deps.register = async () => { throw new Error('Settings could not be saved.'); };
        expect(await runBookTransfer(w.deps, start()))
            .toEqual({ kind: 'stopped', message: 'The notes are written and Radial Timeline Community has the book. Choose Continue to add it to Book Manager.' });
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
        w.deps.register = register;
        let bookId = '';
        w.server.done = async (_ids, key) => { bookId = key; throw new CommunityShareError('transfer_done', 'Already done.'); };
        w.server.state = async () => ({ state: 'done', pluginBookKey: bookId, expiresAt: 'x' });
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toMatchObject({ kind: 'done' });
        expect(w.registered).toHaveLength(1);
        expect(w.records.size).toBe(0);
    });

    it('in Obsidian: a book overlapping the folder, other than this one, is named', () => {
        const record = { bookId: 'book-new', folder: 'Books/The Lighthouse' } as CommunityBookTransferRecord;
        const plugin = (books: Array<{ id: string; title: string; sourceFolder: string }>) => ({ app: { vault: {} }, settings: { books } });
        expect(obsidianBookTransferDeps(plugin([{ id: 'b1', title: 'Collected', sourceFolder: 'Books' }]) as never).registerProblem(record))
            .toBe('Books/The Lighthouse now overlaps the book Collected in Book Manager. Change that book’s source folder, or remove it from Book Manager, then choose Continue.');
        expect(obsidianBookTransferDeps(plugin([{ id: 'book-new', title: 'The Lighthouse', sourceFolder: 'Books/The Lighthouse' }]) as never).registerProblem(record)).toBeNull();
        expect(obsidianBookTransferDeps(plugin([{ id: 'b2', title: 'Elsewhere', sourceFolder: 'Other' }]) as never).registerProblem(record)).toBeNull();
    });
});

describe('the vault check on disk (Obsidian)', () => {
    const plugin = (onDisk: string[], folders: Record<string, { children: unknown[]; onDisk: string[] }> = {}) => ({
        app: {
            vault: {
                getAllLoadedFiles: () => [],
                getFolderByPath: (path: string) => (folders[path] ? { path, children: folders[path].children } : null),
                adapter: {
                    exists: async (path: string) => onDisk.includes(path),
                    list: async (path: string) => ({ files: folders[path]?.onDisk ?? [], folders: [] }),
                },
            },
        },
        settings: {},
    });

    it('a path Obsidian has not listed but the disk holds counts as taken', async () => {
        const deps = obsidianBookTransferDeps(plugin(['Books/Wait']) as never);
        expect(await deps.vault.exists('Books/Wait')).toBe(true);
        expect(await deps.vault.exists('Books/Elsewhere')).toBe(false);
    });

    it('a folder is empty only when Obsidian and the disk both find nothing in it', async () => {
        const deps = obsidianBookTransferDeps(plugin([], {
            'Books/Empty': { children: [], onDisk: [] },
            'Books/Hidden file': { children: [], onDisk: ['Books/Hidden file/.sync'] },
            'Books/Listed': { children: [{}], onDisk: [] },
        }) as never);
        expect(await deps.vault.isEmptyFolder('Books/Empty')).toBe(true);
        expect(await deps.vault.isEmptyFolder('Books/Hidden file')).toBe(false);
        expect(await deps.vault.isEmptyFolder('Books/Listed')).toBe(false);
        expect(await deps.vault.isEmptyFolder('Books/Missing')).toBe(false);
    });

    it('a note the disk already holds is never written over: the run stops with a sentence', async () => {
        const w = world();
        // Obsidian does not list the note; the disk has one at its path (Windows spells "Landfall." as "Landfall").
        w.deps.vault.exists = async path => w.files.has(path) || w.folders.has(path) || path === `${FOLDER}/03 Landfall.md`;
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({ kind: 'stopped', message: '03 Landfall.md is in the folder and was not written for this book. Rename it, then choose Continue.' });
        expect(w.creates.has(`${FOLDER}/03 Landfall.md`)).toBe(false);
        expect(w.log).not.toContain('register');
    });
});

describe('the check on disk', () => {
    it('stops when a written note lost its ID line, and tells Community nothing', async () => {
        const w = world();
        const create = w.deps.vault.create;
        w.deps.vault.create = async (path, content) => create(path, path.endsWith('02 Night Watch.md') ? content.replace('ID: scn_0a1b2c3e\n', '') : content);
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({ kind: 'stopped', message: '02 Night Watch.md is missing or its ID line changed. Restore it, then choose Continue.' });
        expect(w.log.some(step => step.startsWith('done'))).toBe(false);
    });

    it('stops when two notes in the folder hold one scene ID', async () => {
        const w = world();
        // A sync service drops a copy of the first note into the new folder as it is made.
        const createFolder = w.deps.vault.createFolder;
        w.deps.vault.createFolder = async path => {
            await createFolder(path);
            w.files.set(`${FOLDER}/01 The Docks copy.md`, NOTES[0].content);
        };
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({ kind: 'stopped', message: `Two notes in ${FOLDER} hold the scene ID scn_0a1b2c3d. Give the copy its own ID, then choose Continue.` });
        expect(w.log.some(step => step.startsWith('done'))).toBe(false);
    });

    it.each<[string, (w: World) => void]>([
        ['before Community was told', w => { w.registerProblem = 'Books/The Lighthouse now overlaps the book Books in Book Manager.'; }],
        ['after Community\'s answer was lost', w => {
            w.server.done = async () => { throw new Error('offline'); };
            w.server.state = async () => { throw new Error('offline'); };
        }],
        ['after Book Manager could not take the book', w => { w.deps.register = async () => { throw new Error('Settings could not be saved.'); }; }],
    ])('a copy that arrived after the first check, %s, stops Continue before Community is told or the book registered', async (_case, stopFirstRun) => {
        const w = world();
        const register = w.deps.register;
        stopFirstRun(w);
        expect(await runBookTransfer(w.deps, start())).toMatchObject({ kind: 'stopped' });
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
        const told = w.log.filter(step => step.startsWith('done')).length;

        w.registerProblem = null;
        w.deps.register = register;
        w.server.done = async () => undefined;
        w.server.state = async () => ({ state: 'open', expiresAt: 'x' });
        w.files.set(`${FOLDER}/02 Night Watch copy.md`, NOTES[1].content);
        expect(await runBookTransfer(w.deps, start({ notes: undefined })))
            .toEqual({ kind: 'stopped', message: `Two notes in ${FOLDER} hold the scene ID scn_0a1b2c3e. Give the copy its own ID, then choose Continue.` });
        expect(w.log.filter(step => step.startsWith('done')).length).toBe(told);
        expect(w.registered).toEqual([]);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');

        // The copy given its own ID, Continue finishes.
        w.files.set(`${FOLDER}/02 Night Watch copy.md`, NOTES[1].content.replace('scn_0a1b2c3e', 'scn_0a1b2c99'));
        expect(await runBookTransfer(w.deps, start({ notes: undefined }))).toMatchObject({ kind: 'done' });
        expect(w.registered).toHaveLength(1);
    });
});

describe('telling Community', () => {
    it('a lost answer is settled by asking: done for this book registers it', async () => {
        const w = world();
        w.server.done = async () => { throw new Error('net::ERR_CONNECTION_RESET'); };
        let bookId = '';
        w.server.state = async () => ({ state: 'done', pluginBookKey: bookId, expiresAt: '2026-11-22T12:00:00Z' });
        w.deps.store.put = (put => async (id: string, record: CommunityBookTransferRecord) => { bookId = record.bookId; await put(id, record); })(w.deps.store.put);
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'done', bookId });
        expect(w.log.slice(-4)).toEqual([expect.stringMatching(/^done /), 'state', 'register', 'remove']);
    });

    it('a lost answer with the transfer still open keeps the record, and Continue sends done again without rewriting', async () => {
        const w = world();
        w.server.done = async () => { throw new Error('net::ERR_TIMED_OUT'); };
        const first = await runBookTransfer(w.deps, start());
        expect(first).toEqual({ kind: 'stopped', message: 'Radial Timeline Community has not confirmed yet. Choose Continue to ask again.' });
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
        expect(w.registered).toEqual([]);

        w.server.done = async () => undefined;
        const second = await runBookTransfer(w.deps, start({ notes: undefined }));
        expect(second).toMatchObject({ kind: 'done' });
        expect(w.log.filter(step => step.startsWith('done'))).toHaveLength(2);
        expect(w.creates.size).toBe(3);
        expect([...w.creates.values()].every(count => count === 1)).toBe(true);
        expect(w.registered).toHaveLength(1);
    });

    it('a lost answer when Community cannot be asked either says so and keeps everything', async () => {
        const w = world();
        w.server.done = async () => { throw new Error('offline'); };
        w.server.state = async () => { throw new Error('offline'); };
        expect(await runBookTransfer(w.deps, start())).toEqual({ kind: 'stopped', message: 'Radial Timeline Community has not confirmed yet. Choose Continue to ask again.' });
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
    });

    const ended: Array<[string, BookTransferState, CommunityShareError]> = [
        ['cancelled on the website', { state: 'cancelled', cancelReason: 'cancelled_by_author', expiresAt: 'x' }, new CommunityShareError('transfer_cancelled', 'This was cancelled on the book\'s Share page.')],
        ['expired', { state: 'expired', expiresAt: 'x' }, new CommunityShareError('transfer_expired', 'This expired. Add the book to your vault again from its Share page.')],
        ['cancelled because the timeline changed', { state: 'cancelled', cancelReason: 'timeline_changed', expiresAt: 'x' }, new CommunityShareError('timeline_changed', 'The timeline changed on Community.')],
        ['done for another book', { state: 'done', pluginBookKey: 'another-book', expiresAt: 'x' }, new CommunityShareError('transfer_done_with_other_book', 'Another book finished this.')],
    ];

    it.each(ended)('%s after writing: the notes stay, nothing is registered, and the record waits for the author', async (_case, state, refusal) => {
        const w = world();
        w.server.done = async () => { throw refusal; };
        w.server.state = async () => state;
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toEqual({ kind: 'cancelled', title: 'The Lighthouse', folder: FOLDER });
        expect(w.registered).toEqual([]);
        expect(w.files.size).toBe(3);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('cancelled');
        // Opened again, it says the same and writes nothing.
        const creates = w.creates.size;
        expect(await runBookTransfer(w.deps, start())).toEqual({ kind: 'cancelled', title: 'The Lighthouse', folder: FOLDER });
        expect(w.creates.size).toBe(creates);
    });

    it('a transfer Community no longer holds has ended: the notes stay and the record waits for the author', async () => {
        const w = world();
        const gone = new CommunityShareError('transfer_not_found', 'Community has no such transfer.');
        w.server.done = async () => { throw gone; };
        w.server.state = async () => { throw gone; };
        expect(await runBookTransfer(w.deps, start())).toEqual({ kind: 'cancelled', title: 'The Lighthouse', folder: FOLDER });
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('cancelled');
        expect(w.files.size).toBe(3);
        expect(w.registered).toEqual([]);
    });

    it('a refusal while the transfer is still open is shown as Community sent it', async () => {
        const w = world();
        const sentence = 'The scene list changed on Community. Open the book\'s Share page, then add the book again.';
        w.server.done = async () => { throw new CommunityShareError('scene_ids_mismatch', sentence); };
        expect(await runBookTransfer(w.deps, start())).toEqual({ kind: 'stopped', message: sentence });
        expect(w.registered).toEqual([]);
    });

    it('a refusal this plugin has never seen is shown as Community sent it', async () => {
        const w = world();
        w.server.done = async () => { throw new CommunityShareError('a_new_refusal', 'A sentence from a newer server. Do this next.'); };
        w.server.state = async () => { throw new Error('offline'); };
        expect(await runBookTransfer(w.deps, start())).toEqual({ kind: 'stopped', message: 'A sentence from a newer server. Do this next.' });
    });

    it('done with no book named is not taken as done', async () => {
        const w = world();
        w.server.done = async () => { throw new Error('lost'); };
        w.server.state = async () => ({ state: 'done', expiresAt: 'x' });
        expect(await runBookTransfer(w.deps, start())).toMatchObject({ kind: 'stopped' });
        expect(w.registered).toEqual([]);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('written');
    });

    it('registers only after Community confirms', async () => {
        const w = world();
        let registeredBeforeDone = false;
        w.server.done = async () => { registeredBeforeDone = w.registered.length > 0; };
        await runBookTransfer(w.deps, start());
        expect(registeredBeforeDone).toBe(false);
        expect(w.log.indexOf('register')).toBeGreaterThan(w.log.findIndex(step => step.startsWith('done')));
    });
});

describe('a book that can no longer be read from Community', () => {
    const recorded = (w: World, phase: CommunityBookTransferRecord['phase'] = 'writing'): void => {
        w.records.set(TRANSFER_ID, {
            schemaVersion: 1,
            profileId: 'profile-1',
            connectionId: 'conn-1',
            bookId: 'book-1',
            folder: FOLDER,
            title: 'The Lighthouse',
            folderCreated: true,
            notes: { scn_0a1b2c3d: `${FOLDER}/01 The Docks.md` },
            drafts: [],
            phase,
            startedAt: '2026-11-21T12:00:00Z',
        });
    };
    const notFound = new CommunityShareError('transfer_not_found', 'Community has no such transfer.');

    it('read answered transfer_not_found: the record is canceled without asking again, so the card offers its dismiss button', async () => {
        const w = world();
        recorded(w);
        expect(await settleUnreadableTransfer(w.deps, TRANSFER_ID.toUpperCase(), notFound)).toBe(true);
        expect(w.records.get(TRANSFER_ID)).toMatchObject({ phase: 'cancelled', folder: FOLDER, notes: { scn_0a1b2c3d: `${FOLDER}/01 The Docks.md` } });
        expect(w.log).not.toContain('state');
    });

    it('state answered transfer_not_found: the record is canceled', async () => {
        const w = world();
        recorded(w);
        w.server.state = async () => { throw notFound; };
        expect(await settleUnreadableTransfer(w.deps, TRANSFER_ID, new Error('offline'))).toBe(true);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('cancelled');
    });

    it('cancelled or expired on Community: the record is canceled', async () => {
        const w = world();
        recorded(w);
        w.server.state = async () => ({ state: 'expired', expiresAt: 'x' });
        expect(await settleUnreadableTransfer(w.deps, TRANSFER_ID, new Error('read failed'))).toBe(true);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('cancelled');
    });

    const kept: Array<[string, () => Promise<BookTransferState>]> = [
        ['still open', async () => ({ state: 'open', expiresAt: 'x' })],
        ['done for this book', async () => ({ state: 'done', pluginBookKey: 'book-1', expiresAt: 'x' })],
        ['done for a book it does not name', async () => ({ state: 'done', expiresAt: 'x' })],
        ['not answered', async () => { throw new Error('offline'); }],
        ['refused for another reason', async () => { throw new CommunityShareError('sharing_level_required', 'Choose a level.'); }],
    ];

    it.each(kept)('%s: the record is kept as it was', async (_case, state) => {
        const w = world();
        recorded(w);
        w.server.state = state;
        expect(await settleUnreadableTransfer(w.deps, TRANSFER_ID, new Error('read failed'))).toBe(false);
        expect(w.records.get(TRANSFER_ID)?.phase).toBe('writing');
    });

    it('without a record, nothing is saved', async () => {
        const w = world();
        expect(await settleUnreadableTransfer(w.deps, TRANSFER_ID, notFound)).toBe(false);
        expect(w.records.size).toBe(0);
    });
});

// Code fixes 2026-11-22 (CODEFIX-2026-11-22): a folder that could not be made left the record in `writing`, and
// the card could not be dismissed.
describe('a folder that can\'t be made', () => {
    it('ends the record, so the card goes and the author can pick a name', async () => {
        const w = world();
        w.deps.vault.createFolder = async () => { throw new Error('Permission denied.'); };
        const outcome = await runBookTransfer(w.deps, start());
        expect(outcome).toMatchObject({ kind: 'stopped', folderGone: true });
        expect(w.records.size).toBe(0);
        expect(w.files.size).toBe(0);
    });
});

describe('a book started before each book had its own act count', () => {
    it('takes the count from the preview read again when notes were still being written', async () => {
        const w = world();
        await appClosesBeforeFolderIsMade(w);
        expect(w.records.get(TRANSFER_ID)?.actCount).toBeUndefined();
        expect(await runBookTransfer(w.deps, start({ actCount: 5 }))).toMatchObject({ kind: 'done' });
        expect(w.registered[0].actCount).toBe(5);
    });

    it('in Obsidian: reads the acts from the notes when they were all written', async () => {
        const book = { id: 'open', title: 'Emma', sourceFolder: 'Emma' };
        const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS, books: [book], activeBookId: 'open' };
        const notes: Record<string, string> = {
            [`${FOLDER}/01 The Docks.md`]: note('scn_0a1b2c3d', '').content,
            [`${FOLDER}/02 Night Watch.md`]: note('scn_0a1b2c3e', '').content.replace('Act: 1', 'Act: 5'),
        };
        const plugin = {
            app: { vault: { getFileByPath: (path: string) => (path in notes ? { path } : null), read: async (file: { path: string }) => notes[file.path] } },
            settings, persistBookSettings: async () => undefined, saveSettings: async () => undefined,
            setActiveBookId: async (id: string) => { settings.activeBookId = id; },
        };
        const record = { bookId: 'new', title: 'The Lighthouse', folder: FOLDER, notes: { scn_0a1b2c3d: `${FOLDER}/01 The Docks.md`, scn_0a1b2c3e: `${FOLDER}/02 Night Watch.md` } } as unknown as CommunityBookTransferRecord;
        // Turning on Keep timeline updated needs a Community connection; the book is added before it.
        await obsidianBookTransferDeps(plugin as never).register(record).catch(() => undefined);
        expect(getConfiguredActCount(settings, 'new')).toBe(5);
        expect(getConfiguredActCount(settings, 'open')).toBe(3);
    });
});
