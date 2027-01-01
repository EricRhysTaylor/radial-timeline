/**
 * A book without an old Public label is named, listed and renamed exactly as
 * before the rule for old labels (publicLabel.ts). The snapshot was written by
 * running this file on `main` at acf0276e3, the commit before that rule.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import { bookDetailsVault } from '../../tests/helpers/bookDetailsVault';
import { learnReportBook } from '../../tests/helpers/reportBookCard';
import { publicNameLine, publishTitleSaved } from '../settings/sections/publish/publicName';
import { hasTitleChange, pluginBookTitle, requestBooksRename, requestTitleChange } from './bookTitle';
import { sendPublicTitle } from './bookRecognition';
import { CommunityMailbox } from './communityMailbox';
import { communityBookFor, syncCommunityProjects } from './communityShareClient';
import { buildCommunitySharePreview } from './communitySharePreview';
import { buildDefaultCommunityShareSettings } from './communityShareSettings';
import { buildTimelineSharePayload } from './timelineSharePayload';

const stats = {
    startDate: '2026-06-21', endDate: '2026-06-27', days: 7, targetMode: 'words', minutesLogged: 0, sessionsCompleted: 0,
    wordsDrafted: 0, daysWithSessions: 0, daysGoalMet: 0,
    sessionCountByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 }, minutesByMode: { drafting: 0, revising: 0, editing: 0, planning: 0 },
    scenesCompletedByStage: { Zero: 0, Author: 0, House: 0, Press: 0 }, freshScenesCompleted: 0, revisionScenesCompleted: 0, sceneCompletionEvents: [],
};

const NAMES = ['Draft', 'Untitled Manuscript'];
const TITLES = [undefined, 'The Title', 'Untitled Manuscript', '[[Private/nb|The Night]]'];
type Vault = ReturnType<typeof bookDetailsVault>;
const VAULTS: Record<string, (app: Vault) => void> = {
    'notes read': () => undefined,
    'a note not read': app => {
        const files = app.vault.getMarkdownFiles();
        app.vault.getMarkdownFiles = () => [...files, { path: 'Book/2 Scene.md', basename: '2 Scene', folder: 'unread' }];
    },
    'no note read': app => { app.metadataCache.getFileCache = () => null; },
    'Obsidian still opening': app => { app.workspace.layoutReady = false; app.vault.getMarkdownFiles = () => []; },
    'folder missing': app => { app.vault.getFolderByPath = () => null; app.vault.getMarkdownFiles = () => []; },
    'folder empty': app => { app.vault.getMarkdownFiles = () => []; },
    'no Book Details note': app => {
        app.vault.getMarkdownFiles = () => [{ path: 'Book/1 Scene.md', basename: '1 Scene', folder: 'Book' }];
        app.metadataCache.getFileCache = () => ({ frontmatter: { Class: 'Scene' } }) as never;
    },
};

let connection = 0;
function setup(name: string, title: string | undefined, vault: string, card: string | undefined) {
    const app = bookDetailsVault({ Book: title });
    VAULTS[vault](app);
    const local = new Map<string, unknown>();
    const share = buildDefaultCommunityShareSettings();
    Object.assign(share, { enabled: true, tier: 3, audience: 'public' });
    share.fieldPolicy['project.title'] = true;
    // Its own connection: the client remembers the names Community showed for each.
    share.connection = { status: 'connected', connectionId: `main-${++connection}`, profileId: 'profile-1', projectId: 'p-1', secretId: 'rt.community-share.connection-secret' };
    const book = { id: 'book-1', title: name, sourceFolder: 'Book' };
    const plugin = {
        manifest: { version: '9.4.0' },
        app: {
            ...app,
            secretStorage: { getSecret: () => 'rtcs_current-secret' },
            loadLocalStorage: (key: string) => local.get(key) ?? null,
            saveLocalStorage: (key: string, value: unknown) => { if (value === null) local.delete(key); else local.set(key, value); },
        },
        settings: { activeBookId: 'book-1', books: [{ id: 'book-0', title: 'First', sourceFolder: '' }, book], communityShare: share },
        saveSettings: async () => undefined,
        persistBookSettings: async () => undefined,
        getWritingSessionService: () => ({ getRangeStats: async () => stats }),
        getSceneData: async () => [],
    };
    const state = { card };
    const sent: string[] = [];
    vi.spyOn(obsidian, 'requestUrl').mockImplementation((async ({ url, body }: { url: string; body: string }) => {
        const endpoint = url.split('/').pop()!;
        if (endpoint !== 'community-project-sync') { sent.push(endpoint); return { status: 500, text: '{}' }; }
        const rows = JSON.parse(body).projects as Array<{ book_key: string; title: string; rename_title: boolean; order_index: number }>;
        sent.push(rows.map(row => `${row.order_index} ${JSON.stringify(row.title)}${row.rename_title ? ' rename' : ''}`).join(', '));
        const projects = rows.map((row, index) => {
            if (row.book_key === 'book-1' && (row.rename_title || state.card === undefined)) state.card = row.title;
            return { id: `p-${index}`, book_key: row.book_key, title: row.book_key === 'book-1' ? state.card : row.title, visibility: 'private' };
        });
        return { status: 200, text: JSON.stringify({ ok: true, created: 0, updated: rows.length, projects }) };
    }) as never);
    return { plugin: plugin as never, book: book as never, local, sent, state };
}

const waiting = (local: Map<string, unknown>) => [...local].filter(([key]) => /title-edit|books-rename/.test(key)).map(([, value]) => value);

describe('a book without an old Public label is as it was before the rule for old labels', () => {
    beforeEach(() => { vi.restoreAllMocks(); });

    it.each(Object.keys(VAULTS))('with %s', async vault => {
        const lines: string[] = [];
        for (const name of NAMES) for (const title of TITLES) {
            const at = `${JSON.stringify(name)} / ${JSON.stringify(title)}`;
            // Listed twice, for a book Community has and one it doesn't.
            for (const card of ['On Community', undefined]) {
                const { plugin, book, sent } = setup(name, title, vault, card);
                await syncCommunityProjects(plugin);
                await syncCommunityProjects(plugin);
                const mailbox = new CommunityMailbox(plugin).view().sync;
                lines.push(`${at}, card ${card}: sends ${sent.join(' | ')}; shows ${JSON.stringify(pluginBookTitle(plugin, book))}; line ${JSON.stringify(publicNameLine(book, title, communityBookFor(plugin, 'book-1')))}; row ${mailbox?.status} ${Object.keys(mailbox!)}`);
            }
            // The report and the shared timeline.
            const { plugin, book, sent } = setup(name, title, vault, 'On Community');
            await learnReportBook(plugin);
            const report = (await buildCommunitySharePreview(plugin)).payload['project.title'];
            const timeline = buildTimelineSharePayload({ items: [], bookMeta: title === undefined ? null : { title } as never, book, actCount: 3, pluginVersion: '9.4.0', exportId: 'e', now: new Date(0) }).bookMeta.title;
            lines.push(`${at}: report ${JSON.stringify(report)}; timeline ${JSON.stringify(timeline)}; asked ${sent.length}`);
        }
        expect(lines.join('\n')).toMatchSnapshot();
    });

    it.each(Object.keys(VAULTS))('renamed with %s', async vault => {
        const lines: string[] = [];
        for (const name of NAMES) for (const title of TITLES) {
            const at = `${JSON.stringify(name)} / ${JSON.stringify(title)}`;
            // In Books.
            const books = setup(name, title, vault, 'On Community');
            const asked = requestBooksRename(books.plugin, books.book);
            const before = waiting(books.local);
            await syncCommunityProjects(books.plugin);
            lines.push(`${at}, in Books: ${asked} ${JSON.stringify(before)}; sends ${books.sent.join(' | ')}; left ${JSON.stringify(waiting(books.local))}`);
            // A request that is no longer the name.
            const stale = setup(name, title, vault, 'On Community');
            requestTitleChange(stale.plugin, stale.book, 'Something Else');
            lines.push(`${at}, stale: ${hasTitleChange(stale.plugin, stale.book)} ${JSON.stringify(waiting(stale.local))}`);
            // Send in Publish.
            const send = setup(name, title, vault, 'On Community');
            const shown = pluginBookTitle(send.plugin, send.book);
            const failed = await sendPublicTitle(send.plugin, 'book-1', shown).then(() => 'sent', (error: Error) => error.message);
            lines.push(`${at}, Send: ${failed}; sends ${send.sent.join(' | ')}; Community ${JSON.stringify(send.state.card)}`);
        }
        expect(lines.join('\n')).toMatchSnapshot();
    });

    it('a Title saved or cleared in Publish', async () => {
        const lines: string[] = [];
        for (const name of NAMES) for (const title of TITLES) {
            const { plugin, book, sent, local, state } = setup(name, title, 'notes read', 'On Community');
            await syncCommunityProjects(plugin);
            const cache = (plugin as { app: Vault }).app.metadataCache;
            cache.on = ((_event: string, run: (file: { path: string }) => void) => { queueMicrotask(() => run({ path: 'n.md' })); return {}; }) as never;
            await publishTitleSaved(plugin, book, { path: 'n.md' } as never, title ?? null);
            lines.push(`${JSON.stringify(name)} / ${JSON.stringify(title)}: sends ${sent.join(' | ')}; Community ${JSON.stringify(state.card)}; left ${JSON.stringify(waiting(local))}`);
        }
        expect(lines.join('\n')).toMatchSnapshot();
    });
});
