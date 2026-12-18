import { DropdownComponent } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getCredential } from '../ai/credentials/credentials';
import { validateProviderKeyQuick } from '../ai/credentials/keyValidation';
import { featureRequiredCapabilities } from '../ai/runtime/featureCapabilities';
import { CANONICAL_PROVIDER_LABELS, resolveConfiguredProvider, resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import { validateAiSettings } from '../ai/settings/validateAiSettings';
import { getModelDisplayName } from '../utils/modelResolver';
import { t } from '../i18n';
import { passageChoice, passageModels, type PassageChoice } from './passageModels';

type Model = typeof passageModels[number];
type KeyState = 'stored' | 'ready' | 'missing' | 'rejected' | 'network_blocked';
type Checked = { model: Model; state: KeyState };

/** Opening a text-only workflow never contacts a provider. Check keys explicitly to test access. */
export async function checkPassageKeys(plugin: RadialTimelinePlugin, verify: boolean): Promise<Checked[]> {
    return Promise.all(passageModels.map(async (model): Promise<Checked> => {
        try {
            const key = await getCredential(plugin, model.provider);
            if (!key.trim()) return { model, state: 'missing' };
            const state = verify ? (await validateProviderKeyQuick(model.provider, key)).state : 'stored';
            return { model, state };
        } catch {
            return { model, state: 'network_blocked' };
        }
    }));
}

export function suggestedLinker(keys: Checked[]) {
    return (['luna', 'haiku', 'hydrogen'] as const).find(choice =>
        keys.some(k => k.model.choice === choice && (k.state === 'ready' || k.state === 'stored')));
}

export function passagePicker(parent: HTMLElement, plugin: RadialTimelinePlugin,
    active: () => boolean, change: (choice: PassageChoice, local: boolean) => void) {
    const dropdown = new DropdownComponent(parent);
    const select = dropdown.selectEl;
    const enabled = plugin.settings.enableAiSceneAnalysis;
    const raw = enabled ? plugin.settings.aiSettings : undefined;
    const settings = raw ? validateAiSettings(raw).value : undefined;
    // A retired or unconfigured analysis model must not block an independent passage-only request.
    let selection: ReturnType<typeof resolveConfiguredSelection> = null;
    if (settings) {
        const provider = resolveConfiguredProvider(settings, 'PulseAnalysis');
        if (provider === 'ollama') {
            const localCfg = raw?.localLlm;
            if (localCfg?.enabled && localCfg.baseUrl?.trim() && localCfg.defaultModelId?.trim()) {
                try { selection = resolveConfiguredSelection(settings, { feature: 'PulseAnalysis' }); }
                catch { selection = null; }
            }
        } else if (provider !== 'none') {
            try {
                selection = resolveConfiguredSelection(settings, {
                    feature: 'PulseAnalysis',
                    requiredCapabilities: featureRequiredCapabilities('PulseAnalysis')
                });
            } catch { selection = null; }
        }
    }
    const local = selection?.provider === 'ollama';
    const preferred = passageChoice(plugin.settings.pulsePassageDefault);
    let edited = false;
    let revision = 0;
    const apply = () => change(passageChoice(select.value), select.value === 'pulse' && local);
    dropdown.onChange(() => { edited = true; apply(); });
    const render = (keys: Checked[]) => {
        const target = edited ? passageChoice(select.value) : preferred;
        select.empty();
        select.createEl('option', { value: 'script', text: t('sceneAnalysis.processingModal.controls.passagesScript') });
        const available = keys.filter(k => k.state === 'stored' || k.state === 'ready');
        if (selection && (local || available.some(k => k.model.provider === selection?.provider))) {
            select.createEl('option', {
                value: 'pulse', text: t(local ? 'sceneAnalysis.processingModal.controls.passagesLocal'
                    : 'sceneAnalysis.processingModal.controls.passagesCloud', { model: getModelDisplayName(selection.model.id) })
            });
        }
        const suggested = suggestedLinker(keys);
        for (const { model } of available) {
            const label = getModelDisplayName(model.id);
            select.createEl('option', {
                value: model.choice, text: t(model.choice === suggested
                    ? 'sceneAnalysis.processingModal.controls.passagesRecommended'
                    : 'sceneAnalysis.processingModal.controls.passagesPinned', { model: label, provider: CANONICAL_PROVIDER_LABELS[model.provider] })
            });
        }
        if (Array.from(select.options).some(option => option.value === target)) select.value = target;
        return select.value !== target;
    };
    render([]);
    const load = async (verify: boolean) => {
        if (!enabled) return;
        const id = ++revision;
        const keys = await checkPassageKeys(plugin, verify);
        if (!active() || !select.isConnected || revision !== id) return;
        const unavailable = render(keys);
        apply();
        return { unavailable, providers: keys.map(({ model, state }) => ({
            name: CANONICAL_PROVIDER_LABELS[model.provider], state
        })) };
    };
    // Start commits the visible choice. A late credential result can still populate
    // the menu for a dismissed confirmation, without opting the run into cloud AI.
    return { select, load, apply, keepSelection: () => { edited = true; } };
}
