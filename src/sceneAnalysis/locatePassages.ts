import { ButtonComponent, Menu, Notice, setIcon, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { setTooltip } from '../utils/domTooltip';
import { aiSetupProblem, AiSetupModal } from '../ui/aiSetup';
import { ErtModal } from '../ui/ErtModal';
import { extractJsonPayload } from '../ai/runtime/jsonValidator';
import { cleanEvidenceBody } from '../inquiry/utils/evidenceCleaning';
import type { SceneAnalysisProcessingModal } from '../modals/SceneAnalysisProcessingModal';
import type { PulseLines, SceneData } from './types';
import type { Triplet } from './TripletBuilder';
import { buildPulseUsageReport } from './usage';
import { getAIClient } from '../ai/runtime/aiClient';
import { resolveConfiguredProvider } from '../ai/runtime/runtimeSelection';
import type { AIRunPreparedEstimate, AIRunResult } from '../ai/types';
import {
    ensurePulseContentLogsRoot, ensurePulseLogsRoot, extractTokenUsage, formatAiLogContent,
    formatLogTimestamp, formatSummaryLogContent, resolveAvailableLogPath, sanitizeLogPayload
} from '../ai/log';
import { passageModels, type PassageChoice } from './passageModels';
import { localPassages } from './localPassages';
import { passageRequest, verifyPassages, type PassageLinks } from './passageLookup';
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
        const pending = running.get(file);
        if (pending) { pending.abort(); return; }
        const search = (mode: 'script' | 'pulse') => {
            if (pinned() && control.isConnected) void locatePassages(plugin, file, saved, linked, pinned, update, mode);
        };
        const menu = new Menu().setUseNativeMenu(false);
        menu.addItem(item => item.setTitle(t('sceneAnalysis.processingModal.controls.passagesScript'))
            .setIcon('text-search').onClick(() => search('script')));
        const settings = plugin.settings.aiSettings;
        const localAi = settings && resolveConfiguredProvider(settings, 'PulseAnalysis') === 'ollama';
        menu.addItem(item => item.setTitle(t(localAi ? 'ui.sceneDetails.searchWithLocalAi' : 'ui.sceneDetails.searchWithCloudAi'))
            .setIcon('sparkles').onClick(() => search('pulse')));
        const anchor = control.getBoundingClientRect();
        menu.showAtPosition({ x: anchor.left, y: anchor.bottom });
    };
}

class ConfirmPassages extends ErtModal {
    private accepted = false;
    constructor(plugin: RadialTimelinePlugin, private estimate: AIRunPreparedEstimate,
        private scenes: string[], private count: number, private refresh: boolean, private finish: (ok: boolean) => void) {
        super(plugin.app);
    }

    onOpen() {
        this.applyShell({ size: 'sm', shellClasses: ['ert-modal--pulse-passages'] });
        const { provider, tokenEstimateInput, effectiveInputCeiling } = this.estimate;
        const label = t(this.refresh ? 'ui.sceneDetails.refreshLinks' : 'ui.sceneDetails.locate');
        const header = this.mountHeader({ title: label });
        const icon = header.createSpan({ cls: 'ert-passage-quote', attr: { 'aria-hidden': 'true' } });
        setIcon(icon, 'quote');
        header.prepend(icon);
        const body = this.createBody('ert-passage-preview');
        body.createEl('p', { text: this.count === 1 ? t('ui.sceneDetails.locateOne')
            : t('ui.sceneDetails.locateMany', { count: this.count }) });
        const list = body.createEl('ul', { cls: 'ert-passage-scenes' });
        for (const scene of this.scenes) {
            const row = list.createEl('li');
            setIcon(row.createSpan({ attr: { 'aria-hidden': 'true' } }), 'file-text');
            row.createSpan({ text: scene });
        }
        body.createEl('p', { cls: 'ert-passage-disclosure',
            text: t(provider === 'ollama' ? 'ui.sceneDetails.locateLocal' : 'ui.sceneDetails.locateHosted') });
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

type AutomaticLookup = {
    scenes: Triplet<SceneData>;
    modal: SceneAnalysisProcessingModal;
    config?: string;
    fallbackCount?: number;
};

/** Only runs after a successful write. Track missing links separately from the analysis outcome. */
export async function linkSavedPulse(plugin: RadialTimelinePlugin, scenes: Triplet<SceneData>,
    lines: PulseLines, modal: SceneAnalysisProcessingModal) {
    if (modal.isAborted()) return;
    const choice = modal.passageLookup ?? { model: 'script' };
    const file = scenes.current.file;
    const current = () => !modal.isAborted() && plugin.settings.enableAiSceneAnalysis;
    const auto: AutomaticLookup = {
        scenes, modal, config: choice.model === 'script' ? undefined : choice.config
    };
    try {
        modal.showPassageProgress(file.basename);
        const saved = await plugin.pulsePassages.load(file, lines, true);
        if (saved.version && saved.files.current === file && saved.files.previous === scenes.prev?.file &&
            saved.files.next === scenes.next?.file && current()) {
            const count = await runLookup(plugin, file, saved, false, current, () => {}, choice.model, auto);
            if (count !== undefined) {
                modal.recordPassageResult(file.basename, count);
                return;
            }
        }
    } catch {
        // A missing or stale passage record cannot invalidate the already saved analysis.
    }
    if (modal.isAborted()) return;
    if (auto.fallbackCount !== undefined) modal.recordPassageResult(file.basename, auto.fallbackCount, true);
    else modal.recordPassageResult(file.basename, undefined);
}

export async function locatePassages(plugin: RadialTimelinePlugin, file: TFile, saved: SavedPassages,
    refresh: boolean, pinned: () => boolean, update: () => void, mode: 'script' | 'pulse' = 'script') {
    await runLookup(plugin, file, saved, refresh, pinned, update, mode);
}

async function runLookup(plugin: RadialTimelinePlugin, file: TFile, saved: SavedPassages,
    refresh: boolean, current: () => boolean, update: () => void,
    mode: PassageChoice, auto?: AutomaticLookup) {
    const notify = (message: string) => { if (!auto) new Notice(message); };
    const pending = running.get(file);
    if (pending) { if (!auto) pending.abort(); return; }
    if (!plugin.settings.enableAiSceneAnalysis || !current()) return;
    const controller = new AbortController();
    running.set(file, controller);
    let status: Parameters<typeof logLookup>[3] = 'failed';
    let result: AIRunResult | undefined;
    let start: Date | undefined;
    let estimate: AIRunPreparedEstimate | undefined;
    const book = plugin.settings.activeBookId;
    const path = plugin.settings.sourcePath;
    const cancelled = () => controller.signal.aborted || !plugin.settings.enableAiSceneAnalysis || !current() ||
        book !== plugin.settings.activeBookId || path !== plugin.settings.sourcePath;
    try {
        update();
        const problem = auto || mode === 'script' ? null : await aiSetupProblem(plugin, 'PulseAnalysis');
        if (cancelled()) return;
        if (problem) { new AiSetupModal(plugin, 'PulseAnalysis', problem).open(); return; }
        const prepared = await plugin.pulsePassages.prepare(saved);
        if (cancelled()) return;
        const input = prepared.input;
        if (!input.findings.length || !input.scenes.length) {
            notify(t('ui.sceneDetails.locateNone'));
            return 0;
        }
        if (auto) {
            const scenes = { previous: auto.scenes.prev, current: auto.scenes.current, next: auto.scenes.next };
            if (input.scenes.some(s => cleanEvidenceBody(s.raw) !== scenes[s.scene]?.body) || cancelled()) return;
        }
        const config = mode === 'script' ? undefined : auto?.config ?? JSON.stringify(plugin.settings.aiSettings);
        const changed = () => cancelled() || (mode !== 'script' && config !== JSON.stringify(plugin.settings.aiSettings));
        const searchText = async () => {
            if (changed()) return;
            const local = localPassages(input);
            // A failed manual refresh must not displace previously verified links.
            if (mode !== 'script' && !auto) {
                for (const key of Object.keys(local)) {
                    if (saved.record.links[key]?.length) delete local[key];
                }
            }
            const count = Object.keys(local).length;
            if (count && !await prepared.commit(local, () => !changed())) {
                if (!changed()) notify(t('ui.sceneDetails.locateChanged'));
                return;
            }
            if (mode === 'script') {
                if (!count) notify(t('ui.sceneDetails.locateNone'));
                return count;
            }
            if (auto) auto.fallbackCount = count;
            else notify(t('ui.sceneDetails.locateFallback', { count }));
        };
        if (mode === 'script') return await searchText();
        if (changed()) return;
        const settings = plugin.settings.aiSettings;
        if (!settings) return auto ? await searchText() : undefined;
        // Give the model the complete saved Pulse, including strong word matches.
        const request = passageRequest(input);
        const pinned = passageModels.find(model => model.choice === mode);
        if (!pinned && mode !== 'pulse') return;
        request.providerOverride = pinned?.provider ?? resolveConfiguredProvider(settings, 'PulseAnalysis');
        if (pinned) request.policyOverride = { type: 'pinned', pinnedAlias: pinned.id };
        const client = getAIClient(plugin);
        const plan = await client.prepareRunEstimate(request).catch(() => undefined);
        if (changed()) return;
        if (!plan?.ok) {
            if (auto) return await searchText();
            notify(t(plan ? 'ui.sceneDetails.locateLimit' : 'ui.sceneDetails.locateFailed'));
            return;
        }
        estimate = plan.estimate;
        if (pinned && (estimate.provider !== pinned.provider || estimate.model.id !== pinned.id)) return await searchText();
        const scenes = input.scenes.map(scene => saved.files[scene.scene]!.basename);
        const accepted = auto || await new Promise<boolean>(resolve => {
            const modal = new ConfirmPassages(plugin, plan.estimate, scenes, input.findings.length, refresh, resolve);
            controller.signal.onabort = () => modal.close();
            modal.open();
        });
        controller.signal.onabort = null;
        if (!accepted || changed()) return;
        if (!estimate.tokenEstimateInput || estimate.tokenEstimateInput > estimate.effectiveInputCeiling) {
            return auto ? await searchText() : undefined;
        }
        if (!await prepared.guard() || changed()) { notify(t('ui.sceneDetails.locateChanged')); return; }
        start = new Date();
        let links: PassageLinks | undefined;
        try {
            result = await client.run({ ...request, preparedEstimate: estimate, shouldAbort: changed });
            if (result.aiStatus === 'success' && result.content) {
                links = verifyPassages(input, extractJsonPayload(result.content));
            }
        } catch {
            // A failed request or unreadable response can still use the saved prose.
        }
        if (changed()) { status = 'cancelled'; return; }
        if (!links) return await searchText();
        // NONE is a valid decision. Never backfill it with a keyword match.
        const count = Object.values(links).reduce((sum, refs) => sum + refs.length, 0);
        if (!count) {
            status = 'complete';
            notify(t('ui.sceneDetails.locateNone'));
            return 0;
        }
        if (!await prepared.commit(links, () => !changed())) {
            status = 'superseded';
            if (!cancelled()) notify(t('ui.sceneDetails.locateChanged'));
            return;
        }
        status = 'complete';
        return count;
    } catch {
        if (cancelled()) status = 'cancelled';
        else notify(t(mode === 'script' ? 'ui.sceneDetails.localSearchFailed' : 'ui.sceneDetails.locateFailed'));
    } finally {
        running.delete(file);
        update();
        if (auto && start) auto.modal.recordPulseUsage(
            t('sceneAnalysis.processingModal.progress.linking', { scene: file.basename }), buildPulseUsageReport(result ?? null));
        if (start && estimate) void logLookup(plugin, estimate, start, status, result).catch(() => {
            console.warn('[Pulse] Could not record passage lookup usage.');
        });
    }
}
