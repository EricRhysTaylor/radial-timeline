import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../tests/mocks/fakeDom');
    const patchEl = (el: InstanceType<typeof dom.FakeElement>): InstanceType<typeof dom.FakeElement> => {
        el.querySelector = ((selector: string) => {
            if (selector.startsWith('.')) {
                const cls = selector.slice(1);
                return el.find(cls)[0] ?? null;
            }
            return null;
        }) as typeof el.querySelector;
        const origDiv = el.createDiv.bind(el);
        el.createDiv = ((opts?: unknown) => patchEl(origDiv(opts as never))) as typeof el.createDiv;
        const origSpan = el.createSpan.bind(el);
        el.createSpan = ((opts?: unknown) => patchEl(origSpan(opts as never))) as typeof el.createSpan;
        const origEl = el.createEl.bind(el);
        el.createEl = ((tag: string, opts?: unknown) => patchEl(origEl(tag, opts as never))) as typeof el.createEl;
        return el;
    };
    class PatchedModal extends dom.FakeModal {
        constructor(app: unknown) {
            super(app);
            patchEl(this.contentEl);
            patchEl(this.modalEl);
        }
    }
    class PatchedButton extends dom.FakeButton {
        setIcon(): this { return this; }
    }
    return {
        ...await original<typeof import('../../tests/mocks/obsidian')>(),
        Modal: PatchedModal,
        ButtonComponent: PatchedButton,
        Setting: dom.FakeSetting,
        Notice: dom.FakeNotice,
    };
});

vi.mock('../utils/domTooltip', () => ({
    setAccessibleLabel: (el: { setAttribute?: (k: string, v: string) => void }, label: string) => {
        el.setAttribute?.('aria-label', label);
    },
    setTooltip: () => {},
    withAccessibleLabel: <T>(target: T): T => target,
}));

vi.mock('../utils/obsidianInternals', () => ({
    openSettingsTab: vi.fn(() => true),
}));

vi.mock('../ui/aprShareFile', () => ({
    renderAprShareFile: (el: { createDiv: (opts: { cls: string; text: string }) => void }, opts: { vaultPath: string | null }) => {
        el.createDiv({ cls: 'ert-apr-share-stub', text: opts.vaultPath ?? 'none' });
    }
}));

vi.mock('../utils/svgDom', () => ({
    mountSvgPreview: (el: { createDiv: (opts: { cls: string }) => void }) => {
        el.createDiv({ cls: 'ert-mounted-live-svg' });
        return true;
    }
}));

vi.mock('../communityShare/communityShareClient', () => ({
    uploadAprToCommunity: vi.fn(),
}));

import { uploadAprToCommunity } from '../communityShare/communityShareClient';
import { AuthorProgressCampaignService } from '../services/authorProgress/AuthorProgressCampaignService';
import { AuthorProgressRenderService, aprOutputFingerprint } from '../services/authorProgress/AuthorProgressRenderService';
import { migrateAuthorProgressSettings } from '../authorProgress/authorProgressConfig';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { FakeElement, notices, resetFakeDom } from '../../tests/mocks/fakeDom';
import { buildDefaultAuthorProgressSettings, buildNewCampaign } from '../authorProgress/authorProgressConfig';
import { DEFAULT_REPORT_ID } from '../utils/aprPaths';
import {
    AuthorProgressModal,
    orderReportsForPublisher,
    resolveInitialPublisherReportId,
} from './AuthorProgressModal';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeFixture(options?: {
    withCampaigns?: boolean;
    communityOnKickstarter?: boolean;
    sceneMtimeMs?: number;
    outputMtimeMs?: number;
}) {
    const now = Date.now();
    const authorProgress = buildDefaultAuthorProgressSettings();
    // Default: published today, not overdue
    authorProgress.campaigns[0].lastPublishedDate = new Date(now - 1 * DAY_MS).toISOString();
    authorProgress.campaigns[0].refreshThresholdDays = 14;

    const kickstarter = buildNewCampaign('Kickstarter', 7);
    kickstarter.id = 'camp-ks';
    // 10 days since publish on a 7-day threshold -> 3 days overdue
    kickstarter.lastPublishedDate = new Date(now - 10 * DAY_MS).toISOString();
    kickstarter.sendToCommunity = Boolean(options?.communityOnKickstarter);
    kickstarter.targetBookId = 'book-1';

    const patreon = buildNewCampaign('Patreon', 14);
    patreon.id = 'camp-pat';
    // 25 days since publish on a 14-day threshold -> 11 days overdue (MOST overdue)
    patreon.lastPublishedDate = new Date(now - 25 * DAY_MS).toISOString();

    if (options?.withCampaigns) {
        authorProgress.campaigns.push(kickstarter, patreon);
    }

    const openSocialReport = vi.fn();
    const refreshTimelineIfNeeded = vi.fn();
    const adapterExists = vi.fn<(p: string) => Promise<boolean>>(async () => true);

    const app = {
        vault: {
            getAbstractFileByPath: () => ({
                stat: { mtime: options?.sceneMtimeMs ?? (now - 5 * DAY_MS) }
            }),
            adapter: {
                exists: adapterExists,
                stat: options?.outputMtimeMs ? async () => ({ mtime: options.outputMtimeMs }) : undefined,
                writeBinary: vi.fn(async () => {}),
            }
        }
    } as unknown as App;

    const plugin = {
        app,
        settings: {
            sourcePath: 'Books/Odyssey',
            activeBookId: 'book-1',
            books: [{ id: 'book-1', title: 'The Odyssey', sourceFolder: 'Books/Odyssey' }],
            publishStageColors: {
                Zero: '#ec4899',
                Author: '#60a5fa',
                House: '#f97316',
                Press: '#4ade80',
            },
            workingPatternId: 'default',
            customWorkingPatterns: [],
            actCount: 3,
            communityShare: {
                enabled: true, audience: 'public', tier: 4, sharingPaused: false, connection: { status: 'connected', connectionId: 'id', secretId: 'secret-ref', projectId: 'project' }
            },
            authorProgress,
        },
        settingsTab: { openSocialReport },
        getActiveBookTitle: () => 'The Odyssey',
        getSceneData: vi.fn(async (_options?: { sourcePath?: string }) => [
            { itemType: 'Scene', path: 'Books/Odyssey/01.md', title: '01', status: 'Complete', 'Publish Stage': 'Press' },
        ]),
        saveSettings: vi.fn(async () => {}),
        refreshTimelineIfNeeded,
    };

    return { app, plugin, kickstarter, patreon, openSocialReport, refreshTimelineIfNeeded, adapterExists, now };
}

beforeEach(() => {
    resetFakeDom();
    vi.mocked(uploadAprToCommunity).mockReset();
    vi.spyOn(AuthorProgressRenderService.prototype, 'saveAprOutput').mockResolvedValue();
});
afterEach(() => { vi.restoreAllMocks(); });

function publisher(fixture: ReturnType<typeof makeFixture>, id = DEFAULT_REPORT_ID) {
    const modal = new AuthorProgressModal(fixture.app, fixture.plugin as unknown as RadialTimelinePlugin, { initialReportId: id });
    return { modal, content: modal.contentEl as unknown as FakeElement };
}

describe('AuthorProgressModal publisher workflow', () => {
    it('orders multiple overdue reports first (most overdue first) and selects the most overdue by default', () => {
        const { plugin, kickstarter, patreon, now } = makeFixture({ withCampaigns: true });
        const reports = plugin.settings.authorProgress.campaigns;

        const ordered = orderReportsForPublisher(reports, now);
        expect(ordered.map(r => r.id)).toEqual([patreon.id, kickstarter.id, DEFAULT_REPORT_ID]);
        expect(resolveInitialPublisherReportId(reports, { nowMs: now })).toBe(patreon.id);
        expect(resolveInitialPublisherReportId(reports, { initialReportId: kickstarter.id, nowMs: now })).toBe(kickstarter.id);
    });

    it('hides the report picker when only Default exists, and clearly distinguishes Live preview from Last published file', async () => {
        const { app, plugin } = makeFixture({
            withCampaigns: false,
            sceneMtimeMs: Date.now() + 10_000, // scene edited after last publish -> outdated
        });
        const modal = new AuthorProgressModal(app, plugin as unknown as RadialTimelinePlugin);
        await modal.onOpen();

        const content = modal.contentEl as unknown as FakeElement;
        expect(content.find('ert-apr-modalReports')).toHaveLength(0);
        expect(content.content).toContain('Live preview');
        expect(content.content).toContain('Last published file');
        expect(content.content).toContain('Outdated · Manuscript updated');

        const previewEl = content.find('ert-apr-publisherPreview')[0];
        expect(previewEl.getAttribute('draggable')).toBe('false');
    });

    it('communicates Community consequences before and after Publish, refreshes the timeline immediately, and returns to the exact report in Social settings', async () => {
        const { app, plugin, kickstarter, openSocialReport, refreshTimelineIfNeeded } = makeFixture({
            withCampaigns: true,
            communityOnKickstarter: true,
        });
        const onPublished = vi.fn();
        const modal = new AuthorProgressModal(app, plugin as unknown as RadialTimelinePlugin, {
            initialReportId: kickstarter.id,
            onPublished,
        });
        await modal.onOpen();

        const content = modal.contentEl as unknown as FakeElement;
        expect(content.find('ert-apr-modalReports')).toHaveLength(1);
        expect(content.buttonNamed('Publish & send to Community')).toBeDefined();
        expect(content.content).toContain('Publishes local PNG file and sends to Radial Timeline Community (My Books).');

        vi.mocked(uploadAprToCommunity).mockRejectedValueOnce(new Error('Network offline'));

        await content.buttonNamed('Publish & send to Community').click();

        expect(refreshTimelineIfNeeded).toHaveBeenCalledWith(null);
        expect(onPublished).toHaveBeenCalledOnce();
        expect(content.content).toContain('Local PNG saved, but Radial Timeline Community upload failed: Network offline');
        expect(content.buttonNamed('Retry send')).toBeDefined();

        // Clicking Social settings… returns to the exact selected report.
        await content.buttonNamed('Social settings…').click();
        expect(openSocialReport).toHaveBeenCalledWith(kickstarter.id);
    });

    it('never claims Published when the target file for current settings does not exist on disk, and labels first-day (<24h) overdue reports accurately', async () => {
        const { app, plugin, kickstarter, adapterExists, now } = makeFixture({ withCampaigns: true });
        // Default has lastPublishedDate set, but its target file on disk is missing (e.g. switched format to SVG)
        adapterExists.mockImplementation(async (p: string) => !p.includes('apr-default'));
        // Kickstarter is overdue by only 6 hours (7.25 days > 7-day threshold)
        kickstarter.lastPublishedDate = new Date(now - (7.25 * DAY_MS)).toISOString();

        const modal = new AuthorProgressModal(app, plugin as unknown as RadialTimelinePlugin, {
            initialReportId: DEFAULT_REPORT_ID,
        });
        await modal.onOpen();

        const content = modal.contentEl as unknown as FakeElement;
        expect(content.content).toContain('Not published yet');
        expect(content.content).toContain('Overdue by 1 day');
        expect(content.content).not.toContain('Manual · 0 days');
    });

    it.each(['deleted', 'no source'])('prevents publishing the active book instead when the target is %s', async state => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        if (state === 'no source') fixture.plugin.settings.books[0].sourceFolder = '';
        else fixture.kickstarter.targetBookId = 'missing';
        const paths = vi.spyOn(AuthorProgressRenderService.prototype, 'getReportPath');
        const { modal, content } = publisher(fixture, fixture.kickstarter.id);
        await modal.onOpen();
        expect(paths).not.toHaveBeenCalledWith(fixture.kickstarter);
        paths.mockRestore();
        expect(content.buttonNamed('Publish').disabled).toBe(true);
        expect(content.content).toContain('Choose a book');
        expect(AuthorProgressRenderService.prototype.saveAprOutput).not.toHaveBeenCalled();
        expect(uploadAprToCommunity).not.toHaveBeenCalled();
    });

    it.each(['paused', 'private', 'disconnected', 'conflict', 'unbound', 'no secret'])('saves locally without sending or advertising success when %s', async state => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        const { plugin, kickstarter, patreon } = fixture;
        const share = plugin.settings.communityShare;
        if (state === 'paused') share.sharingPaused = true;
        if (state === 'private') share.tier = 1;
        if (state === 'disconnected') share.connection.status = 'disconnected';
        if (state === 'unbound') share.connection.projectId = '';
        if (state === 'no secret') share.connection.secretId = '';
        if (state === 'conflict') patreon.sendToCommunity = true;
        const { modal, content } = publisher(fixture, kickstarter.id);
        await modal.onOpen();
        expect(content.content).not.toContain('Publish & send to Community');
        await content.buttonNamed('Publish').click();
        expect(AuthorProgressRenderService.prototype.saveAprOutput).toHaveBeenCalledOnce();
        expect(uploadAprToCommunity).not.toHaveBeenCalled();
        expect(content.content).toContain('Local PNG saved.');
        expect(content.content).not.toContain('saved and sent');
        expect(content.content).not.toContain('Retry send');
        expect(kickstarter.sendToCommunity).toBe(true);
    });

    it('checks the binding again if the book changes while the file is being saved', async () => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        const { modal, content } = publisher(fixture, fixture.kickstarter.id);
        await modal.onOpen();
        vi.mocked(AuthorProgressRenderService.prototype.saveAprOutput).mockImplementationOnce(async () => {
            fixture.patreon.sendToCommunity = true;
        });
        await content.buttonNamed('Publish & send to Community').click();
        expect(content.content).toContain('Local PNG saved.');
        expect(content.content).toContain('Patreon');
        expect(content.content).not.toContain('saved and sent');
        expect(uploadAprToCommunity).not.toHaveBeenCalled();
    });

    it('requires the current upload receipt and retries without rewriting the image', async () => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        const { modal, content } = publisher(fixture, fixture.kickstarter.id);
        await modal.onOpen();
        vi.mocked(uploadAprToCommunity).mockRejectedValueOnce(new Error('Offline'))
            .mockResolvedValueOnce({ status: 'private', updated_at: new Date().toISOString() } as Awaited<ReturnType<typeof uploadAprToCommunity>>);
        await content.buttonNamed('Publish & send to Community').click();
        expect(content.content).not.toContain('saved and sent');
        await content.buttonNamed('Retry send').click();
        expect(uploadAprToCommunity).toHaveBeenCalledTimes(2);
        expect(content.content).toContain('Local PNG saved and sent to Radial Timeline Community');
        expect(AuthorProgressRenderService.prototype.saveAprOutput).toHaveBeenCalledOnce();
    });

    it('keeps Publish disabled while loading, on an empty book, and on a failed preview', async () => {
        const fixture = makeFixture();
        const { modal, content } = publisher(fixture);
        fixture.plugin.getSceneData.mockResolvedValueOnce([]);
        const opening = modal.onOpen();
        expect(content.buttonNamed('Publish').disabled).toBe(true);
        await opening;
        expect(content.buttonNamed('Publish').disabled).toBe(true);
        vi.spyOn(AuthorProgressRenderService.prototype, 'drawReport').mockImplementationOnce(() => { throw new Error('Bad style'); });
        await modal.onOpen();
        expect(content.buttonNamed('Publish').disabled).toBe(true);
        await content.buttonNamed('Reload preview').click();
        expect(content.buttonNamed('Publish').disabled).toBe(false);
    });

    it('isolates another book read failure and keeps the successful save if the selected book refresh fails', async () => {
        const fixture = makeFixture({ withCampaigns: true });
        const { plugin, kickstarter, refreshTimelineIfNeeded } = fixture;
        plugin.settings.books.push({ id: 'book-2', title: 'Other', sourceFolder: 'Other' });
        kickstarter.targetBookId = 'book-2';
        const getScenes = plugin.getSceneData.getMockImplementation()!;
        let reads = 0;
        plugin.getSceneData.mockImplementation(async opts => {
            if (opts?.sourcePath === 'Other' || ++reads > 2) throw new Error('Unavailable');
            return getScenes(opts);
        });
        const { modal, content } = publisher(fixture);
        await modal.onOpen();
        await content.buttonNamed('Publish').click();
        expect(refreshTimelineIfNeeded).toHaveBeenCalledOnce();
        expect(content.content).toContain('Local PNG saved.');
        expect(content.buttonNamed('Publish').disabled).toBe(true);
        expect(notices.join(' ')).not.toContain('Unavailable');
    });

    it('compares the saved rendering across reloads and flags style-only edits at the same path', async () => {
        const fixture = makeFixture();
        const { modal, content } = publisher(fixture);
        await modal.onOpen();
        expect(content.content).toContain('Check against preview');
        await content.buttonNamed('Publish').click();
        const settings = fixture.plugin.settings;
        const fingerprint = settings.authorProgress.campaigns[0].lastPublishedFingerprint;
        expect(fingerprint).toBeTruthy();
        settings.authorProgress = migrateAuthorProgressSettings(settings.authorProgress);
        expect(settings.authorProgress.campaigns[0].lastPublishedFingerprint).toBe(fingerprint);
        const again = publisher(fixture);
        await again.modal.onOpen();
        expect(again.content.content).toContain('Published ');
        const style = settings.authorProgress.styleProfiles[0].style;
        style.aprCenterTransparent = false;
        style.aprBackgroundColor = '#ffeedd';
        await again.modal.onOpen();
        expect(again.content.content).toContain('Outdated · Report changed');
    });

    it.each(['empty', 'changed'])('requires a new preview before writing a report that is %s', async state => {
        const fixture = makeFixture();
        const { modal, content } = publisher(fixture);
        await modal.onOpen();
        if (state === 'empty') fixture.plugin.getSceneData.mockResolvedValueOnce([]);
        else fixture.plugin.settings.authorProgress.campaigns[0].exportFormat = 'svg';
        await content.buttonNamed('Publish').click();
        expect(AuthorProgressRenderService.prototype.saveAprOutput).not.toHaveBeenCalled();
        expect(notices.join(' ')).toContain('report changed');
    });

    it('skips a scheduled report whose book is absent after restoring settings', async () => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        const { plugin, kickstarter } = fixture;
        plugin.settings.authorProgress!.campaigns = [kickstarter];
        Object.assign(kickstarter, { isActive: true, updateFrequency: 'weekly', targetBookId: 'missing', lastPublishedDate: '2020-01-01' });
        const host = plugin as unknown as RadialTimelinePlugin;
        const render = new AuthorProgressRenderService(host, fixture.app);
        await new AuthorProgressCampaignService(host, render).checkAutoUpdate();
        expect(render.saveAprOutput).not.toHaveBeenCalled();
        expect(uploadAprToCommunity).not.toHaveBeenCalled();
        expect(kickstarter.lastPublishedDate).toBe('2020-01-01');
        await expect(render.buildReport(kickstarter.id)).rejects.toThrow('Choose a book');
    });

    it('never sends the picture of one book after the author opens another', async () => {
        for (const moment of ['while the scenes are read', 'while the file is saved']) {
            const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
            const { plugin, kickstarter } = fixture;
            plugin.settings.authorProgress!.campaigns = [kickstarter];
            plugin.settings.books.push({ ...plugin.settings.books[0], id: 'book-2', title: 'Persuasion' });
            Object.assign(kickstarter, { isActive: true, updateFrequency: 'weekly', targetBookId: undefined, lastPublishedDate: '2020-01-01' });
            const openAnother = () => { plugin.settings.activeBookId = 'book-2'; };
            const host = plugin as unknown as RadialTimelinePlugin;
            if (moment === 'while the scenes are read') {
                const read = plugin.getSceneData.getMockImplementation()!;
                plugin.getSceneData.mockImplementationOnce(async options => { const scenes = await read(options); openAnother(); return scenes; });
            } else {
                plugin.saveSettings.mockImplementationOnce(async () => { openAnother(); });
            }
            await new AuthorProgressCampaignService(host, new AuthorProgressRenderService(host, fixture.app)).checkAutoUpdate();
            expect(plugin.settings.activeBookId, moment).toBe('book-2');
            expect(uploadAprToCommunity, moment).not.toHaveBeenCalled();
        }
    });

    it('refuses a retry to a different book even when its title and artwork match', async () => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        fixture.kickstarter.lastCommunityUploadError = 'Offline';
        const { modal, content } = publisher(fixture, fixture.kickstarter.id);
        await modal.onOpen();
        const { books } = fixture.plugin.settings;
        books.push({ ...books[0], id: 'book-2' });
        fixture.kickstarter.targetBookId = 'book-2';
        await content.buttonNamed('Retry send').click();
        expect(uploadAprToCommunity).not.toHaveBeenCalled();
        expect(notices.join(' ')).toContain('destination changed');
    });

    it('keeps the last send failure on record when the destination changes just before the send', async () => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        const { plugin, kickstarter } = fixture;
        kickstarter.lastCommunityUploadError = 'Offline';
        const service = new AuthorProgressCampaignService(plugin as unknown as RadialTimelinePlugin, new AuthorProgressRenderService(plugin as unknown as RadialTimelinePlugin, fixture.app));
        plugin.saveSettings.mockImplementationOnce(async () => { plugin.settings.communityShare.sharingPaused = true; });
        await expect(service.sendCampaignToCommunity(kickstarter.id, { silent: true })).rejects.toThrow('destination changed');
        expect(uploadAprToCommunity).not.toHaveBeenCalled();
        expect(kickstarter.lastCommunityUploadError).toBe('Offline');
    });

    it('keeps a confirmed receipt when persisting it and refreshing the UI both fail', async () => {
        const fixture = makeFixture({ withCampaigns: true, communityOnKickstarter: true });
        const { plugin, kickstarter } = fixture;
        const modal = new AuthorProgressModal(fixture.app, plugin as unknown as RadialTimelinePlugin, {
            initialReportId: kickstarter.id,
            onPublished: () => { throw new Error('Render failed'); },
        });
        kickstarter.lastCommunityUploadError = 'Offline';
        await modal.onOpen();
        const content = modal.contentEl as unknown as FakeElement;
        plugin.saveSettings.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Disk full'));
        vi.mocked(uploadAprToCommunity).mockResolvedValueOnce({
            status: 'active', updated_at: new Date().toISOString()
        } as Awaited<ReturnType<typeof uploadAprToCommunity>>);
        await content.buttonNamed('Retry send').click();
        expect(kickstarter.lastCommunityUploadError).toBeUndefined();
        expect(kickstarter.lastCommunityUploadStatus).toBe('active');
        expect(content.content).not.toContain('Retry send');
    });

    it('marks a newer, externally replaced file as unverified', async () => {
        const fixture = makeFixture({ outputMtimeMs: Date.now() + 60_000 });
        const { modal, content } = publisher(fixture);
        await modal.onOpen();
        await content.buttonNamed('Publish').click();
        await modal.onOpen();
        expect(content.content).toContain('Check against preview');
    });

    it('ignores random pattern namespaces but detects changed progress and output paths', () => {
        const svg = '<pattern id="apr-abcdefg-plaidWorkingPress"/><path fill="url(#apr-abcdefg-plaidWorkingPress)"/>74%';
        const base = aprOutputFingerprint('book.png', svg);
        expect(aprOutputFingerprint('book.png', svg.replaceAll('abcdefg', 'xyz1234'))).toBe(base);
        expect(aprOutputFingerprint('book.png', svg.replace('74%', '75%'))).not.toBe(base);
        expect(aprOutputFingerprint('book.svg', svg)).not.toBe(base);
    });
});
