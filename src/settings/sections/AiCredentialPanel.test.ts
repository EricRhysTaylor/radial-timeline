import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Component } from 'obsidian';
import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { buildDefaultAiSettings } from '../../ai/settings/aiSettings';
import { validateAiSettings } from '../../ai/settings/validateAiSettings';
import { setCredentialSecretId } from '../../ai/credentials/credentials';
import { validateProviderKeyQuick } from '../../ai/credentials/keyValidation';
import type { ProviderKeyValidationResult } from '../../ai/credentials/keyValidation';
import { renderAiCredentialPanel } from './AiCredentialPanel';

interface TextStub { inputEl: ElementStub; setValue(value: string): TextStub; getValue(): string; setPlaceholder(value: string): TextStub; }
interface RowStub { name: string; descEl: ElementStub; controlEl: ElementStub; settingEl: ElementStub; text?: TextStub; }
const ui = vi.hoisted(() => ({ rows: [] as RowStub[], notices: [] as string[] }));
class ElementStub extends EventTarget {
    children: ElementStub[] = [];
    attributes = new Map<string, string>();
    textContent = ''; className = ''; type = ''; autocomplete = ''; spellcheck = true; value = '';
    ownerDocument = { win: { createEl: () => new ElementStub() } };
    addClass() {} toggleClass() {} focus() {} scrollIntoView() {}
    setAttribute(key: string, value: string) { this.attributes.set(key, value); }
    removeAttribute(key: string) { this.attributes.delete(key); }
    createDiv(options?: { text?: string; cls?: string }) {
        const child = new ElementStub(); child.textContent = options?.text ?? ''; child.className = options?.cls ?? '';
        this.children.push(child); return child;
    }
    createSpan(options?: { text?: string; cls?: string }) { return this.createDiv(options); }
    createEl(_tag: string, options?: { text?: string; cls?: string }) { return this.createDiv(options); }
    appendText(text: string) { this.textContent += text; }
    appendChild(child: ElementStub) { this.children = this.children.filter(other => other !== child); this.children.push(child); }
    empty() { this.children = []; this.textContent = ''; }
    blur() { this.dispatchEvent(new Event('blur')); }
    allText(): string { return this.textContent + this.children.map(child => child.allText()).join(' '); }
    find(text: string): ElementStub | undefined { return this.textContent === text ? this : this.children.map(child => child.find(text)).find(Boolean); }
}
vi.mock('../../ai/credentials/keyValidation', () => ({ validateProviderKeyQuick: vi.fn() }));
// New ui.* keys resolve to their key (plus vars) so assertions can name them; existing keys keep their English.
vi.mock('../../i18n', async importOriginal => {
    const actual = await importOriginal<typeof import('../../i18n')>();
    return { ...actual, t: (key: string, vars?: Record<string, string | number>) => key.startsWith('ui.')
        ? (vars ? `${key} ${JSON.stringify(vars)}` : key) : actual.t(key, vars) };
});
vi.mock('../../../tests/mocks/obsidian.ts', async importOriginal => ({
    ...await importOriginal<typeof import('obsidian')>(), setIcon: vi.fn(),
    Notice: class { constructor(message: string) { ui.notices.push(message); } },
    Setting: class {
        name = ''; descEl = new ElementStub(); controlEl = new ElementStub(); settingEl = new ElementStub(); text?: TextStub;
        constructor(parent?: ElementStub) { parent?.appendChild(this.settingEl); ui.rows.push(this); }
        setName(name: string) { this.name = name; return this; }
        setDesc(text: string) { this.descEl.textContent = text; return this; }
        addText(build: (text: TextStub) => void) {
            this.text = { inputEl: new ElementStub(), setValue(value) { this.inputEl.value = value; return this; },
                getValue() { return this.inputEl.value; }, setPlaceholder() { return this; } };
            build(this.text); return this;
        }
    }
}));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function render(available = true, secretName = 'openai-main', aiEnabled = true) {
    const ai = buildDefaultAiSettings(); setCredentialSecretId(ai, 'openai', secretName);
    const secrets = new Map<string, string>([['openai-main', 'test-old-key'], ['other-key', 'test-other-key']]);
    const storage = { getSecret: vi.fn(async (id: string) => secrets.get(id)),
        setSecret: vi.fn(async (id: string, value: string) => { secrets.set(id, value); }) };
    const app = { secretStorage: storage } as unknown as App;
    const plugin = { settings: { enableAiSceneAnalysis: aiEnabled }, refreshCredentialPresence: vi.fn(async () => {}) };
    const scope = new Component(); scope.load();
    const changed = vi.fn(); const persist = vi.fn(async () => {});
    const panel = renderAiCredentialPanel({ section: new ElementStub() as unknown as HTMLElement,
        provider: 'openai', providerName: 'OpenAI', keyPlaceholder: 'key', docsUrl: 'https://platform.openai.com',
        app, plugin: plugin as unknown as RadialTimelinePlugin, parentScope: scope, secretStorageAvailable: available,
        ensureCanonicalAiSettings: () => ai, persistCanonical: persist, onStateChange: changed, onInput: vi.fn() });
    const rows = ui.rows.slice(- (available ? 3 : 2));
    return { panel, scope, changed, persist, storage, secrets, plugin, ai, name: rows[0], status: rows[1], key: rows[2] };
}
beforeEach(() => { ui.rows = []; ui.notices = []; vi.mocked(validateProviderKeyQuick).mockReset().mockResolvedValue({ state: 'ready', detail: '' }); });
describe('AI credential panel', () => {
    it('checks no key while AI is off, then checks once AI is on', async () => {
        const p = render(true, 'openai-main', false); await p.panel.refresh();
        expect(validateProviderKeyQuick).not.toHaveBeenCalled();
        expect(p.storage.getSecret).not.toHaveBeenCalled();
        p.plugin.settings.enableAiSceneAnalysis = true; await p.panel.refresh();
        expect(validateProviderKeyQuick).toHaveBeenCalledOnce();
        expect(p.changed).toHaveBeenLastCalledWith('ready'); p.scope.unload();
    });
    it.each(['ready', 'rejected', 'network_blocked'] as const)('renders %s with storage wording and resolved placeholders', async state => {
        vi.mocked(validateProviderKeyQuick).mockResolvedValue({ state, detail: '' });
        const p = render(); await p.panel.refresh();
        expect(p.changed).toHaveBeenLastCalledWith(state);
        expect(p.status.descEl.allText()).toContain('Obsidian secret storage');
        expect(p.status.descEl.allText()).not.toMatch(/\{secret\}|\{provider\}|DocumentFragment/);
        expect(p.key.descEl.allText()).toContain('ui.aiCredentialPanel.getKeyLink');
        expect(p.name.descEl.allText()).toContain('ui.aiCredentialPanel.secretSharedNote');
        expect(p.name.descEl.allText()).not.toContain('ui.aiCredentialPanel.getKeyLink');
        expect(p.key.text!.inputEl).toMatchObject({ type: 'password', autocomplete: 'new-password', spellcheck: false });
        expect(p.key.settingEl.attributes.has('hidden')).toBe(state !== 'rejected');
        p.scope.unload();
    });
    it.each([false, true])('explains missing storage or secret name (storage=%s)', async available => {
        const p = render(available, ''); await p.panel.refresh();
        expect(p.changed).toHaveBeenLastCalledWith('not_configured');
        expect(p.status.descEl.allText()).toContain('Obsidian secret storage');
        expect(validateProviderKeyQuick).not.toHaveBeenCalled(); p.scope.unload();
    });
    it('copies and shows the exact name written to the vault without changing the saved setting', async () => {
        const p = render(true, 'rt.openai.api-key');
        const writeText = vi.fn(async (_name: string) => {});
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        try {
            await p.panel.refresh();
            p.status.controlEl.find('Copy key name')!.dispatchEvent(new Event('click'));
            p.key.text!.setValue('fixture-key-value');
            p.key.text!.inputEl.blur();
            await p.panel.refresh();
            const storedId = p.storage.setSecret.mock.calls[0][0];
            expect(storedId).toBe('rt-openai-api-key');
            expect(writeText).toHaveBeenCalledWith(storedId);
            expect(p.status.descEl.allText()).toContain(storedId);
            p.status.controlEl.find('Copy key name')!.dispatchEvent(new Event('click'));
            expect(p.name.text!.getValue()).toBe(storedId);
            p.name.text!.inputEl.blur();
            expect(p.persist).not.toHaveBeenCalled();
            expect(p.ai.credentials?.openaiSecretId).toBe('rt.openai.api-key');
        } finally {
            vi.unstubAllGlobals();
            p.scope.unload();
        }
    });

    it('shows the original name when a legacy dotted entry is the one that actually exists', async () => {
        const p = render(true, 'legacy.name');
        p.secrets.set('legacy.name', 'legacy-fixture-key');
        await p.panel.refresh();
        expect(p.status.descEl.allText()).toContain('legacy.name');
        expect(p.name.text!.getValue()).toBe('legacy.name');
        p.scope.unload();
    });

    it('shows a missing key and copies only the secret name', async () => {
        const p = render(true, 'missing'); await p.panel.refresh();
        expect(p.changed).toHaveBeenLastCalledWith('not_configured');
        expect(p.key.settingEl.attributes.has('hidden')).toBe(false);
        p.name.text!.setValue('openai-main'); p.name.text!.inputEl.blur();
        await vi.waitFor(() => expect(p.changed).toHaveBeenLastCalledWith('ready'));
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        p.status.controlEl.find('Copy key name')!.dispatchEvent(new Event('click'));
        expect(writeText).toHaveBeenCalledWith('openai-main');
        expect(p.name.settingEl.attributes.has('hidden')).toBe(false);
        p.scope.unload(); vi.unstubAllGlobals();
    });
    it('reuses a fresh verdict and refreshes after ten seconds', async () => {
        const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
        const p = render(); await p.panel.refresh(); await p.panel.refresh();
        expect(validateProviderKeyQuick).toHaveBeenCalledTimes(1);
        now.mockReturnValue(110_001); await p.panel.refresh();
        expect(validateProviderKeyQuick).toHaveBeenCalledTimes(2); now.mockRestore(); p.scope.unload();
    });
    it('ignores a late verdict for the previous secret name', async () => {
        const old = deferred<ProviderKeyValidationResult>();
        vi.mocked(validateProviderKeyQuick).mockImplementationOnce(() => old.promise);
        const p = render(); await vi.waitFor(() => expect(validateProviderKeyQuick).toHaveBeenCalledOnce());
        p.name.text!.setValue('other-key'); p.name.text!.inputEl.blur();
        await vi.waitFor(() => expect(p.changed).toHaveBeenLastCalledWith('ready'));
        old.resolve({ state: 'rejected', detail: '' }); await Promise.resolve(); await Promise.resolve(); await p.panel.refresh();
        expect(p.changed).toHaveBeenLastCalledWith('ready');
        expect(p.persist).toHaveBeenCalledOnce(); p.scope.unload();
    });
    it('saves only to secret storage and refreshes plugin presence even when closed during the write', async () => {
        const write = deferred<void>(); const p = render(); await p.panel.refresh();
        p.storage.setSecret.mockImplementationOnce(async (id, value) => { await write.promise; p.secrets.set(id, value); });
        p.key.text!.setValue('test-new-key'); p.key.text!.inputEl.blur();
        await vi.waitFor(() => expect(p.storage.setSecret).toHaveBeenCalledWith('openai-main', 'test-new-key'));
        p.scope.unload(); const count = p.changed.mock.calls.length;
        write.resolve(); await vi.waitFor(() => expect(p.plugin.refreshCredentialPresence).toHaveBeenCalledOnce());
        expect(p.changed).toHaveBeenCalledTimes(count);
        expect(JSON.stringify(p.ai)).not.toContain('test-new-key');
        expect(p.key.text!.getValue()).toBe('');
        p.key.text!.setValue('ignored-key'); p.key.text!.inputEl.blur(); expect(p.storage.setSecret).toHaveBeenCalledOnce();
    });
    it('serializes overlapping saves and validates only the latest stored key', async () => {
        const first = deferred<void>(); const p = render(); await p.panel.refresh();
        p.storage.setSecret.mockImplementationOnce(async (id, value) => { await first.promise; p.secrets.set(id, value); });
        p.key.text!.setValue('test-first-key'); p.key.text!.inputEl.blur();
        p.key.text!.setValue('test-second-key'); p.key.text!.inputEl.blur();
        await vi.waitFor(() => expect(p.storage.setSecret).toHaveBeenCalledTimes(1)); first.resolve();
        await p.panel.refresh();
        expect(p.secrets.get('openai-main')).toBe('test-second-key');
        expect(validateProviderKeyQuick).toHaveBeenLastCalledWith('openai', 'test-second-key');
        expect(p.plugin.refreshCredentialPresence).toHaveBeenCalledTimes(2); p.scope.unload();
    });
    it('keeps a failed replacement available to retry', async () => {
        const p = render(); await p.panel.refresh(); p.storage.setSecret.mockRejectedValue(new Error('unavailable'));
        p.key.text!.setValue('test-retry-key'); p.key.text!.inputEl.blur(); await p.panel.refresh();
        expect(p.key.text!.getValue()).toBe('test-retry-key');
        expect(p.key.settingEl.attributes.has('hidden')).toBe(false);
        expect(ui.notices).toContain('ui.aiCredentialPanel.saveKeyFailedNotice {"provider":"OpenAI"}'); p.scope.unload();
    });
    it('removes status action listeners and ignores validation after disposal', async () => {
        const p = render(); await p.panel.refresh();
        const replace = p.status.controlEl.find('Replace key...'); expect(replace).toBeDefined();
        replace!.dispatchEvent(new Event('click')); expect(p.key.settingEl.attributes.has('hidden')).toBe(false);
        const count = p.changed.mock.calls.length; replace!.dispatchEvent(new Event('click'));
        expect(p.changed).toHaveBeenCalledTimes(count);
        p.scope.unload();
        const late = deferred<ProviderKeyValidationResult>(); vi.mocked(validateProviderKeyQuick).mockReturnValueOnce(late.promise);
        const q = render(); await vi.waitFor(() => expect(validateProviderKeyQuick).toHaveBeenCalledTimes(2));
        const pending = q.panel.refresh();
        q.scope.unload(); const before = q.changed.mock.calls.length; late.resolve({ state: 'ready', detail: '' });
        await pending; expect(q.changed).toHaveBeenCalledTimes(before);
    });

    it('keeps first-time No-key setup to one API key box on the default secret name, omits the duplicate Get key link on secret name, and auto-reveals a custom secret name when nothing is stored under it', async () => {
        const section = new ElementStub();
        const ai = buildDefaultAiSettings();
        setCredentialSecretId(ai, 'openai', 'rt.openai.api-key');
        const storage = {
            getSecret: vi.fn(async () => undefined),
            setSecret: vi.fn(async () => {}),
        };
        const app = { secretStorage: storage } as unknown as App;
        const plugin = { settings: { enableAiSceneAnalysis: true }, refreshCredentialPresence: vi.fn(async () => {}) };
        const scope = new Component();
        scope.load();
        const persist = vi.fn(async () => {});
        const panel = renderAiCredentialPanel({
            section: section as unknown as HTMLElement,
            provider: 'openai',
            providerName: 'OpenAI',
            keyPlaceholder: 'sk-...',
            docsUrl: 'https://platform.openai.com',
            app,
            plugin: plugin as unknown as RadialTimelinePlugin,
            parentScope: scope,
            secretStorageAvailable: true,
            ensureCanonicalAiSettings: () => ai,
            persistCanonical: persist,
            onStateChange: vi.fn(),
            onInput: vi.fn(),
        });
        await panel.refresh();
        const [name, status, key] = ui.rows.slice(-3);

        expect(section.children.slice(0, 3)).toEqual([status.settingEl, key.settingEl, name.settingEl]);
        expect(key.descEl.allText()).toContain('ui.aiCredentialPanel.getKeyLink');
        expect(name.descEl.allText()).not.toContain('ui.aiCredentialPanel.getKeyLink');
        expect(name.descEl.allText()).toContain('ui.aiCredentialPanel.secretNameDesc');
        expect(name.descEl.allText()).toContain('ui.aiCredentialPanel.secretSharedNote');
        expect(key.settingEl.attributes.has('hidden')).toBe(false);
        // Default secret name on a fresh vault stays folded behind Copy key name.
        expect(name.settingEl.attributes.has('hidden')).toBe(true);

        vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => {}) } });
        status.controlEl.find('Copy key name')!.dispatchEvent(new Event('click'));
        expect(name.settingEl.attributes.has('hidden')).toBe(false);

        // Blurring an unchanged secret name neither saves nor collapses the revealed row.
        name.text!.setValue('  rt.openai.api-key  ');
        name.text!.inputEl.blur();
        await Promise.resolve();
        expect(persist).not.toHaveBeenCalled();
        expect(name.settingEl.attributes.has('hidden')).toBe(false);
        expect(key.settingEl.attributes.has('hidden')).toBe(false);

        name.text!.setValue(['sk', 'proj', 'fixture1234567890abcdef'].join('-'));
        name.text!.inputEl.blur();
        await Promise.resolve();
        expect(ai.credentials?.openaiSecretId).toBe('rt.openai.api-key');
        expect(name.text!.getValue()).toBe('rt-openai-api-key');
        expect(persist).not.toHaveBeenCalled();
        expect(ui.notices).toContain('ui.aiCredentialPanel.secretNameLooksLikeApiKeyNotice {"provider":"OpenAI"}');

        // Ready state hides the key input; clicking Copy key name reveals secret name, and pasting a raw key there reveals the key input so focus lands on a visible control.
        storage.getSecret.mockResolvedValue('valid-stored-key-123456');
        const nextTick = Date.now() + 20_000;
        vi.spyOn(Date, 'now').mockReturnValue(nextTick);
        await panel.refresh();
        expect(key.settingEl.attributes.has('hidden')).toBe(true);
        expect(name.settingEl.attributes.has('hidden')).toBe(true);
        status.controlEl.find('Copy key name')!.dispatchEvent(new Event('click'));
        expect(name.settingEl.attributes.has('hidden')).toBe(false);
        name.text!.setValue(['gsk', 'fixture1234567890abcdef'].join('_'));
        name.text!.inputEl.blur();
        await Promise.resolve();
        expect(key.settingEl.attributes.has('hidden')).toBe(false);

        // If the author saved a custom secret name and nothing is stored under it, reopening the panel shows the secret-name row automatically so the mistyped name can be fixed.
        storage.getSecret.mockResolvedValue(undefined);
        setCredentialSecretId(ai, 'openai', 'openai-custom-work');
        const customSection = new ElementStub();
        const customScope = new Component();
        customScope.load();
        const customPanel = renderAiCredentialPanel({
            section: customSection as unknown as HTMLElement,
            provider: 'openai',
            providerName: 'OpenAI',
            keyPlaceholder: 'sk-...',
            docsUrl: 'https://platform.openai.com',
            app,
            plugin: plugin as unknown as RadialTimelinePlugin,
            parentScope: customScope,
            secretStorageAvailable: true,
            ensureCanonicalAiSettings: () => ai,
            persistCanonical: persist,
            onStateChange: vi.fn(),
            onInput: vi.fn(),
        });
        await customPanel.refresh();
        const [customName] = ui.rows.slice(-3);
        expect(customName.settingEl.attributes.has('hidden')).toBe(false);
        customScope.unload();

        // Clearing the secret name syncs the input back when validateAiSettings restores the default name.
        setCredentialSecretId(ai, 'openai', 'rt.openai.api-key');
        persist.mockImplementationOnce(async () => {
            Object.assign(ai, validateAiSettings(ai).value);
        });
        name.text!.setValue('');
        name.text!.inputEl.blur();
        await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce());
        expect(name.text!.getValue()).toBe('rt-openai-api-key');
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        scope.unload();
    });
});
