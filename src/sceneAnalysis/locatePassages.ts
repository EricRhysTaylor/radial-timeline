import { ButtonComponent, Notice, setIcon, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { setTooltip } from '../utils/domTooltip';
import { aiSetupProblem, AiSetupModal } from '../ui/aiSetup';
import { ErtModal } from '../ui/ErtModal';
import { getAIClient } from '../ai/runtime/aiClient';
import { CANONICAL_PROVIDER_LABELS, resolveConfiguredProvider } from '../ai/runtime/runtimeSelection';
import { LOCAL_LLM_BACKEND_LABELS } from '../ai/localLlm/settings';
import { formatTokenHeadline, tokenEstimateFromMethod } from '../ai/estimates';
import type { AIRunPreparedEstimate, AIRunResult } from '../ai/types';
import {
    ensurePulseContentLogsRoot, ensurePulseLogsRoot, extractTokenUsage, formatAiLogContent,
    formatLogTimestamp, formatSummaryLogContent, resolveAvailableLogPath, sanitizeLogPayload
} from '../ai/log';
import { passageRequest, verifyPassages } from './passageLookup';
import type { SavedPassages } from './PulsePassageStore';

const running = new WeakMap<TFile, AbortController>();
export const locatingPassages = (file: TFile) => running.has(file);

export function mountPassageLookup(heading: HTMLElement, plugin: RadialTimelinePlugin, file: TFile,
    saved: SavedPassages, linked: boolean, pinned: () => boolean, update: () => void) {
    if (!plugin.settings.enableAiSceneAnalysis || !saved.findings.length) return;
    const busy = locatingPassages(file);
    const label = t(busy ? 'ui.sceneDetails.stopLookup' : linked ? 'ui.sceneDetails.refreshLinks' : 'ui.sceneDetails.locate');
    const control = heading.createEl('button', { type: 'button', cls: 'clickable-icon ert-pulse-lookup' });
    setIcon(control, busy ? 'square' : 'text-search');
    control.appendText(label);
    setTooltip(control, t(busy ? 'ui.sceneDetails.stopHelp' : 'ui.sceneDetails.locatePurpose'));
    control.onclick = () => {
        if (!pinned() || !control.isConnected) return;
        void locatePassages(plugin, file, saved, linked, pinned, update);
    };
}

class ConfirmPassages extends ErtModal {
    private accepted = false;
    constructor(private plugin: RadialTimelinePlugin, private estimate: AIRunPreparedEstimate,
        private scenes: string[], private count: number, private refresh: boolean, private finish: (ok: boolean) => void) {
        super(plugin.app);
    }

    onOpen() {
        this.applyShell({ size: 'sm', shellClasses: ['ert-modal--pulse-passages'] });
        const { provider, model, tokenEstimateMethod, tokenEstimateInput, effectiveInputCeiling, maxOutputTokens } = this.estimate;
        const label = t(this.refresh ? 'ui.sceneDetails.refreshLinks' : 'ui.sceneDetails.locate');
        const local = this.plugin.settings.aiSettings?.localLlm;
        const name = provider === 'ollama' && local ? LOCAL_LLM_BACKEND_LABELS[local.backend] : CANONICAL_PROVIDER_LABELS[provider];
        this.mountHeader({ title: label, subtitle: t('ui.sceneDetails.locatePurpose') });
        const body = this.createBody();
        const details = body.createDiv({ cls: 'ert-glass-card ert-stack' });
        details.createEl('strong', { text: name + ' · ' + model.id });
        const usage = formatTokenHeadline(tokenEstimateFromMethod(tokenEstimateMethod, tokenEstimateInput));
        details.createDiv({ text: t('ui.sceneDetails.locateUsage', {
            input: usage.numericText, output: maxOutputTokens.toLocaleString(), count: this.count
        }) });
        const list = details.createEl('ul');
        for (const scene of this.scenes) list.createEl('li', { text: scene });
        if (this.scenes.length === 1) body.createDiv({ text: t('ui.sceneDetails.locateScope') });
        body.createDiv({ text: t(provider === 'ollama' ? 'ui.sceneDetails.locateLocal' : 'ui.sceneDetails.locateHosted') });
        const fits = tokenEstimateInput > 0 && tokenEstimateInput <= effectiveInputCeiling;
        if (!fits) body.createEl('strong', { text: t('ui.sceneDetails.locateLimit') });
        const actions = this.mountActions();
        new ButtonComponent(actions).setButtonText(t('ui.sceneDetails.cancelLookup')).onClick(() => this.close());
        new ButtonComponent(actions).setButtonText(label).setCta().setDisabled(!fits).onClick(() => {
            this.accepted = fits;
            this.close();
        });
    }
    onClose() { this.finish(this.accepted); }
}

async function logLookup(plugin: RadialTimelinePlugin, estimate: AIRunPreparedEstimate, start: Date,
    status: 'complete' | 'cancelled' | 'failed' | 'superseded', result?: AIRunResult) {
    const vault = plugin.app.vault;
    const end = new Date();
    const title = 'Pulse Passage Lookup — ' + formatLogTimestamp(end);
    const metadata = {
        feature: 'Pulse' as const, scopeTarget: 'Passage lookup', provider: estimate.provider,
        modelRequested: estimate.model.id, modelResolved: result?.modelResolved ?? estimate.model.id,
        submittedAt: start, returnedAt: end, durationMs: end.getTime() - start.getTime(),
        status: status === 'complete' ? 'success' as const : 'error' as const,
        tokenUsage: extractTokenUsage(estimate.provider, result?.responseData)
    };
    let contentLogWritten = false;
    if (plugin.settings.logApiInteractions && result && status === 'complete') {
        try {
            const dir = await ensurePulseContentLogsRoot(vault);
            if (dir) {
                const payload = sanitizeLogPayload(result.requestPayload).sanitized;
                await vault.create(resolveAvailableLogPath(vault, dir.path, title), formatAiLogContent({
                    title, metadata, request: { requestPayload: payload },
                    response: { assistantContent: result.content }, notes: { retryAttempts: result.retryCount }
                }));
                contentLogWritten = true;
            }
        } catch { /* The usage summary is independent of optional content logging. */ }
    }
    const dir = await ensurePulseLogsRoot(vault);
    if (dir) await vault.create(resolveAvailableLogPath(vault, dir.path, title), formatSummaryLogContent({
        ...metadata, title, contentLogWritten, resultSummary: status,
        errorReason: status === 'complete' ? null : status, retryAttempts: result?.retryCount
    }));
}

/** Invoked only by an explicit pinned-panel action. Opening a saved quote has no AI dependency. */
export async function locatePassages(plugin: RadialTimelinePlugin, file: TFile, saved: SavedPassages,
    refresh: boolean, pinned: () => boolean, update: () => void) {
    const pending = running.get(file);
    if (pending) { pending.abort(); return; }
    if (!plugin.settings.enableAiSceneAnalysis || !pinned()) return;
    const controller = new AbortController();
    running.set(file, controller);
    let status: Parameters<typeof logLookup>[3] = 'failed';
    let result: AIRunResult | undefined;
    let start: Date | undefined;
    let estimate: AIRunPreparedEstimate | undefined;
    const cancelled = () => controller.signal.aborted || !plugin.settings.enableAiSceneAnalysis || !pinned();
    try {
        update();
        const problem = await aiSetupProblem(plugin, 'PulseAnalysis');
        if (cancelled()) return;
        if (problem) { new AiSetupModal(plugin, 'PulseAnalysis', problem).open(); return; }
        const settings = plugin.settings.aiSettings;
        if (!settings) return;
        const prepared = await plugin.pulsePassages.prepare(saved);
        const input = prepared.input;
        if (!input.findings.length || !input.scenes.length) {
            new Notice(t('ui.sceneDetails.locateNone'));
            return;
        }
        const request = passageRequest(input);
        request.providerOverride = resolveConfiguredProvider(settings, 'PulseAnalysis');
        const client = getAIClient(plugin);
        const plan = await client.prepareRunEstimate(request);
        if (cancelled()) return;
        if (!plan.ok) { new Notice(t('ui.sceneDetails.locateLimit')); return; }
        estimate = plan.estimate;
        const config = JSON.stringify(plugin.settings.aiSettings);
        const book = plugin.settings.activeBookId;
        const path = plugin.settings.sourcePath;
        const changed = () => cancelled() || book !== plugin.settings.activeBookId || path !== plugin.settings.sourcePath ||
            config !== JSON.stringify(plugin.settings.aiSettings);
        const scenes = input.scenes.map(scene => saved.files[scene.scene]!.basename);
        const accepted = await new Promise<boolean>(resolve => {
            const modal = new ConfirmPassages(plugin, plan.estimate, scenes, input.findings.length, refresh, resolve);
            controller.signal.onabort = () => modal.close();
            modal.open();
        });
        controller.signal.onabort = null;
        if (!accepted || cancelled()) return;
        if (!estimate.tokenEstimateInput || estimate.tokenEstimateInput > estimate.effectiveInputCeiling) return;
        if (!await prepared.guard() || changed()) { new Notice(t('ui.sceneDetails.locateChanged')); return; }
        start = new Date();
        result = await client.run({ ...request, preparedEstimate: estimate, shouldAbort: changed });
        if (changed()) { status = 'cancelled'; return; }
        if (result.aiStatus !== 'success' || !result.content) throw new Error('Lookup failed');
        const links = verifyPassages(input, result.content);
        if (!links) throw new Error('Invalid passage response');
        if (!Object.values(links).some(items => items.length)) {
            status = 'complete';
            new Notice(t('ui.sceneDetails.locateNone'));
            return;
        }
        if (!await prepared.commit(links, () => !changed())) {
            status = 'superseded';
            if (!cancelled()) new Notice(t('ui.sceneDetails.locateChanged'));
            return;
        }
        status = 'complete';
    } catch {
        if (cancelled()) status = 'cancelled';
        else new Notice(t('ui.sceneDetails.locateFailed'));
    } finally {
        running.delete(file);
        update();
        if (start && estimate) void logLookup(plugin, estimate, start, status, result).catch(() => {
            console.warn('[Pulse] Could not record passage lookup usage.');
        });
    }
}
