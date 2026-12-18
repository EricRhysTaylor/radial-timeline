import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { FakeElement, FakeModal, resetFakeDom } from '../../tests/mocks/fakeDom';
import { getCredential } from '../ai/credentials/credentials';
import { SceneAnalysisProcessingModal } from './SceneAnalysisProcessingModal';

const dom = vi.hoisted(() => ({
    selects: [] as FakeElement[]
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
            dom.selects.push(this.selectEl);
        }
        addOption(value: string, label: string) {
            this.selectEl.createEl('option', { value, text: label });
            return this;
        }
        setValue(value: string) { this.selectEl.value = value; return this; }
        getValue() { return this.selectEl.value; }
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
        Notice: fake.FakeNotice,
        setIcon: vi.fn()
    };
});
vi.mock('../utils/domTooltip', () => ({ setTooltip: vi.fn(), setAccessibleLabel: vi.fn() }));
vi.mock('../ai/credentials/credentials', () => ({ getCredential: vi.fn() }));

class ContentElement extends FakeElement {
    querySelectorAll(): FakeElement[] { return []; }
    override createDiv(options?: Parameters<FakeElement['createDiv']>[0]): FakeElement {
        const el = super.createDiv(options);
        Object.assign(el, { querySelectorAll: () => [] });
        return el;
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    resetFakeDom();
    dom.selects = [];
    vi.mocked(getCredential).mockResolvedValue('');
    vi.stubGlobal('window', { requestAnimationFrame: () => 1, cancelAnimationFrame: vi.fn() });
});

describe('SceneAnalysisProcessingModal passage routing', () => {
    it('snapshots normalized aiSettings so retired model migration does not silently cancel AI passage lookup', async () => {
        vi.mocked(getCredential).mockImplementation(async (_, provider) => provider === 'openai' ? 'sk-test' : '');
        const plugin = {
            settings: {
                enableAiSceneAnalysis: true,
                pulsePassageDefault: 'luna',
                logApiInteractions: false,
                aiSettings: {
                    version: 1,
                    provider: 'anthropic',
                    modelPolicy: { type: 'pinned', pinnedAlias: 'claude-haiku-4-5' }
                }
            }
        } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
        Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
        const container = new FakeElement();
        (modal as unknown as { addPassageChoice(parent: FakeElement, onChange: () => void): void })
            .addPassageChoice(container, vi.fn());
        await vi.waitFor(() => expect(modal.passageLookup?.model).toBe('luna'));
        expect(modal.passageLookup).toEqual({
            model: 'luna',
            config: JSON.stringify(plugin.settings.aiSettings)
        });
    });

    it('syncs passageLookup to visible Local AI immediately even while cloud credential loading is delayed', () => {
        vi.mocked(getCredential).mockImplementation(() => new Promise(() => undefined));
        const plugin = {
            settings: {
                enableAiSceneAnalysis: true,
                pulsePassageDefault: 'pulse',
                logApiInteractions: false,
                aiSettings: {
                    version: 1,
                    provider: 'ollama',
                    modelPolicy: { type: 'latestStable' },
                    localLlm: { enabled: true, backend: 'ollama', baseUrl: 'http://localhost:11434/v1', defaultModelId: 'qwen3' }
                }
            }
        } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 1, vi.fn());
        Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
        const container = new FakeElement();
        (modal as unknown as { addPassageChoice(parent: FakeElement, onChange: () => void): void })
            .addPassageChoice(container, vi.fn());
        expect(dom.selects[0].value).toBe('pulse');
        expect(modal.passageLookup?.model).toBe('pulse');
    });

    it('does not let delayed credential loading change passageLookup after Start opens large-batch confirmation', async () => {
        let release!: (value: string) => void;
        vi.mocked(getCredential).mockImplementation((_plugin, provider) =>
            provider === 'openai' ? new Promise(resolve => { release = resolve; }) : Promise.resolve(''));
        const plugin = {
            settings: {
                enableAiSceneAnalysis: true,
                pulsePassageDefault: 'luna',
                logApiInteractions: false,
                aiSettings: { version: 1, provider: 'anthropic', modelPolicy: { type: 'latestStable' } }
            },
            showBeatsStatusBar: vi.fn(),
            hideBeatsStatusBar: vi.fn()
        } as unknown as RadialTimelinePlugin;
        const modal = new SceneAnalysisProcessingModal({} as App, plugin, async () => 60, vi.fn());
        Object.assign(modal, { contentEl: new ContentElement(), titleEl: new FakeElement() });
        modal.open();
        expect(modal.passageLookup?.model).toBe('script');
        await modal.contentEl.buttonNamed('Start processing').click();
        expect(FakeModal.opened).toHaveLength(2);
        release('sk-test');
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(modal.passageLookup?.model).toBe('script');
    });
});
