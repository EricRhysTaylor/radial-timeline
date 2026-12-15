import { describe, expect, it, vi, beforeEach } from 'vitest';
import type RadialTimelinePlugin from '../main';
import { buildDefaultAiSettings } from '../ai/settings/aiSettings';
import { getCredential } from '../ai/credentials/credentials';
import { aiSetupProblem } from './aiSetup';
import { openSetup } from './modalSetup';
import { t } from '../i18n';

vi.mock('../ai/credentials/credentials', () => ({ getCredential: vi.fn() }));

function fixture() {
    const aiSettings = buildDefaultAiSettings();
    const plugin = { settings: { enableAiSceneAnalysis: true, aiSettings } } as unknown as RadialTimelinePlugin;
    return { plugin, aiSettings };
}

describe('modal setup links', () => {
    it.each([
        ['calendar', 'core', 'planetary'],
        ['beats', 'core', 'beats-story'],
        ['books', 'core', 'general'],
        ['acts', 'core', 'beats-acts'],
        ['colors', 'core', 'colors-subplot'],
        ['tools', 'publishing', 'pandoc-paths'],
        ['ai', 'ai', 'ai'],
    ] as const)('takes %s to its own settings section', (action, tab, section) => {
        const setting = { open: vi.fn(), openTabById: vi.fn() };
        const revealSettingsSection = vi.fn();
        const plugin = { app: { setting }, settingsTab: { revealSettingsSection } } as unknown as RadialTimelinePlugin;
        openSetup(plugin, action);
        expect(setting.openTabById).toHaveBeenCalledWith('radial-timeline');
        expect(revealSettingsSection).toHaveBeenCalledWith(tab, section, { force: true });
    });
});

describe('dialogs opened inside Settings', () => {
    it('hands off to the current Settings window instead of opening another one', () => {
        const setting = { open: vi.fn() };
        const revealBehindDialog = vi.fn(() => true);
        const plugin = { app: { setting }, settingsTab: { revealBehindDialog } } as unknown as RadialTimelinePlugin;
        const dialog = {} as import('obsidian').Modal;
        openSetup(plugin, 'tools', dialog);
        expect(revealBehindDialog).toHaveBeenCalledWith('publishing', 'pandoc-paths', dialog);
        expect(setting.open).not.toHaveBeenCalled();
    });
});

describe('AI actions stay blocked until configured', () => {
    beforeEach(() => { vi.mocked(getCredential).mockReset(); });
    it('leaves AI off without touching credentials or choosing a provider', async () => {
        const { plugin, aiSettings } = fixture();
        plugin.settings.enableAiSceneAnalysis = false;
        expect(await aiSetupProblem(plugin, 'TimelineAuditAI')).toBe(t('modalSetup.aiOff'));
        plugin.settings.enableAiSceneAnalysis = true;
        aiSettings.provider = 'none';
        expect(await aiSetupProblem(plugin, 'RuntimeAI')).toBe(t('modalSetup.aiProvider'));
        expect(getCredential).not.toHaveBeenCalled();
    });

    it('checks the feature provider and re-reads saved keys on retry', async () => {
        const { plugin, aiSettings } = fixture();
        aiSettings.provider = 'google';
        aiSettings.featureProfiles = { Gossamer: { provider: 'openai' } };
        vi.mocked(getCredential).mockResolvedValueOnce(' ').mockResolvedValueOnce('test');
        expect(await aiSetupProblem(plugin, 'Gossamer')).toContain('OpenAI');
        expect(getCredential).toHaveBeenCalledWith(plugin, 'openai');
        expect(await aiSetupProblem(plugin, 'Gossamer')).toBeNull();
    });

    it('handles unavailable key storage without leaking errors', async () => {
        const { plugin, aiSettings } = fixture();
        aiSettings.provider = 'openai';
        vi.mocked(getCredential).mockRejectedValue(new Error('private'));
        expect(await aiSetupProblem(plugin, 'SummaryRefresh')).toBe(t('modalSetup.aiError'));
    });

    it('detects missing local settings without contacting a server or filling in defaults', async () => {
        const { plugin, aiSettings } = fixture();
        aiSettings.provider = 'ollama';
        aiSettings.localLlm.enabled = false;
        expect(await aiSetupProblem(plugin, 'PulseAnalysis')).toBe(t('sceneAnalysis.service.notices.localLlmDisabled'));
        aiSettings.localLlm.enabled = true;
        aiSettings.localLlm.defaultModelId = '';
        expect(await aiSetupProblem(plugin, 'PulseAnalysis')).toBe(t('sceneAnalysis.service.notices.localLlmRequiresUrl'));
        expect(aiSettings.localLlm.defaultModelId).toBe('');
        aiSettings.localLlm.defaultModelId = 'test-model';
        expect(await aiSetupProblem(plugin, 'RuntimeAI')).toBeNull();
        expect(getCredential).not.toHaveBeenCalled();
    });
});
