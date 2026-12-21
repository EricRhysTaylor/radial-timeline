import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('AI settings tab vocabulary', () => {
    it('uses canonical Ollama refs and no legacy local provider fields', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        expect(source.includes('_ollamaBaseUrlInput')).toBe(true);
        expect(source.includes('_ollamaModelIdInput')).toBe(true);
        expect(source.includes('getLocalLlmBackend')).toBe(true);
        expect(source.includes('_localBaseUrlInput')).toBe(false);
        expect(source.includes('_localModelIdInput')).toBe(false);
    });

    it('keeps canonical internal refs for Local LLM validation inputs without old local provider fields', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        expect(source.includes('google?: HTMLElement')).toBe(true);
        expect(source.includes('ollama?: HTMLElement')).toBe(true);
        expect(source.includes('_localBaseUrlInput')).toBe(false);
        expect(source.includes('_localModelIdInput')).toBe(false);
    });
});

describe('settings section navigation anchors', () => {
    it('wires Community as its own settings tab between Social and Inquiry', () => {
        const settingsSource = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        const typesSource = readFileSync(resolve(process.cwd(), 'src/types/settings.ts'), 'utf8');

        expect(typesSource).toMatch(/export type SettingsTabId = [^;]*'community'/);
        const socialIndex = settingsSource.indexOf("socialTab.createSpan({ text: t('ui.settingsTab.tabSocial')");
        const communityIndex = settingsSource.indexOf("communityTab.createSpan({ text: t('ui.settingsTab.tabCommunity')");
        // Inquiry, Publish and AI are built by makeDesktopTab: a Mac or PC only.
        const inquiryIndex = settingsSource.indexOf("const inquiryTab = makeDesktopTab('ert-settings-tab', 'ri-logo', t('ui.settingsTab.tabInquiry'))");
        expect(socialIndex).toBeGreaterThan(-1);
        expect(socialIndex).toBeLessThan(communityIndex);
        expect(communityIndex).toBeLessThan(inquiryIndex);
        expect(settingsSource).toMatch(/renderCommunityShareSection\(\{\s*app:\s*this\.app,\s*plugin:\s*this\.plugin,\s*containerEl:\s*communityContent/);
    });

    it('leaves the README on GitHub and in the Obsidian directory', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        expect(source).not.toContain('readmeSection');
    });

    it('anchors timeline Settings Alert clicks to Core alerts instead of the remembered tab', () => {
        const settingsSource = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        const controllerSource = readFileSync(resolve(process.cwd(), 'src/view/interactions/VersionIndicatorController.ts'), 'utf8');

        expect(settingsSource.includes('CORE_ALERTS_SECTION_KEY')).toBe(true);
        expect(settingsSource.includes('_hasExplicitTabRequest')).toBe(true);
        expect(settingsSource.includes('updateRenderedTabState')).toBe(true);
        expect(settingsSource.includes('this.updateRenderedTabState();')).toBe(true);
        expect(settingsSource.includes("[ERT_DATA.SECTION]: CORE_ALERTS_SECTION_KEY")).toBe(true);
        expect(controllerSource.includes("revealSettingsSection('core', CORE_ALERTS_SECTION_KEY)")).toBe(true);
        expect(controllerSource.includes('lastSettingsTab')).toBe(false);
    });

    it('starts Local LLM discovery only when the AI tab is active', () => {
        const settingsSource = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        const aiSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');

        expect(settingsSource.includes("if (tab === 'ai') this._aiTabActivationHandler?.();")).toBe(true);
        expect(settingsSource.includes("isAiTabActive: () => this._activeTab === 'ai'")).toBe(true);
        expect(aiSource.includes('params.setAiTabActivationHandler(onAiTabActivated);')).toBe(true);
        expect(aiSource.includes('if (!params.isAiTabActive() || aiSectionDisposed) return;')).toBe(true);
        // A redraw of Settings with the Local settings unchanged asks the server nothing.
        expect(aiSource.includes('checkPanel(!localValidation.isCurrent());')).toBe(true);
        expect(settingsSource.includes("if (tab === 'ai' && arriving) this._aiTabActivationHandler?.();")).toBe(true);
    });

    it('re-checks cloud provider keys on AI tab activation and on provider switch', () => {
        const aiSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');

        // A key verdict captured once at Settings-open goes stale; the dropdown
        // must not replay it as current when the author switches providers.
        expect(aiSource.includes('const providerKeyRefreshers: Record<string, () => Promise<void>> = {};')).toBe(true);
        expect(aiSource.includes('void providerKeyRefreshers[nextProvider]?.();')).toBe(true);
        expect(aiSource.includes('Object.values(providerKeyRefreshers).forEach(refresh => { void refresh(); });')).toBe(true);
    });

    it('contacts no provider or local server from Settings while AI is off', () => {
        const settingsSource = readFileSync(resolve(process.cwd(), 'src/settings/SettingsTab.ts'), 'utf8');
        const aiSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiSection.ts'), 'utf8');
        const panelSource = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiCredentialPanel.ts'), 'utf8');
        const activation = aiSource.slice(aiSource.indexOf('const checkPanel = (askLocalServer: boolean): void => {'));
        const firstStatement = activation.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('//') && !line.startsWith('const checkPanel'));
        expect(aiSource).toMatch(/const onAiTabActivated = \(\): void => \{\s*cancelNoteChangeRecheck\(\);\s*checkPanel\(true\);\s*\};/);

        // Opening the AI tab: no detection, model list, diagnostics or key check.
        expect(firstStatement).toBe('if (plugin.settings.enableAiSceneAnalysis !== true) return;');
        // Local validation never queues while AI is off.
        expect(aiSource).toMatch(/isLocalActive: \(\) => plugin\.settings\.enableAiSceneAnalysis === true\s*&& ensureCanonicalAiSettings\(\)\.provider === 'ollama'/);
        // Turning AI on runs the checks that were skipped and refreshes model data.
        expect(aiSource).toMatch(/if \(value\) \{\s*onAiTabActivated\(\);\s*void getAIClient\(plugin\)\.refreshModelDataForAiOn\(\);/);
        // The render-time key check and the debounced key/server check are gated too.
        expect(panelSource.includes('if (plugin.settings.enableAiSceneAnalysis !== true) return;')).toBe(true);
        expect(settingsSource.includes('if (this.plugin.settings.enableAiSceneAnalysis !== true) return;')).toBe(true);
        // Re-showing AI settings re-applies active-provider hiding so inactive cloud key panels never all appear together.
        expect(settingsSource).toMatch(/toggleAiSettingsVisibility\(show: boolean\) \{[\s\S]*?if \(show\) \{\s*this\.refreshProviderDimming\(\);\s*\}/);
        expect(aiSource.includes('params.addAiRelatedElement(anthropicSection)')).toBe(false);
        expect(aiSource.includes('params.addAiRelatedElement(googleSection)')).toBe(false);
        expect(aiSource.includes('params.addAiRelatedElement(openaiSection)')).toBe(false);
    });


});
