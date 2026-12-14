import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { FakeElement, resetFakeDom } from '../../tests/mocks/fakeDom';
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
            communityShare: {},
            authorProgress,
        },
        settingsTab: { openSocialReport },
        getActiveBookTitle: () => 'The Odyssey',
        getSceneData: vi.fn(async () => [
            { itemType: 'Scene', path: 'Books/Odyssey/01.md', title: '01', status: 'Complete', 'Publish Stage': 'Press' },
        ]),
        saveSettings: vi.fn(async () => {}),
        refreshTimelineIfNeeded,
    };

    return { app, plugin, kickstarter, patreon, openSocialReport, refreshTimelineIfNeeded, adapterExists, now };
}

beforeEach(() => resetFakeDom());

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
        expect(content.content).toContain('Publishes local PNG file and sends to Community (My Books).');

        // Simulate local publish succeeding while Community upload fails.
        vi.spyOn((modal as unknown as { service: { generateCampaignReport: (id: string) => Promise<string | null> } }).service, 'generateCampaignReport')
            .mockImplementation(async () => {
                kickstarter.lastPublishedDate = new Date().toISOString();
                kickstarter.lastCommunityUploadError = 'Network offline';
                return 'APR/kickstarter.png';
            });

        await content.buttonNamed('Publish & send to Community').click();

        expect(refreshTimelineIfNeeded).toHaveBeenCalledWith(null);
        expect(onPublished).toHaveBeenCalledOnce();
        expect(content.content).toContain('Local PNG saved, but Community upload failed: Network offline');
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
});
