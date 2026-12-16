import { ButtonComponent } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getCredential } from '../ai/credentials/credentials';
import { validateAiSettings } from '../ai/settings/validateAiSettings';
import { CANONICAL_PROVIDER_LABELS, resolveConfiguredProvider, resolveConfiguredSelection } from '../ai/runtime/runtimeSelection';
import {
    type CapabilityCheckedFeature,
    describeModelCannotRun,
    featureRequiredCapabilities
} from '../ai/runtime/featureCapabilities';
import { PinnedModelCannotRunError } from '../ai/router/selectModel';
import { t } from '../i18n';
import { ErtModal } from './ErtModal';
import { openSetup, setupPrompt } from './modalSetup';

type SetupFeature = CapabilityCheckedFeature;

/** Read saved configuration only. No model calls, connection tests or writes. */
export async function aiSetupProblem(plugin: RadialTimelinePlugin, feature: SetupFeature): Promise<string | null> {
    if (!plugin.settings.enableAiSceneAnalysis) return t('modalSetup.aiOff');
    const raw = plugin.settings.aiSettings;
    if (!raw) return t('modalSetup.aiProvider');
    const settings = validateAiSettings(raw).value;
    const provider = resolveConfiguredProvider(settings, feature);
    if (provider === 'none') return t('modalSetup.aiProvider');
    if (provider === 'ollama') {
        const local = raw.localLlm;
        if (!local?.enabled) return t('sceneAnalysis.service.notices.localLlmDisabled');
        if (!local.baseUrl?.trim() || !local.defaultModelId?.trim()) return t('sceneAnalysis.service.notices.localLlmRequiresUrl');
    } else {
        try {
            const key = await getCredential(plugin, provider);
            if (!key.trim()) return t('modalSetup.aiKey', { provider: CANONICAL_PROVIDER_LABELS[provider] });
        } catch {
            return t('modalSetup.aiError');
        }
    }
    if (provider === 'ollama') {
        return resolveConfiguredSelection(settings, { feature }) ? null : t('modalSetup.aiModel');
    }
    // The chosen model must be able to do this job. If it can't, say so here,
    // before the run, rather than letting the run quietly use another model.
    try {
        return resolveConfiguredSelection(settings, {
            feature,
            requiredCapabilities: featureRequiredCapabilities(feature)
        }) ? null : t('modalSetup.aiModel');
    } catch (error) {
        if (error instanceof PinnedModelCannotRunError) return describeModelCannotRun(error, feature);
        return t('modalSetup.aiModel');
    }
}

/** Resolve credentials before enabling the action. Replacing the slot also
 * invalidates a pending result when the author switches modes. */
export function checkAiAction(plugin: RadialTimelinePlugin, feature: SetupFeature, slot: HTMLElement,
    button: ButtonComponent, refreshLabel?: () => void): void {
    slot.empty();
    const check = slot.createDiv();
    button.setDisabled(true);
    void aiSetupProblem(plugin, feature).then(problem => {
        if (!check.isConnected) return;
        if (problem) {
            setupPrompt(check, problem, t('modalSetup.ai'), () => openSetup(plugin, 'ai'), () => {
                refreshLabel?.();
                checkAiAction(plugin, feature, slot, button, refreshLabel);
            });
        } else {
            check.remove();
            button.setDisabled(false);
        }
    });
}

/** Commands that used to stop at a transient notice have no parent dialog. */
export class AiSetupModal extends ErtModal {
    constructor(private plugin: RadialTimelinePlugin, private feature: SetupFeature, private problem: string) {
        super(plugin.app);
    }

    onOpen(): void {
        this.applyShell({ size: 'sm' });
        this.mountHeader({ title: t('modalSetup.aiTitle') });
        const slot = this.contentEl.createDiv();
        const render = (problem: string): void => {
            slot.empty();
            setupPrompt(slot, problem, t('modalSetup.ai'), () => openSetup(this.plugin, 'ai'), async () => {
                const next = await aiSetupProblem(this.plugin, this.feature);
                if (next) render(next);
                else slot.setText(t('modalSetup.ready'));
            });
        };
        render(this.problem);
        new ButtonComponent(this.mountActions()).setButtonText(t('common.close')).onClick(() => this.close());
    }
}
