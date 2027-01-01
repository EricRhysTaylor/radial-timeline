import { recordPreview } from '../ai/cost/recordPreview';
import { beginGenerationReport } from '../ai/localLlm/tokenReport';
import type { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { aiSetupProblem } from '../ui/aiSetup';
import { extractJsonPayload } from '../ai/runtime/jsonValidator';
import { cleanEvidenceBody } from '../inquiry/utils/evidenceCleaning';
import type { SceneAnalysisProcessingModal } from '../modals/SceneAnalysisProcessingModal';
import type { PulseLines, SceneData } from './types';
import type { Triplet } from './TripletBuilder';
import { buildPulseUsageReport, type PulseUsageSource } from './usage';
import { batchFailureFromError } from '../ai/runtime/batchGuard';
import { PassageBatch } from './pulseRunGuard';
import { AiRunStoppedAfterPaidCallError, getAIClient } from '../ai/runtime/aiClient';
import { resolveConfiguredProvider } from '../ai/runtime/runtimeSelection';
import type { AIRunPreparedEstimate, AIRunResult } from '../ai/types';
import {
    ensurePulseContentLogsRoot, ensurePulseLogsRoot, extractTokenUsage, formatAiLogContent,
    formatLogTimestamp, formatSummaryLogContent, resolveAvailableLogPath, sanitizeLogPayload
} from '../ai/log';
import { passageModels, type PassageChoice } from './passageModels';
import { localPassages } from './localPassages';
import { passageRequest, verifyPassages, type PassageLinks } from './passageLookup';
import { activeLinks, type SavedPassages } from './PulsePassageStore';

const running = new WeakSet<TFile>();
const activity = new WeakMap<TFile, EventTarget>();

export function watchPassageLookup(file: TFile, update: () => void): () => void {
    const events = activity.get(file) ?? new EventTarget();
    activity.set(file, events);
    events.addEventListener('change', update);
    update();
    return () => events.removeEventListener('change', update);
}

export const locatingPassages = (file: TFile) => running.has(file);

async function logLookup(plugin: RadialTimelinePlugin, estimate: AIRunPreparedEstimate, start: Date,
    status: 'complete' | 'cancelled' | 'failed' | 'superseded', result?: PulseUsageSource & Partial<Pick<AIRunResult, 'content' | 'requestPayload'>>) {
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
    if (!dir) return;
    const path = resolveAvailableLogPath(vault, dir.path, title);
    await vault.create(path, formatSummaryLogContent({
        ...metadata, title, contentLogWritten, resultSummary: status,
        errorReason: status === 'complete' ? null : status, retryAttempts: result?.retryCount
    }));
    return path;
}

type AutomaticLookup = {
    scenes: Triplet<SceneData>;
    modal: SceneAnalysisProcessingModal;
    config?: string;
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
            const result = await runLookup(plugin, file, saved, current, choice.model, modal.passageBatch, auto);
            if (modal.isAborted()) return;
            if (result?.fallback) modal.recordPassageResult(file.basename, result.count, true);
            else modal.recordPassageResult(file.basename, result?.count);
            return;
        }
    } catch {
        // A missing or stale passage record cannot invalidate the already saved analysis.
    }
    if (!modal.isAborted()) modal.recordPassageResult(file.basename, undefined);
}

export type LookupResult = { count: number; fallback?: boolean };

/** The caller has already shown the author the scope and linking model. */
export async function locatePassages(plugin: RadialTimelinePlugin, saved: SavedPassages,
    mode: PassageChoice, current: () => boolean, batch?: PassageBatch): Promise<LookupResult | undefined> {
    const file = saved.files.current;
    if (file) return runLookup(plugin, file, saved, current, mode, batch);
}

async function runLookup(plugin: RadialTimelinePlugin, file: TFile, saved: SavedPassages,
    current: () => boolean, mode: PassageChoice, batch?: PassageBatch, auto?: AutomaticLookup): Promise<LookupResult | undefined> {
    const enabled = () => mode === 'script' || plugin.settings.enableAiSceneAnalysis;
    if (running.has(file) || !enabled() || !current()) return;
    running.add(file);
    activity.get(file)?.dispatchEvent(new Event('change'));
    let status: Parameters<typeof logLookup>[3] = 'failed';
    let result: AIRunResult | undefined;
    let stoppedUsage: PulseUsageSource | undefined;
    let start: Date | undefined;
    let estimate: AIRunPreparedEstimate | undefined;
    const book = plugin.settings.activeBookId;
    const path = plugin.settings.sourcePath;
    const cancelled = () => !enabled() || !current() ||
        book !== plugin.settings.activeBookId || path !== plugin.settings.sourcePath;
    try {
        if (!auto && !batch?.textOnly && mode === 'pulse' && await aiSetupProblem(plugin, 'PulseAnalysis')) return;
        if (cancelled()) return;
        const prepared = await plugin.pulsePassages.prepare(saved);
        if (cancelled()) return;
        const input = prepared.input;
        if (!input.findings.length || !input.scenes.length) return { count: 0 };
        if (auto) {
            const scenes = { previous: auto.scenes.prev, current: auto.scenes.current, next: auto.scenes.next };
            if (input.scenes.some(s => cleanEvidenceBody(s.raw) !== scenes[s.scene]?.body) || cancelled()) return;
        }
        const config = mode === 'script' ? undefined : auto?.config ?? JSON.stringify(plugin.settings.aiSettings);
        const changed = () => cancelled() || (mode !== 'script' && config !== JSON.stringify(plugin.settings.aiSettings));
        const searchText = async () => {
            if (changed()) return;
            const local = localPassages(input);
            // A failed manual refresh must not displace previously verified live links.
            if (mode !== 'script' && !auto) {
                for (const key of Object.keys(local)) {
                    if (activeLinks(saved, key).length) delete local[key];
                }
            }
            const count = Object.values(local).reduce((sum, refs) => sum + refs.length, 0);
            if (count) {
                if (!await prepared.commit(local, () => !changed(), 'script')) return;
            } else if (changed() || (prepared.guard && !await prepared.guard()) || changed()) {
                return;
            }
            return { count, fallback: mode !== 'script' };
        };
        if (mode === 'script' || batch?.textOnly) return await searchText();
        if (changed()) return;
        const pinned = passageModels.find(model => model.choice === mode);
        if (!pinned && mode !== 'pulse') return;
        const settings = plugin.settings.aiSettings;
        if (!pinned && !settings) return await searchText();
        // Give the model the complete saved Pulse, including strong word matches.
        const request = passageRequest(input);
        request.providerOverride = pinned?.provider ?? resolveConfiguredProvider(settings!, 'PulseAnalysis');
        if (pinned) request.policyOverride = { type: 'pinned', pinnedAlias: pinned.id };
        const client = getAIClient(plugin);
        const plan = await client.prepareRunEstimate(request).catch(() => undefined);
        if (changed()) return;
        if (!plan?.ok) return await searchText();
        estimate = plan.estimate;
        if (estimate.provider !== request.providerOverride || (pinned && estimate.model.id !== pinned.id)) return await searchText();
        if (!estimate.tokenEstimateInput || estimate.tokenEstimateInput > estimate.effectiveInputCeiling) {
            beginGenerationReport(plugin, estimate);
            return await searchText();
        }
        if (!await prepared.guard() || changed()) return;
        start = new Date();
        let links: PassageLinks | undefined;
        try {
            result = await client.run({
                ...request, preparedEstimate: estimate, shouldAbort: changed,
                activityJobId: auto?.modal.activityJobId ?? batch?.activityJobId
            });
            if (result.aiStatus === 'success' && result.content) {
                links = verifyPassages(input, extractJsonPayload(result.content));
            }
        } catch (error) {
            if (error instanceof AiRunStoppedAfterPaidCallError) {
                stoppedUsage = error.paidCall;
                status = 'cancelled';
                return;
            }
            if (!changed()) batch?.recordFailure(batchFailureFromError(error));
            return await searchText();
        }
        if (changed()) { status = 'cancelled'; return; }
        if (!links) {
            batch?.recordFailure(result);
            return await searchText();
        }
        recordPreview(plugin, 'PassageLookup', result);
        batch?.recordSuccess();
        // NONE is a valid decision. Never backfill it with a keyword match.
        const count = Object.values(links).reduce((sum, refs) => sum + refs.length, 0);
        if (!count) {
            if (changed() || (prepared.guard && !await prepared.guard()) || changed()) {
                status = 'superseded';
                return;
            }
            status = 'complete';
            return { count: 0 };
        }
        if (!await prepared.commit(links, () => !changed(), result?.modelResolved || estimate.model.id)) {
            status = 'superseded';
            return;
        }
        status = 'complete';
        return { count };
    } catch {
        if (cancelled()) status = 'cancelled';
    } finally {
        running.delete(file);
        activity.get(file)?.dispatchEvent(new Event('change'));
        if (auto && start) auto.modal.recordPulseUsage(
            t('sceneAnalysis.processingModal.progress.linking', { scene: file.basename }), buildPulseUsageReport(result ?? stoppedUsage ?? null));
        if (start && estimate) void logLookup(plugin, estimate, start, status, result ?? stoppedUsage).then(path => {
            // A second pass inside Pulse keeps the analysis summary as its main log.
            if (path && !auto && batch?.activityJobId !== undefined) plugin.aiActivity.linkLog(batch.activityJobId, path);
        }).catch(() => {
            console.warn('[Pulse] Could not record passage lookup usage.');
        });
    }
}
