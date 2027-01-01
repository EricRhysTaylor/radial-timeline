import { beforeEach, describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import { FakeElement, resetFakeDom } from '../../tests/mocks/fakeDom';
import { AiActivity } from '../ai/activity/aiActivity';
import { requestProvider } from '../api/providerTransport';
import { buildDefaultAiSettings } from '../ai/settings/aiSettings';
import { getCredential } from '../ai/credentials/credentials';
import { validateProviderKeyQuick } from '../ai/credentials/keyValidation';
import { locatePassages } from './locatePassages';
import { reservePulseRun, revokePulsePermission } from './pulseRunGuard';
import { checkPassageKeys, passagePicker, suggestedLinker } from './passagePicker';
import { linkingScope, PassageLinkModal } from './PassageLinkModal';
import { passageFindings, passageInput, pulseLinesFrom } from './passageLookup';
import type { SavedPassages } from './PulsePassageStore';

const dom = vi.hoisted(() => ({
    selects: [] as Array<{ el: FakeElement; options: () => Array<{ value: string; text: string }>; change: (value: string) => void }>
}));

vi.mock('../../tests/mocks/obsidian', async importOriginal => {
    const actual = await importOriginal<typeof import('obsidian')>();
    const fake = await import('../../tests/mocks/fakeDom');
    class FakeSelect extends fake.FakeElement {
        isConnected = true;
        private onChangeCb?: (value: string) => void;
        constructor() { super('select'); }
        override createEl(tag: string, options?: { value?: string; text?: string } | string) {
            const child = super.createEl(tag, typeof options === 'string' ? options : { text: options?.text });
            if (options && typeof options !== 'string' && options.value !== undefined) child.value = options.value;
            if (tag === 'option' && !this.value) this.value = child.value;
            return child;
        }
        override empty() {
            super.empty();
            this.value = '';
        }
        get options() { return this.children; }
        get selectedOptions() { return this.children.filter(c => c.value === this.value); }
        setChange(cb: (value: string) => void) { this.onChangeCb = cb; }
        pick(value: string) {
            this.value = value;
            this.onChangeCb?.(value);
        }
    }
    class FakeSelectDropdown {
        selectEl: FakeSelect;
        private cb?: (value: string) => void;
        constructor(parent: FakeElement) {
            this.selectEl = new FakeSelect();
            this.selectEl.parent = parent;
            parent.children.push(this.selectEl);
            dom.selects.push({
                el: this.selectEl,
                options: () => this.selectEl.options.map(o => ({ value: o.value, text: o.text })),
                change: (value: string) => { this.selectEl.pick(value); }
            });
        }
        addOption(value: string, label: string) {
            this.selectEl.createEl('option', { value, text: label });
            return this;
        }
        setValue(value: string) { this.selectEl.value = value; return this; }
        getValue() { return this.selectEl.value; }
        setDisabled(disabled: boolean) { this.selectEl.disabled = disabled; return this; }
        onChange(cb: (value: string) => void) {
            this.cb = cb;
            this.selectEl.setChange(value => this.cb?.(value));
            return this;
        }
    }
    return {
        ...actual,
        Modal: fake.FakeModal,
        ButtonComponent: fake.FakeButton,
        DropdownComponent: FakeSelectDropdown,
        setIcon: vi.fn()
    };
});
vi.mock('../utils/domTooltip', () => ({ setTooltip: vi.fn(), setAccessibleLabel: vi.fn() }));
vi.mock('../ai/credentials/credentials', async original => ({
    ...await original<typeof import('../ai/credentials/credentials')>(), getCredential: vi.fn()
}));
vi.mock('../api/providerTransport', async original => ({
    ...await original<typeof import('../api/providerTransport')>(), requestProvider: vi.fn()
}));
vi.mock('../ai/log', async original => ({
    ...await original<typeof import('../ai/log')>(), ensurePulseLogsRoot: async () => null
}));
vi.mock('../ai/credentials/keyValidation', () => ({ validateProviderKeyQuick: vi.fn() }));
vi.mock('./locatePassages', () => ({ locatePassages: vi.fn(), locatingPassages: vi.fn(() => false) }));

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom();
    dom.selects = [];
    vi.mocked(getCredential).mockResolvedValue('');
});

describe('saved Pulse linking', () => {
    it('counts selected findings, omits completed scenes and preserves the original finding IDs', () => {
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.', 'Voice + / Sharp.'] }));
        const saved = { findings, record: { links: { [findings[0].key]: [{ quote: 'Test' }] } } } as SavedPassages;
        const complete = { ...saved, findings: [findings[0]] };
        const missing = linkingScope([saved, complete], false);
        expect(missing.count).toBe(1);
        expect(missing.jobs).toHaveLength(1);
        expect(missing.jobs[0].findings.map(f => f.id)).toEqual(['F2']);
        expect(linkingScope([saved, complete], true)).toEqual({ count: 3, jobs: [saved, complete] });
        expect(saved.findings).toHaveLength(2);
    });

    it('counts dead links as missing when liveLinks is empty while keeping a finding with one surviving target complete', () => {
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.', 'Compare - / Both.'] }));
        const saved = {
            findings,
            record: {
                links: {
                    [findings[0].key]: [{ scene: 'current', quote: 'Removed quote', context: 'dead' }],
                    [findings[1].key]: [
                        { scene: 'current', quote: 'Still here', context: 'live' },
                        { scene: 'next', quote: 'Deleted neighbor', context: 'dead' }
                    ]
                }
            },
            liveLinks: {
                [findings[1].key]: [{ scene: 'current', quote: 'Still here', context: 'live' }]
            }
        } as unknown as SavedPassages;
        const missing = linkingScope([saved], false);
        expect(missing.count).toBe(1);
        expect(missing.jobs[0].findings.map(f => f.id)).toEqual(['F1']);
    });

    it('distinguishes stored and accepted keys without testing providers until requested', async () => {
        const plugin = {} as RadialTimelinePlugin;
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'google' ? '' : 'credential');
        const stored = await checkPassageKeys(plugin, false);
        expect(validateProviderKeyQuick).not.toHaveBeenCalled();
        expect(suggestedLinker(stored)).toBe('luna');
        vi.mocked(validateProviderKeyQuick).mockImplementation(async provider =>
            ({ state: provider === 'openai' ? 'rejected' : 'ready', detail: '' }));
        const checked = await checkPassageKeys(plugin, true);
        expect(validateProviderKeyQuick).toHaveBeenCalledTimes(2);
        expect(suggestedLinker(checked)).toBe('haiku');
        expect(JSON.stringify(checked)).not.toContain('credential');
        vi.mocked(getCredential).mockResolvedValue('');
        expect(suggestedLinker(await checkPassageKeys(plugin, true))).toBeUndefined();
    });

    it('does not offer Local AI when unconfigured or disabled and never mutates aiSettings on open', () => {
        const cases = [
            undefined,
            { version: 1, provider: 'ollama', modelPolicy: { type: 'latestStable' }, localLlm: { enabled: false, backend: 'ollama', baseUrl: 'http://localhost:11434/v1', defaultModelId: 'qwen3' } },
            { version: 1, provider: 'ollama', modelPolicy: { type: 'latestStable' }, localLlm: { enabled: true, backend: 'ollama', baseUrl: '   ', defaultModelId: 'qwen3' } },
            { version: 1, provider: 'ollama', modelPolicy: { type: 'latestStable' }, localLlm: { enabled: true, backend: 'ollama', baseUrl: 'http://localhost:11434/v1', defaultModelId: '' } }
        ];
        for (const aiSettings of cases) {
            const host = new FakeElement();
            const plugin = {
                settings: { enableAiSceneAnalysis: true, pulsePassageDefault: 'pulse', aiSettings }
            } as unknown as RadialTimelinePlugin;
            const picked: string[] = [];
            const picker = passagePicker(host as unknown as HTMLElement, plugin, () => true, choice => picked.push(choice));
            picker.apply();
            expect(Array.from(picker.select.options).map(o => o.value)).toEqual(['script']);
            expect(picked).toEqual(['script']);
            expect(plugin.settings.aiSettings).toBe(aiSettings);
        }
    });

    it('does not report false success when every scene in a run is skipped or fails', async () => {
        const file = makeFile('Book/1.md');
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] }));
        const entry = { files: { current: file }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        const plugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [entry], skipped: 0 })) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        vi.mocked(locatePassages).mockResolvedValueOnce(undefined);
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
        await modal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Close')).toBe(true));
        expect(modal.contentEl.content).not.toContain('Saved 0 passage links.');
        expect(modal.contentEl.content).toContain('Skipped scenes · 1');
    });

    it('finishes the run when a timeline refresh throws', async () => {
        const file = makeFile('Book/1.md');
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] }));
        const entry = { files: { current: file }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        const plugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [entry], skipped: 0 })) },
            getTimelineViews: () => [{ sceneDetails: { refresh: () => { throw new Error('view gone'); } } }]
        } as unknown as RadialTimelinePlugin;
        vi.mocked(locatePassages).mockResolvedValueOnce({ count: 2 });
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const modal = new PassageLinkModal(plugin);
            modal.open();
            await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
            await modal.contentEl.buttonNamed('Find passages').click();
            await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Close')).toBe(true));
            expect(modal.contentEl.content).toContain('Saved 2 passage links.');
            expect(log).toHaveBeenCalled();
        } finally {
            log.mockRestore();
        }
    });

    function aiLinkingFixture() {
        const file = makeFile('Book/1.md');
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] }));
        const entry = { files: { current: file }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'openai' ? 'sk-test' : '');
        const plugin = {
            app: {},
            aiActivity: new AiActivity(),
            showAiActivity: vi.fn(),
            settings: {
                activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true,
                enableAiSceneAnalysis: true, pulsePassageDefault: 'luna',
                aiSettings: { version: 1, provider: 'openai', modelPolicy: { type: 'latestStable' } }
            },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [entry], skipped: 0 })) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        return plugin;
    }

    it.each(['finished', 'stopped'])('counts a pinned Haiku reply once for Pulse links and Today when %s', async outcome => {
        const plugin = aiLinkingFixture();
        const activity = plugin.aiActivity;
        const saved = (await plugin.pulsePassages.scanBook(() => true)).saved[0];
        plugin.settings.aiSettings = buildDefaultAiSettings();
        plugin.settings.pulsePassageDefault = 'haiku';
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'anthropic' ? 'fixture' : '');
        const commit = vi.fn(async () => true);
        Object.assign(plugin.pulsePassages, { prepare: async () => ({
            input: passageInput(saved.findings, { current: 'The pin caught the light.' }), guard: async () => true, commit
        }) });
        const real = await vi.importActual<typeof import('./locatePassages')>('./locatePassages');
        vi.mocked(locatePassages).mockImplementationOnce(real.locatePassages);
        vi.mocked(requestProvider).mockImplementationOnce(async () => {
            if (outcome === 'stopped') activity.requestStop(activity.running()[0].id);
            return {
                status: 200, headers: {}, text: '', retryCount: 0,
                json: { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"F1":"C1"}' }],
                    usage: { input_tokens: 1200, output_tokens: 20 } }
            };
        });
        const modal = new PassageLinkModal(plugin, { saved, pinned: () => true });
        modal.open();
        await vi.waitFor(() => expect(dom.selects.some(s => s.el.value === 'haiku')).toBe(true));
        await modal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(modal.contentEl.buttonNamed('Close')).toBeDefined());
        expect(requestProvider).toHaveBeenCalledOnce();
        if (outcome === 'stopped') expect(commit).not.toHaveBeenCalled();
        else expect(commit).toHaveBeenCalledWith(expect.any(Object), expect.any(Function), 'claude-haiku-5-5');
        expect(activity.today().pricedCalls).toBe(1);
        expect(activity.today().costUSD).toBeGreaterThan(0);
        expect(activity.last()).toMatchObject({ name: 'Pulse links', outcome, spend: activity.today() });
        expect(activity.running()).toEqual([]);
        await modal.contentEl.buttonNamed('AI activity').click();
        expect(plugin.showAiActivity).toHaveBeenCalledOnce();
    });

    it.each(['panel', 'lookup', 'close'])('stops the whole batch from %s while a reply is pending', async source => {
        const plugin = aiLinkingFixture();
        const activity = plugin.aiActivity;
        const saved = (await plugin.pulsePassages.scanBook(() => true)).saved[0];
        vi.mocked(plugin.pulsePassages.scanBook).mockResolvedValueOnce({ saved: [saved, saved, saved], skipped: 0 });
        let finish!: () => void;
        let allowed!: () => boolean;
        vi.mocked(locatePassages).mockResolvedValueOnce(undefined).mockImplementationOnce((_, _entry, _mode, valid) =>
            new Promise(resolve => {
                allowed = valid;
                finish = () => resolve(undefined);
            }));
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(dom.selects.some(s => s.el.value === 'luna')).toBe(true));
        expect(activity.running()).toEqual([]);
        await modal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(locatePassages).toHaveBeenCalledTimes(2));
        const [job] = activity.running();
        expect(job).toMatchObject({ name: 'Pulse links', current: 2, total: 3, canStop: true });
        if (source === 'panel') activity.requestStop(job.id);
        else if (source === 'lookup') await modal.contentEl.buttonNamed('Stop lookup').click();
        else modal.close();
        expect(allowed()).toBe(false);
        expect(activity.running()[0].stopping).toBe(true);
        if (source !== 'close') expect(modal.contentEl.buttonNamed('Stopping…').disabled).toBe(true);
        finish();
        await vi.waitFor(() => expect(activity.running()).toEqual([]));
        expect(activity.last()?.outcome).toBe('stopped');
        expect(locatePassages).toHaveBeenCalledTimes(2);
    });

    it('keeps the reason when a spending cap switches linking to text search', async () => {
        const plugin = aiLinkingFixture();
        vi.mocked(locatePassages).mockImplementationOnce(async (_, _entry, _mode, _valid, batch) => {
            batch?.recordFailure({ aiReason: 'spend_cap' });
            return { count: 1, fallback: true };
        });
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(dom.selects.some(s => s.el.value === 'luna')).toBe(true));
        await modal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(modal.contentEl.buttonNamed('Close')).toBeDefined());
        expect(modal.contentEl.content).toContain('Used text search');
        expect(plugin.aiActivity.unseen()).toMatchObject({ outcome: 'stoppedItself', reason: 'spend_cap' });
    });

    it('blocks Start with locateChanged if AI is disabled after the modal opened while an AI model is selected', async () => {
        const plugin = aiLinkingFixture();
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(dom.selects.some(s => s.options().some(o => o.value === 'luna'))).toBe(true));
        plugin.settings.enableAiSceneAnalysis = false;
        await modal.contentEl.buttonNamed('Find passages').click();
        expect(locatePassages).not.toHaveBeenCalled();
        expect(modal.contentEl.content).toContain('The scenes, Pulse or AI settings changed. Try again.');
    });

    it('blocks overlapping AI batches and stops permanently on an off/on cycle', async () => {
        const plugin = aiLinkingFixture();
        let finish!: () => void;
        let allowed!: () => boolean;
        vi.mocked(locatePassages).mockImplementationOnce((_plugin, _entry, _mode, valid) => new Promise(resolve => {
            allowed = valid;
            finish = () => resolve(undefined);
        }));
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(dom.selects.some(s => s.el.value === 'luna')).toBe(true));
        await modal.contentEl.buttonNamed('Find passages').click();
        expect(allowed()).toBe(true);
        expect(reservePulseRun(plugin)).toBeUndefined();
        plugin.settings.enableAiSceneAnalysis = false;
        revokePulsePermission(plugin);
        plugin.settings.enableAiSceneAnalysis = true;
        expect(allowed()).toBe(false);
        finish();
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Close')).toBe(true));
        expect(plugin.aiActivity.last()?.outcome).toBe('stopped');
        const release = reservePulseRun(plugin);
        expect(release).toBeDefined();
        release?.();
    });

    it('clears Checking connections if the active book changes while key validation is in flight', async () => {
        const file = makeFile('Book/1.md');
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] }));
        const entry = { files: { current: file }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'openai' ? 'sk-test' : '');
        let releaseCheck!: () => void;
        vi.mocked(validateProviderKeyQuick).mockImplementationOnce(() => new Promise(resolve => {
            releaseCheck = () => resolve({ state: 'ready', detail: '' });
        }));
        const plugin = {
            app: {},
            settings: {
                activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true,
                enableAiSceneAnalysis: true, pulsePassageDefault: 'script',
                aiSettings: { version: 1, provider: 'openai', modelPolicy: { type: 'latestStable' } }
            },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [entry], skipped: 0 })) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(dom.selects.some(s => s.options().some(o => o.value === 'luna'))).toBe(true));
        const checkBtn = modal.contentEl.find('ert-passage-check')[0];
        (checkBtn as unknown as { onclick: () => void }).onclick();
        expect(modal.contentEl.content).toContain('Checking connections');
        await vi.waitFor(() => expect(validateProviderKeyQuick).toHaveBeenCalledOnce());
        plugin.settings.activeBookId = 'b2';
        releaseCheck();
        await vi.waitFor(() => expect(modal.contentEl.content).not.toContain('Checking connections'));
        expect(modal.contentEl.content).toContain('The scenes, Pulse or AI settings changed. Try again.');
    });

    it('reloads a pinned scene fresh when opening from the pin so edits since pinning are reflected', async () => {
        const file = makeFile('Book/1.md');
        const lines = pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] });
        const findings = passageFindings(lines);
        const staleEntry = {
            files: { current: file }, findings,
            record: { links: { [findings[0].key]: [{ scene: 'current', quote: 'Old quote', context: 'c' }] } },
            liveLinks: { [findings[0].key]: [{ scene: 'current', quote: 'Old quote', context: 'c' }] },
            version: 'v1'
        } as unknown as SavedPassages;
        const freshEntry = {
            files: { current: file }, findings,
            record: { links: { [findings[0].key]: [{ scene: 'current', quote: 'Old quote', context: 'c' }] } },
            liveLinks: {},
            version: 'v1'
        } as unknown as SavedPassages;
        const load = vi.fn(async () => freshEntry);
        const plugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { load },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        const modal = new PassageLinkModal(plugin, { saved: staleEntry, lines, pinned: () => true });
        modal.open();
        await vi.waitFor(() => expect(load).toHaveBeenCalledWith(file, lines, true));
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
        // Because freshEntry has 0 liveLinks, scope should default to missing (1 finding) rather than all.
        const scopeSelect = dom.selects[0];
        expect(scopeSelect.el.value).toBe('missing');
        expect(modal.contentEl.content).toContain('1 finding');
    });

    it('preserves completed scenes on Stop during a book run and does not dispatch subsequent scenes', async () => {
        const f1 = makeFile('Book/1.md');
        const f2 = makeFile('Book/2.md');
        const f3 = makeFile('Book/3.md');
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] }));
        const e1 = { files: { current: f1 }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        const e2 = { files: { current: f2 }, findings, record: { links: {} }, liveLinks: {}, version: 'v2' } as unknown as SavedPassages;
        const e3 = { files: { current: f3 }, findings, record: { links: {} }, liveLinks: {}, version: 'v3' } as unknown as SavedPassages;
        let releaseSecond!: () => void;
        vi.mocked(locatePassages)
            .mockResolvedValueOnce({ count: 2 })
            .mockImplementationOnce((_plugin, _saved, _choice, valid) => new Promise(resolve => {
                releaseSecond = () => resolve(valid() ? { count: 1 } : undefined);
            }));
        const refresh = vi.fn();
        const plugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [e1, e2, e3], skipped: 0 })) },
            getTimelineViews: () => [{ sceneDetails: { refresh } }]
        } as unknown as RadialTimelinePlugin;
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
        await modal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(locatePassages).toHaveBeenCalledTimes(2));
        await modal.contentEl.buttonNamed('Stop lookup').click();
        releaseSecond();
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Close')).toBe(true));
        expect(locatePassages).toHaveBeenCalledTimes(2);
        expect(modal.contentEl.content).toContain('Stopped at 1 of 3. Saved 2 passage links.');
        expect(refresh).toHaveBeenCalledOnce();
    });

    it('keeps a manual dropdown choice made while credentials load and falls back cleanly on rejected keys', async () => {
        const file = makeFile('Book/1.md');
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] }));
        const entry = { files: { current: file }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        let releaseKeys!: () => void;
        let held = true;
        vi.mocked(getCredential).mockImplementation((_plugin, provider) => new Promise(resolve => {
            if (provider === 'openai' && held) {
                held = false;
                releaseKeys = () => resolve('sk-openai');
            } else {
                resolve(provider === 'openai' ? 'sk-openai' : provider === 'anthropic' ? 'sk-anthropic' : '');
            }
        }));
        const plugin = {
            app: {},
            settings: {
                activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true,
                enableAiSceneAnalysis: true, pulsePassageDefault: 'luna',
                aiSettings: {
                    version: 1, provider: 'ollama', modelPolicy: { type: 'latestStable' },
                    localLlm: { enabled: true, backend: 'ollama', baseUrl: 'http://localhost:11434/v1', defaultModelId: 'qwen3' }
                }
            },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [entry], skipped: 0 })) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(dom.selects).toHaveLength(2));
        // While credentials are still loading, choose Local AI explicitly.
        dom.selects[1].change('pulse');
        expect(dom.selects[1].el.value).toBe('pulse');
        releaseKeys();
        await new Promise(resolve => setTimeout(resolve, 0));
        // Delayed credential load must preserve the user's explicit Local AI choice.
        expect(dom.selects[1].el.value).toBe('pulse');

        // Now pick Luna, then run key check with OpenAI rejected and Anthropic ready: must fall back to script and warn.
        dom.selects[1].change('luna');
        vi.mocked(validateProviderKeyQuick).mockImplementation(async provider =>
            ({ state: provider === 'openai' ? 'rejected' : 'ready', detail: '' }));
        const checkBtn = modal.contentEl.find('ert-passage-check')[0];
        (checkBtn as unknown as { onclick: () => void }).onclick();
        await vi.waitFor(() => expect(dom.selects[1].el.value).toBe('script'));
        expect(modal.contentEl.content).toContain('OpenAI · Rejected');
        expect(modal.contentEl.content).toContain('Anthropic · Ready');
        expect(modal.contentEl.content).toContain('Your preferred linking model is unavailable.');
        expect(modal.contentEl.content).not.toContain('sk-openai');
        expect(modal.contentEl.content).not.toContain('sk-anthropic');
    });

    it('handles zero eligible findings with skipped notes, groups 3+ models, and distinguishes findings from individual links', async () => {
        const emptyPlugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [], skipped: 2 })) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        const emptyModal = new PassageLinkModal(emptyPlugin);
        emptyModal.open();
        await vi.waitFor(() => expect(emptyModal.contentEl.content).toContain('No saved Pulse findings to link.'));
        expect(emptyModal.contentEl.content).toContain('Skipped scenes · 2');
        expect(emptyModal.contentEl.buttons.map(b => b.text)).toEqual(['Close']);

        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Continuity - / Compare both.'] }));
        const makeEntry = (name: string, analysisModel: string) => ({
            files: { current: makeFile(`Book/${name}.md`) },
            findings,
            analysisModel,
            record: { links: {} },
            liveLinks: {},
            version: name
        }) as unknown as SavedPassages;
        const entries = [
            makeEntry('1', 'Claude Opus 5.5'),
            makeEntry('2', 'GPT-6.2 Sol'),
            makeEntry('3', 'Gemini 4 Carbon')
        ];
        vi.mocked(locatePassages)
            .mockResolvedValueOnce({ count: 2 })
            .mockResolvedValueOnce({ count: 2 })
            .mockResolvedValueOnce({ count: 1 });
        const bookPlugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: entries, skipped: 1 })) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        const bookModal = new PassageLinkModal(bookPlugin);
        bookModal.open();
        await vi.waitFor(() => expect(bookModal.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
        expect(bookModal.contentEl.content).toContain('3 scenes · 3 findings');
        expect(bookModal.contentEl.content).toContain('Multiple models');
        expect(bookModal.contentEl.content).toContain('Skipped scenes · 1');
        await bookModal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(bookModal.contentEl.buttons.some(b => b.text === 'Close')).toBe(true));
        expect(bookModal.contentEl.content).toContain('Saved 5 passage links.');
    });

    it('cancels an in-flight batch on dismiss or unpin without dispatching subsequent scenes', async () => {
        const f1 = makeFile('Book/1.md');
        const f2 = makeFile('Book/2.md');
        const lines = pulseLinesFrom({ currentSceneAnalysis: ['1 B / Keep.', 'Pin + / Bright.'] });
        const findings = passageFindings(lines);
        const e1 = { files: { current: f1 }, findings, record: { links: {} }, liveLinks: {}, version: 'v1' } as unknown as SavedPassages;
        const e2 = { files: { current: f2 }, findings, record: { links: {} }, liveLinks: {}, version: 'v2' } as unknown as SavedPassages;
        let releaseFirst!: () => void;
        vi.mocked(locatePassages).mockImplementationOnce((_plugin, _saved, _choice, valid) => new Promise(resolve => {
            releaseFirst = () => resolve(valid() ? { count: 1 } : undefined);
        }));
        const plugin = {
            app: {},
            settings: { activeBookId: 'b1', sourcePath: 'Book', showFullTripletAnalysis: true, enableAiSceneAnalysis: false },
            pulsePassages: { scanBook: vi.fn(async () => ({ saved: [e1, e2], skipped: 0 })), load: vi.fn(async () => e1) },
            getTimelineViews: () => []
        } as unknown as RadialTimelinePlugin;
        const modal = new PassageLinkModal(plugin);
        modal.open();
        await vi.waitFor(() => expect(modal.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
        await modal.contentEl.buttonNamed('Find passages').click();
        await vi.waitFor(() => expect(locatePassages).toHaveBeenCalledOnce());
        modal.close();
        releaseFirst();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(locatePassages).toHaveBeenCalledOnce();

        // Also verify unpinning cancels a single-scene modal before Start.
        let isPinned = true;
        const single = new PassageLinkModal(plugin, { saved: e1, lines, pinned: () => isPinned });
        single.open();
        await vi.waitFor(() => expect(single.contentEl.buttons.some(b => b.text === 'Find passages')).toBe(true));
        isPinned = false;
        await single.contentEl.buttonNamed('Find passages').click();
        expect(locatePassages).toHaveBeenCalledOnce();
        expect(single.contentEl.content).toContain('The scenes, Pulse or AI settings changed. Try again.');
    });
});
