import { beforeEach, describe, expect, it, vi } from 'vitest';

const bookPickers = vi.hoisted(() => [] as import('../../../tests/mocks/fakeDom').FakeDropdown[]);

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    class FakeDropdownComponent extends dom.FakeDropdown {
        constructor(parent: InstanceType<typeof dom.FakeElement>) {
            super();
            parent.children.push(this.selectEl);
            bookPickers.push(this);
        }
    }
    class FakeTextComponent {
        inputEl: InstanceType<typeof dom.FakeElement>;
        private val = '';
        private changeHandler?: (v: string) => void;
        constructor(parent: InstanceType<typeof dom.FakeElement>) {
            this.inputEl = parent.createEl('input', { type: 'text' });
        }
        setValue(v: string): this { this.val = v; return this; }
        getValue(): string { return this.val; }
        setPlaceholder(p: string): this { this.inputEl.setAttribute('placeholder', p); return this; }
        setDisabled(d: boolean): this { this.inputEl.disabled = d; return this; }
        onChange(fn: (v: string) => void): this { this.changeHandler = fn; return this; }
        trigger(v: string): void { this.val = v; this.changeHandler?.(v); }
    }
    return {
        ...await original<typeof import('../../../tests/mocks/obsidian')>(),
        Setting: dom.FakeSetting,
        ButtonComponent: dom.FakeButton,
        DropdownComponent: FakeDropdownComponent,
        TextComponent: FakeTextComponent,
        Modal: dom.FakeModal,
        Notice: dom.FakeNotice,
    };
});

vi.mock('../../utils/domTooltip', () => ({
    setAccessibleLabel: (el: { setAttribute?: (k: string, v: string) => void }, label: string) => {
        el.setAttribute?.('aria-label', label);
    },
    setTooltip: () => {},
    withAccessibleLabel: <T>(target: T): T => target,
}));

vi.mock('../selectSizing', () => ({
    fitSelectToSelectedLabel: () => {},
}));

vi.mock('./authorProgress/AprStyleDesigner', () => ({
    renderAprStyleDesigner: (el: { createDiv: (opts: { cls: string; text: string }) => void }) => {
        el.createDiv({ cls: 'ert-apr-designer-stub', text: 'Style designer mounted' });
    }
}));

vi.mock('../../utils/svgDom', () => ({
    mountSvgPreview: (el: { createDiv: (opts: { cls: string }) => void }) => {
        el.createDiv({ cls: 'ert-mounted-apr-svg' });
        return true;
    }
}));

import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { FakeElement, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { buildDefaultAuthorProgressSettings, buildNewCampaign } from '../../authorProgress/authorProgressConfig';
import { DEFAULT_REPORT_ID } from '../../utils/aprPaths';
import { renderAuthorProgressSection } from './AuthorProgressSection';
import { setSelectedSocialReportId } from './CampaignManagerSection';

function makeFakeContainer(): FakeElement {
    const patchStyle = (el: FakeElement): FakeElement => {
        if (typeof (el.style as unknown as { setProperty?: unknown }).setProperty !== 'function') {
            (el.style as unknown as { setProperty: (k: string, v: string) => void }).setProperty = (k: string, v: string) => {
                el.style[k] = v;
            };
        }
        const origCreateEl = el.createEl.bind(el);
        el.createEl = ((tag: string, opts?: unknown) => patchStyle(origCreateEl(tag, opts as never))) as typeof el.createEl;
        const origCreateDiv = el.createDiv.bind(el);
        el.createDiv = ((opts?: unknown) => patchStyle(origCreateDiv(opts as never))) as typeof el.createDiv;
        const origCreateSpan = el.createSpan.bind(el);
        el.createSpan = ((opts?: unknown) => patchStyle(origCreateSpan(opts as never))) as typeof el.createSpan;
        return el;
    };
    return patchStyle(new FakeElement());
}

function makePlugin(overrides?: { mode?: 'stage' | 'full' | 'date'; multiBook?: boolean }) {
    const authorProgress = buildDefaultAuthorProgressSettings();
    authorProgress.defaults.aprProgressMode = overrides?.mode ?? 'stage';
    const campaign = buildNewCampaign('Kickstarter', 7);
    if (overrides?.multiBook) {
        campaign.targetBookId = 'book-2';
    }
    authorProgress.campaigns.push(campaign);

    const scenesBySource: Record<string, Array<Record<string, unknown>>> = {
        'Books/Odyssey': [
            { itemType: 'Scene', path: 'Books/Odyssey/01.md', title: '01', status: 'Complete', 'Publish Stage': 'Press' },
            { itemType: 'Scene', path: 'Books/Odyssey/02.md', title: '02', status: 'Complete', 'Publish Stage': 'Press' },
        ],
        'Books/Iliad': [
            { itemType: 'Scene', path: 'Books/Iliad/01.md', title: '01', status: 'In Progress', 'Publish Stage': 'Author' },
        ],
    };

    const plugin = {
        app: {} as App,
        settings: {
            sourcePath: 'Books/Odyssey',
            activeBookId: 'book-1',
            books: overrides?.multiBook
                ? [
                    { id: 'book-1', title: 'The Odyssey', sourceFolder: 'Books/Odyssey' },
                    { id: 'book-2', title: 'The Iliad', sourceFolder: 'Books/Iliad' },
                ]
                : [{ id: 'book-1', title: 'The Odyssey', sourceFolder: 'Books/Odyssey' }],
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
        getActiveBookTitle: () => 'The Odyssey',
        getSceneData: vi.fn(async (opts?: { sourcePath?: string }) => {
            const key = opts?.sourcePath ?? 'Books/Odyssey';
            return scenesBySource[key] ?? [];
        }),
        saveSettings: vi.fn(async () => {}),
        registerDomEvent: vi.fn(),
        refreshTimelineIfNeeded: vi.fn(),
    };

    return { plugin, campaign };
}

beforeEach(() => {
    bookPickers.length = 0;
    resetFakeDom();
    setSelectedSocialReportId(DEFAULT_REPORT_ID);
});

describe('Settings → Social Instrument Panel workbench', () => {
    it('places Progress tracking above Reports, retires ert-skin--social, and removes duplicate Share file box from Settings', async () => {
        const { plugin } = makePlugin();
        const containerEl = makeFakeContainer();

        renderAuthorProgressSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: containerEl as unknown as HTMLElement,
        });
        await new Promise(resolve => setTimeout(resolve, 0));

        const root = containerEl.find('ert-apr-section')[0];
        expect(root).toBeDefined();
        expect(root.classList.contains('ert-skin--social')).toBe(false);

        // Zone 1 is Progress tracking (with Manuscript Flow card); Zone 2 is Reports.
        const zones = containerEl.find('ert-apr-zone');
        expect(zones).toHaveLength(2);
        expect(zones[0].find('ert-apr-flowCard')).toHaveLength(1);
        expect(zones[1].classList.contains('ert-campaign-card')).toBe(true);

        // Reports uses horizontal .ert-mini-tabs and segmented .ert-stage-switcher,
        // without the duplicate Share file drag card inside Settings.
        expect(containerEl.find('ert-apr-reportTabs')).toHaveLength(1);
        expect(containerEl.find('ert-apr-reportHero')).toHaveLength(1);
        expect(containerEl.find('ert-stage-switcher')).toHaveLength(1);
        expect(containerEl.find('ert-apr-share')).toHaveLength(0);
        expect(containerEl.buttonNamed('Open publisher…')).toBeDefined();
    });

    it('keeps Scene goal visible in both Stage tracking and Full manuscript modes, and hides it in Date goal mode', async () => {
        for (const mode of ['stage', 'full', 'date'] as const) {
            const { plugin } = makePlugin({ mode });
            const containerEl = makeFakeContainer();
            renderAuthorProgressSection({
                app: {} as App,
                plugin: plugin as unknown as RadialTimelinePlugin,
                containerEl: containerEl as unknown as HTMLElement,
            });
            await new Promise(resolve => setTimeout(resolve, 0));

            const sceneGoal = containerEl.settings.find(s => s.name === 'Scene goal');
            expect(sceneGoal).toBeDefined();
            expect(sceneGoal!.settingEl.classList.contains('ert-settings-hidden')).toBe(mode === 'date');
        }
    });

    it('labels which book the Manuscript Flow meter represents when switching to a campaign targeting another book', async () => {
        const { plugin, campaign } = makePlugin({ multiBook: true });
        const containerEl = makeFakeContainer();

        const redraw = renderAuthorProgressSection({
            app: {} as App,
            plugin: plugin as unknown as RadialTimelinePlugin,
            containerEl: containerEl as unknown as HTMLElement,
        });
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(containerEl.find('ert-apr-flowCard__book')[0].text).toBe('Book: The Odyssey');

        setSelectedSocialReportId(campaign.id);
        redraw();
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(containerEl.find('ert-apr-flowCard__book')[0].text).toBe('Book: The Iliad');
    });

    it('lets the author reconnect a missing report book when only one book remains', async () => {
        const { plugin, campaign } = makePlugin();
        campaign.targetBookId = 'removed';
        campaign.sendToCommunity = true;
        setSelectedSocialReportId(campaign.id);
        const containerEl = makeFakeContainer();
        renderAuthorProgressSection({ app: {} as App, plugin: plugin as unknown as RadialTimelinePlugin, containerEl: containerEl as unknown as HTMLElement });
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(containerEl.find('ert-apr-flowCard__book')[0].text).toBe('Book: Book unavailable');
        expect(containerEl.find('ert-apr-reportHero__pill')[0].text).toBe('Book unavailable');
        expect(containerEl.find('ert-apr-preview-error')[0].text).toContain('Choose a book');
        const picker = bookPickers.find(drop => drop.value === 'removed');
        expect(picker?.options).toContainEqual({ value: 'removed', label: 'Book unavailable' });
        await picker!.choose('');
        expect(campaign.targetBookId).toBe('removed');
        await picker!.choose('book-1');
        expect(campaign.targetBookId).toBe('book-1');
        expect(containerEl.find('ert-apr-flowCard__book')[0].text).toBe('Book: The Odyssey');
    });

    it('hides zero-count meter segments and keeps the remaining stage proportional', async () => {
        const { plugin } = makePlugin();
        plugin.settings.authorProgress.defaults.aprTargetSceneCount = 5;
        const containerEl = makeFakeContainer();
        renderAuthorProgressSection({ app: {} as App, plugin: plugin as unknown as RadialTimelinePlugin, containerEl: containerEl as unknown as HTMLElement });
        await new Promise(resolve => setTimeout(resolve, 0));
        const visible = containerEl.find('ert-apr-flow__segment').filter(segment => !segment.hidden);
        expect(visible).toHaveLength(1);
        expect(visible[0].style['flex-grow']).toBe('2');
        expect(containerEl.find('ert-apr-flow__remaining')[0].style['flex-grow']).toBe('3');
        expect(containerEl.content).toContain('2 of 5 scenes');
    });

    it.each([true, false])('requires a rendered preview for Send now with scenes present = %s', async hasScenes => {
        const { plugin, campaign } = makePlugin();
        campaign.sendToCommunity = true;
        plugin.settings.communityShare = {
            enabled: true, tier: 4, audience: 'public', sharingPaused: false,
            connection: { status: 'connected', projectId: 'project', connectionId: 'id', secretId: 'ref' }
        };
        if (!hasScenes) plugin.getSceneData.mockResolvedValue([]);
        setSelectedSocialReportId(campaign.id);
        const containerEl = makeFakeContainer();
        renderAuthorProgressSection({ app: {} as App, plugin: plugin as unknown as RadialTimelinePlugin, containerEl: containerEl as unknown as HTMLElement });
        expect(containerEl.buttonNamed('Send now').disabled).toBe(true);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(containerEl.buttonNamed('Send now').disabled).toBe(!hasScenes);
    });

    it('keeps the saved opt-in but labels the campaign local only during a pause', async () => {
        const { plugin, campaign } = makePlugin();
        campaign.sendToCommunity = true;
        plugin.settings.communityShare = { enabled: true, tier: 3, audience: 'public', sharingPaused: true, connection: { status: 'connected' } };
        setSelectedSocialReportId(campaign.id);
        const containerEl = makeFakeContainer();
        renderAuthorProgressSection({ app: {} as App, plugin: plugin as unknown as RadialTimelinePlugin, containerEl: containerEl as unknown as HTMLElement });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(containerEl.content).toContain('Local only');
        expect(containerEl.content).not.toContain('Sends to My Books');
        expect(containerEl.buttonNamed('Send now').disabled).toBe(true);
        expect(campaign.sendToCommunity).toBe(true);
    });
});
