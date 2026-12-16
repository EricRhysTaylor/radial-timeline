/**
 * Settings → Community → Vault → Community, the active book at Level 4: the
 * scenes asked for on Community and the scenes released. The block runs
 * against the real client and settings; only Obsidian's widgets and the
 * network are faked.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    return {
        ...await original<typeof import('../../../tests/mocks/obsidian')>(),
        Modal: dom.FakeModal,
        ButtonComponent: dom.FakeButton,
        Setting: dom.FakeSetting,
        Notice: dom.FakeNotice,
        requestUrl: vi.fn()
    };
});

import * as obsidian from 'obsidian';
import { TFile } from 'obsidian';
import { FakeElement, FakeModal, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { buildDefaultCommunityShareSettings } from '../../communityShare/communityShareSettings';
import { parsePastedScene, sceneTextHash } from '../../communityShare/sceneReleaseText';
import { SceneTextSendModal } from '../../modals/SceneTextSendModal';
import { t, tCount } from '../../i18n';
import { forgetSceneTextState, knownSceneTextCounts, renderCommunitySceneTextBlock } from './CommunitySceneTextBlock';
import { bookDetailsVault } from '../../../tests/helpers/bookDetailsVault';

const PROJECT_ID = '33333333-3333-4333-8333-333333333333';
const REQUEST_ID = '55555555-5555-4555-8555-555555555555';
const ASKED = t('ui.communityShareSection.requestsName');
const RELEASED = t('ui.communityShareSection.releasedName');

const NOTES: Record<string, string> = {
    'Book/1 Opening.md': '---\nClass: Scene\n---\nThe door opened.',
    'Book/2 Storm.md': '---\nClass: Scene\n---\nThe storm came. Then it left.',
};

function harness() {
    const settings = buildDefaultCommunityShareSettings();
    settings.enabled = true;
    settings.tier = 4;
    settings.audience = 'public';
    settings.sceneTextLevel = true;
    settings.connection = {
        status: 'connected', connectionId: 'conn-1', profileId: 'profile-1', projectId: PROJECT_ID,
        secretId: 'rt.community-share.connection-secret'
    };
    settings.timelineShares = { 'book-1': { profileId: 'profile-1', enabled: true } };
    const book = { id: 'book-1', title: 'Private Title', sourceFolder: 'Book' };
    const items = Object.keys(NOTES).map((path, index) => ({
        itemType: 'Scene', title: path.split('/').pop()!.replace(/\.md$/, ''), date: '', path, subplot: 'Main Plot', sceneId: `scn_0000000${index + 1}`,
    }));
    const plugin = {
        manifest: { version: '8.1.0' },
        app: {
            loadLocalStorage: () => null, saveLocalStorage: () => {}, secretStorage: { getSecret: () => 'rtcs_current-secret' },
            // The book's Title in Settings → Publish is its public name.
            metadataCache: bookDetailsVault({ Book: 'The Long Night' }).metadataCache,
            vault: {
                ...bookDetailsVault({ Book: 'The Long Night' }).vault,
                getAbstractFileByPath: (path: string) => (path in NOTES ? new TFile(path) : null),
                read: vi.fn(async (file: TFile) => NOTES[file.path]),
            },
        },
        settings: { communityShare: settings, books: [book], activeBookId: 'book-1' },
        getSceneDataService: () => ({ getSceneDataWithBookMeta: async () => ({ items, bookMeta: null }) }),
        saveSettings: vi.fn(async () => undefined),
    };
    const screen = new FakeElement();
    const render = (): void => {
        screen.empty();
        renderCommunitySceneTextBlock({ plugin: plugin as never, containerEl: screen as never, book: book as never, rerender: render });
    };
    const row = (name: string) => screen.settings.find(setting => setting.name === name);
    /** The Released scenes fold: its one heading, and the row under it with the note and readers link. */
    const released = () => {
        const fold = screen.all().find(el => el.hasClass('ert-community-released'));
        if (!fold) return undefined;
        return {
            headings: fold.all().filter(el => el.text === RELEASED).length,
            summary: fold.all().find(el => el.tag === 'summary')!.content,
            header: fold.settings.find(setting => setting.settingEl.hasClass('ert-community-released__header'))!,
        };
    };
    return { plugin, settings, book, screen, render, row, released };
}

/** The website: a status with one released scene (released as "The storm came."), and one request. */
async function website(visibility: { hidden: boolean; hold: null | 'privacy' | 'copyright' } = { hidden: false, hold: null }) {
    const released = await sceneTextHash(parsePastedScene('The storm came.'));
    const request = vi.spyOn(obsidian, 'requestUrl');
    request.mockReset();
    request.mockImplementation((async (options: { body: string }) => {
        const action = (JSON.parse(options.body) as { action?: string }).action;
        if (action === 'requests') {
            return { status: 200, text: JSON.stringify({ ok: true, requests: [{
                id: REQUEST_ID, scene_id: 'scn_00000001', scene_title: '1 Opening', kind: 'release', rating: 'general', audience: 'public',
                asked_at: '2026-11-22T10:00:00Z', expires_at: '2026-12-06T10:00:00Z', release_id: null, release_version: null,
            }] }) };
        }
        return { status: 200, text: JSON.stringify({
            project_id: PROJECT_ID, consent: true, standing: null, has_timeline: true, limit: 3,
            releases: [{
                id: 'release-2', scene_id: 'scn_00000002', scene_title: '2 Storm', version: 1, rating: 'general', words: 3,
                text_hash: released, ...visibility, released_at: '2026-11-15T10:00:00Z', updated_at: '2026-11-15T10:00:00Z', readers: 2,
            }],
        }) };
    }) as never);
    return request;
}

const actions = (request: ReturnType<typeof vi.spyOn>) =>
    request.mock.calls.map(([options]) => (JSON.parse((options as unknown as { body: string }).body) as { action: string }).action);

describe('scenes asked for, and released, at Level 4', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetFakeDom();
        forgetSceneTextState();
    });

    it.each([
        ['Level 3', (s: ReturnType<typeof harness>['settings']) => { s.sceneTextLevel = false; }],
        ['paused', (s: ReturnType<typeof harness>['settings']) => { s.sharingPaused = true; }],
    ])('below Level 4, or %s, shows nothing and reads nothing', async (_label, edit) => {
        const h = harness();
        const request = await website();
        edit(h.settings);
        h.render();
        expect(h.screen.settings).toEqual([]);
        expect(request).not.toHaveBeenCalled();
    });

    it('after reconnect reads existing releases without enabling updates or reading vault text', async () => {
        const h = harness();
        const request = await website();
        h.settings.timelineShares = undefined;
        h.render();
        await vi.waitFor(() => expect(h.released()).toBeDefined());
        expect(h.row(ASKED)!.desc).toBe(t('ui.communityShareSection.sceneTextTimelineFirst'));
        expect(actions(request)).toEqual(['status']);
        expect(h.plugin.app.vault.read).not.toHaveBeenCalled();
        expect(knownSceneTextCounts(h.settings, h.book as never)).toEqual({ released: 1 });
        expect(h.row('2 Storm')!.desc).toContain(tCount('privateReader', 2));
        // Nothing in the vault was read, so the list says it wasn't compared (review 2026-12-15).
        expect(h.released()!.header.desc).toBe(t('ui.communityShareSection.releasedNotCompared'));
        expect(h.row('2 Storm')!.desc).not.toContain(t('ui.communityShareSection.releasedChanged'));
    });

    it('with updates off, a failed read keeps the advice to turn them on and shows the error under it', async () => {
        const h = harness();
        const request = await website();
        request.mockImplementation((async () => ({ status: 500, text: JSON.stringify({ error: { code: 'server_error', message: 'Community is down.' } }) })) as never);
        h.settings.timelineShares = undefined;
        h.render();
        await vi.waitFor(() => expect(h.row(ASKED)!.desc).toContain('Community is down.'));
        expect(h.row(ASKED)!.desc.startsWith(t('ui.communityShareSection.sceneTextTimelineFirst'))).toBe(true);
    });

    it('with updates off, a book with no card on Community shows only the advice (review 2026-12-15)', async () => {
        const h = harness();
        const request = await website();
        request.mockImplementation((async () => ({ status: 409, text: JSON.stringify({ error: { code: 'project_mapping_required', message: 'Sync this book first.' } }) })) as never);
        h.settings.timelineShares = undefined;
        h.render();
        await vi.waitFor(() => expect(request).toHaveBeenCalled());
        await new Promise(resolve => setTimeout(resolve, 20));
        h.render();
        expect(h.row(ASKED)!.desc).toBe(t('ui.communityShareSection.sceneTextTimelineFirst'));
        expect(actions(request)).toEqual(['status']);
    });

    it('lists each request with Review, and each released scene with its readers and a changed note', async () => {
        const h = harness();
        const request = await website();
        h.render();
        await vi.waitFor(() => expect(h.released()).toBeDefined());
        expect(actions(request)).toEqual(['status', 'requests']);
        expect(h.row(ASKED)!.desc).toBe(tCount('sceneAsked', 1));
        const asked = h.row('1 Opening')!;
        expect(asked.desc).toContain(t('ui.communityShareSection.requestKindRelease'));
        expect(asked.buttons.map(button => button.text)).toEqual([t('ui.communityShareSection.requestReview')]);
        // One "Released scenes" heading: the fold's summary, with the count beside it (review 2026-12-15).
        const fold = h.released()!;
        expect(fold.headings).toBe(1);
        expect(fold.summary).toContain(t('ui.communityShareSection.releasedCountShort', { count: 1, limit: 3 }));
        expect(fold.header.name).toBe('');
        expect(fold.header.desc).toBe('');
        const storm = h.row('2 Storm')!;
        expect(storm.desc).toContain(tCount('privateReader', 2));
        expect(storm.desc).toContain(t('ui.communityShareSection.releasedChanged'));
        const link = h.screen.all().find(el => el.tag === 'a')!;
        expect(link.href).toBe(`https://community.radialtimeline.com/me/scenes/${PROJECT_ID}`);
        expect(knownSceneTextCounts(h.settings, h.book as never)).toEqual({ asked: 1, released: 1 });
        // Reading sent no text.
        for (const [options] of request.mock.calls) expect((options as unknown as { body: string }).body).not.toContain('blocks');
    });

    it.each([
        ['held after review', { hidden: true, hold: 'privacy' as const }, () => t('ui.sceneReleaseModal.stateHeld', { reason: t('ui.sceneReleaseModal.holdPrivacy') })],
        ['waiting for review', { hidden: true, hold: null }, () => t('ui.sceneReleaseModal.stateWaiting')],
    ])('a hidden scene says it is %s, and never blames a report', async (_label, visibility, note) => {
        const h = harness();
        await website(visibility);
        h.render();
        await vi.waitFor(() => expect(h.row('2 Storm')).toBeDefined());
        const storm = h.row('2 Storm')!;
        expect(storm.desc).toContain(note());
        expect(storm.desc).not.toMatch(/report/i);
    });

    it('Review opens the Send dialog for that request', async () => {
        const h = harness();
        await website();
        h.render();
        await vi.waitFor(() => expect(h.row('1 Opening')).toBeDefined());
        await h.row('1 Opening')!.buttons[0].click();
        expect(FakeModal.opened[0]).toBeInstanceOf(SceneTextSendModal);
    });

    it('a read still out when a Send or Decline lands is dropped, and the state is read again', async () => {
        const h = harness();
        const request = await website();
        const answerBefore = request.getMockImplementation()!;
        // The first requests read is answered before the Send lands (the request
        // still open), and arrives after it.
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        let first = true;
        request.mockImplementation((async (options: { body: string }) => {
            const action = (JSON.parse(options.body) as { action?: string }).action;
            if (action === 'requests' && first) {
                first = false;
                const before = await answerBefore(options as never);
                await held;
                return before;
            }
            if (action === 'requests') return { status: 200, text: JSON.stringify({ ok: true, requests: [] }) };
            return answerBefore(options as never);
        }) as never);
        h.render();
        await vi.waitFor(() => expect(actions(request)).toContain('requests'));
        // The request was answered while the read was out.
        forgetSceneTextState();
        h.render();
        await vi.waitFor(() => expect(h.row(ASKED)!.desc).toBe(t('ui.communityShareSection.requestsNone')));
        release();
        await vi.waitFor(() => expect(actions(request).filter(action => action === 'requests')).toHaveLength(2));
        // The forgotten read's answer never replaces the newer one.
        expect(h.row(ASKED)!.desc).toBe(t('ui.communityShareSection.requestsNone'));
        expect(knownSceneTextCounts(h.settings, h.book as never).asked).toBe(0);
    });
});
