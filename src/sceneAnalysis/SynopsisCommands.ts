/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Summary Refresh Command Helper
 * Handles logic for the "Summary refresh" command.
 *
 * Summary = factual account of scene events at the selected length — primary artifact for Inquiry corpus.
 * Hover blurb = concise scene text (strict word-capped), persisted to the legacy `Synopsis` key when enabled.
 */

import { sleep } from '../utils/sleep';
import { Vault, Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { SceneAnalysisProcessingModal, type ProcessingMode, type SceneQueueItem } from '../modals/SceneAnalysisProcessingModal';
import { getAllSceneData, compareScenesByOrder, assertSceneSourcesUnchanged } from './data';
import { classifySynopsis } from './synopsisQuality';
import {
    buildSummaryRunRequest,
    isFlaggedForSummaryRefresh,
    parseSummaryReply,
    persistSummaryForScene,
    requestSynopsis,
    resolveSummaryRefreshScope,
    resolveSummaryTargetWords,
    sendSummaryRefreshRequest
} from './summaryRefresh';
import type { SceneData } from './types';
import { parseSceneTitle, decodeHtmlEntities } from '../utils/text';
import { getSynopsisGenerationWordLimit } from '../utils/synopsisLimits';
import { t } from '../i18n';
import { AiBatchGuard, AiCallFailedError, announceBatchStop, batchFailureFromError, type BatchFailure } from '../ai/runtime/batchGuard';

/**
 * Check freshness: is the scene's Due/Completed date newer than the last AI update timestamp?
 */
function isSummaryStale(scene: SceneData, plugin: RadialTimelinePlugin): boolean {
    const timestamps = plugin.settings.aiUpdateTimestamps?.[scene.file.path];
    if (!timestamps?.summaryUpdated) return true; // Never updated → stale

    const lastUpdated = new Date(timestamps.summaryUpdated);
    if (isNaN(lastUpdated.getTime())) return true;

    // Check Due date
    const dueRaw = scene.frontmatter.Due;
    if (dueRaw) {
        const dueDate = dueRaw instanceof Date
            ? dueRaw
            : new Date(typeof dueRaw === 'string' ? dueRaw : typeof dueRaw === 'number' ? String(dueRaw) : '');
        if (!isNaN(dueDate.getTime()) && dueDate > lastUpdated) return true;
    }

    // Check Completed date (Status changing to Complete typically updates Due)
    return false;
}

function normalizeErrorMessage(error: unknown): string {
    if (error instanceof Error) return error.message.trim();
    if (error === null || error === undefined) return 'Unknown error';
    if (typeof error === 'string') return error.trim();
    if (typeof error === 'number' || typeof error === 'boolean' || typeof error === 'bigint') return String(error);
    if (typeof error === 'symbol') return error.toString();
    try {
        return JSON.stringify(error).trim();
    } catch {
        return 'Unknown error';
    }
}

function explainSummaryRefreshFailure(
    error: unknown,
    options?: {
        sceneBody?: string;
        sceneName?: string;
        passLabel?: 'summary' | 'synopsis';
    }
): string {
    const raw = normalizeErrorMessage(error).replace(/^Error:\s*/i, '');
    const normalized = raw.toLowerCase();
    const passLabel = options?.passLabel ?? 'summary';
    const sceneWords = options?.sceneBody
        ? options.sceneBody.trim().split(/\s+/).filter(Boolean).length
        : 0;

    if (
        normalized.includes('context too long')
        || normalized.includes('context window')
        || normalized.includes('too many tokens')
    ) {
        return sceneWords > 0
            ? t('sceneAnalysis.synopsis.aiErrors.contextTooLongWithSize', { pass: passLabel, words: sceneWords.toLocaleString() })
            : t('sceneAnalysis.synopsis.aiErrors.contextTooLongNoSize', { pass: passLabel });
    }

    return raw || t('sceneAnalysis.synopsis.aiErrors.unknownPassFailure', { pass: passLabel });
}

function selectedForSummary(scene: SceneData, plugin: RadialTimelinePlugin, mode: ProcessingMode, threshold: number): boolean {
    const quality = classifySynopsis(scene.frontmatter.Summary, threshold);
    let selected = false;
    if (mode === 'synopsis-flagged') selected = isFlaggedForSummaryRefresh(scene);
    else if (mode === 'synopsis-missing-weak') selected = quality === 'missing' || quality === 'weak' || isSummaryStale(scene, plugin);
    else if (mode === 'synopsis-missing') selected = quality === 'missing';
    else if (mode === 'synopsis-all') selected = true;
    return selected;
}

async function summaryScenePaths(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    mode: ProcessingMode,
    weakThreshold?: number,
    sizes?: number[],
    replacements?: string[]
): Promise<string[]> {
    try {
        const scope = resolveSummaryRefreshScope(plugin);
        if (scope.files.length === 0) return [];
        const allScenes = await getAllSceneData(plugin, vault, { files: scope.files });
        const threshold = weakThreshold ?? plugin.settings.synopsisWeakThreshold ?? 75;

        const selected = allScenes.sort(compareScenesByOrder).filter(scene => selectedForSummary(scene, plugin, mode, threshold));
        for (const scene of selected) {
            sizes?.push(scene.body.length);
            if (scene.frontmatter.Summary || (plugin.settings.alsoUpdateSynopsis && scene.frontmatter.Synopsis)) {
                replacements?.push(scene.file.path);
            }
        }
        return selected.map(scene => scene.file.path);
    } catch (error) {
        console.error('Error calculating synopsis count:', error);
        return [];
    }
}

export async function processSynopsisByManuscriptOrder(
    plugin: RadialTimelinePlugin,
    vault: Vault
): Promise<void> {
    // Reopen active modal state instead of creating a second run context.
    if (plugin.activeBeatsModal && plugin.activeBeatsModal.isProcessing) {
        plugin.activeBeatsModal.open();
        new Notice(t('sceneAnalysis.synopsis.notices.reopeningSession'));
        return;
    }

    const scope = resolveSummaryRefreshScope(plugin);
    if (scope.reason) {
        new Notice(scope.reason);
        return;
    }
    if (scope.files.length === 0) {
        new Notice(t('sceneAnalysis.synopsis.notices.noScenesScope'));
        return;
    }

    const modal = new SceneAnalysisProcessingModal(
        plugin.app,
        plugin,
        (mode, weakThreshold, sizes, replacements) => summaryScenePaths(plugin, vault, mode, weakThreshold, sizes, replacements),
        async (mode, weakThreshold, targetWords, isResuming) => {
            await runSynopsisBatch(plugin, vault, mode, modal, weakThreshold, targetWords, isResuming);
        },
        true, // Resume reruns in the same window with the same choice
        undefined,
        undefined,
        'synopsis' // Legacy task identifier for Summary refresh mode.
    );
    modal.open();
}

export async function runSynopsisBatch(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    mode: ProcessingMode,
    modal: SceneAnalysisProcessingModal,
    weakThreshold?: number,
    targetWords?: number,
    /** Resume after a stop: keep the results already saved in this modal's run. */
    isResuming = false
): Promise<void> {
    const scope = resolveSummaryRefreshScope(plugin);
    if (scope.reason) {
        new Notice(scope.reason);
        return;
    }
    if (scope.files.length === 0) {
        new Notice(t('sceneAnalysis.synopsis.notices.noScenesScope'));
        return;
    }

    const allScenes = await getAllSceneData(plugin, vault, { files: scope.files });
    allScenes.sort(compareScenesByOrder);
    new Notice(t('sceneAnalysis.synopsis.notices.scopeMessage', { scope: scope.scopeSummary }));

    // Get settings with fallbacks
    const threshold = weakThreshold ?? plugin.settings.synopsisWeakThreshold ?? 75;
    const target = targetWords ?? resolveSummaryTargetWords(plugin.settings);
    const alsoUpdateSynopsis = plugin.settings.alsoUpdateSynopsis ?? false;
    const synopsisMaxWords = getSynopsisGenerationWordLimit(plugin.settings);

    // Scene selection targets Summary quality and freshness gates.
    const scenesToProcess = allScenes.filter(scene => {
        const selected = selectedForSummary(scene, plugin, mode, threshold);
        if (isResuming && modal.completedSceneInRun(scene.file.path)) return false;
        // A saved Summary may no longer match the original selection while its requested synopsis is pending.
        return selected || (isResuming && alsoUpdateSynopsis && modal.wroteSummaryInRun(scene.file.path));
    });

    if (scenesToProcess.length === 0) {
        new Notice(t('sceneAnalysis.synopsis.notices.noMatchingScenes'));
        return;
    }

    // Initialize Queue
    const queueItems: SceneQueueItem[] = scenesToProcess.map(scene => {
        const rawTitle = typeof scene.frontmatter?.Title === 'string'
            ? scene.frontmatter.Title
            : scene.file.basename.replace(/\.md$/i, '');
        const parsed = parseSceneTitle(rawTitle, scene.sceneNumber ?? undefined);
        return {
            id: scene.file.path,
            label: scene.sceneNumberLabel || parsed.number || String(scene.sceneNumber ?? ''),
            detail: decodeHtmlEntities(parsed.text || rawTitle)
        };
    });

    if (modal.setProcessingQueue) modal.setProcessingQueue(queueItems);

    let processedCount = 0;
    const batchGuard = new AiBatchGuard();
    const synopsisGuard = new AiBatchGuard();
    let synopsisStopped = false;
    // True once the run stops itself; the reason is already on screen.
    let batchStopped = false;
    const recordFailure = (failure: BatchFailure): void => {
        const reason = batchGuard.recordFailure(failure);
        if (reason) {
            batchStopped = true;
            const message = announceBatchStop(reason);
            modal.addError(message);
            modal.noteStoppedItself({ reason, message });
        }
    };

    for (const [index, scene] of scenesToProcess.entries()) {
        if (modal.isAborted() || batchStopped) break;

        const sceneName = scene.file.basename;
        const currentSummary = (scene.frontmatter.Summary as string) || '';
        const summaryAlreadySaved = isResuming && modal.wroteSummaryInRun(scene.file.path);

        // Show current item info (including old summary for preview)
        if (modal.setSynopsisPreview) {
            modal.setSynopsisPreview(currentSummary, t('sceneAnalysis.processingModal.synopsisPreview.generating'));
        }

        // --- Step 1: Generate Summary (primary artifact) ---
        if (modal.startSceneAnimation) {
            const words = typeof scene.frontmatter.Words === 'number' ? scene.frontmatter.Words : 500;
            modal.startSceneAnimation(words * 0.4, index, scenesToProcess.length, sceneName);
        }

        try {
            let newSummary = currentSummary.trim();
            // The model that produced this scene's new text, for the stamp.
            // Stays null when no AI step produced anything, and then nothing
            // is written: a stamp must never name a model that did not run.
            let attribution: string | null = null;

            if (!summaryAlreadySaved || !newSummary) {
                const sent = await sendSummaryRefreshRequest(plugin, { ...buildSummaryRunRequest(scene, target), activityJobId: modal.activityJobId, shouldAbort: () => modal.isAborted() });
                modal.setAiAdvancedContext(sent.advancedContext ?? null);
                const parsed = parseSummaryReply(sent.reply);
                if (!parsed.ok) {
                    modal.addError(t('sceneAnalysis.synopsis.aiErrors.replyRejected', { name: sceneName, problem: parsed.problem }));
                    if (modal.markQueueStatus) modal.markQueueStatus(scene.file.path, 'error');
                    recordFailure({ aiStatus: 'rejected', aiReason: 'invalid_response' });
                    continue;
                }
                batchGuard.recordSuccess();
                sent.learn?.(target);
                newSummary = parsed.text;
                attribution = sent.attribution;
            }

            let newSynopsis: string | undefined;

            // Generate the hover blurb from the newly generated Summary, not the full scene text.
            if (alsoUpdateSynopsis && !synopsisStopped) {
                try {
                    let learn: ((units: number) => void) | undefined;
                    let synopsisAttribution: string | null = null;
                    const parsed = await requestSynopsis(async request => {
                        const sent = await sendSummaryRefreshRequest(plugin, { ...request, activityJobId: modal.activityJobId, shouldAbort: () => modal.isAborted() });
                        modal.setAiAdvancedContext(sent.advancedContext ?? null);
                        learn = sent.learn;
                        synopsisAttribution = sent.attribution;
                        return sent.reply;
                    }, scene, newSummary, synopsisMaxWords);
                    if (!parsed.ok) throw new AiCallFailedError(parsed.problem, { aiStatus: 'rejected', aiReason: 'invalid_response' });
                    if (parsed.attempts === 1) learn?.(synopsisMaxWords);
                    synopsisGuard.recordSuccess();
                    newSynopsis = parsed.text;
                    attribution ??= synopsisAttribution;
                } catch (synErr) {
                    // Stopped during the Synopsis call: no warning, and the Summary this
                    // scene just paid for is saved below. The loop ends at its next check.
                    if (!modal.isAborted()) {
                        // A successful Summary cannot reset the optional step's failures.
                        // Account failures still stop both steps after saving this Summary.
                        const stop = synopsisGuard.recordFailure(batchFailureFromError(synErr));
                        if (stop === 'repeated_failures') {
                            synopsisStopped = true;
                            modal.addWarning(t('sceneAnalysis.synopsis.aiErrors.synopsisPaused'));
                        } else if (stop) {
                            batchStopped = true;
                            const message = announceBatchStop(stop);
                            modal.addError(message);
                            modal.noteStoppedItself({ reason: stop, message });
                        }
                        console.warn(`Synopsis generation failed for ${sceneName}:`, synErr);
                        const reason = explainSummaryRefreshFailure(synErr, {
                            sceneBody: newSummary,
                            sceneName,
                            passLabel: 'synopsis'
                        });
                        modal.addWarning(t('sceneAnalysis.synopsis.aiErrors.synopsisFailed', { name: sceneName, reason }));
                    }
                }
            }

            if (attribution === null) {
                // Stopped with nothing new for this scene: it is not done, and did not fail.
                if (modal.isAborted()) break;
                // The Summary was saved in this run and the
                // Synopsis pass failed (its warning is above). Nothing new to write.
                if (modal.markQueueStatus) modal.markQueueStatus(scene.file.path, 'error');
                continue;
            }

            try {
                const assertSourcesCurrent = await assertSceneSourcesUnchanged(vault, [scene]);
                await persistSummaryForScene(
                    plugin,
                    scene.file.path,
                    { summary: summaryAlreadySaved && currentSummary ? undefined : newSummary, synopsis: newSynopsis },
                    attribution,
                    assertSourcesCurrent
                );
                processedCount++;

                if (modal.setSynopsisPreview) {
                    modal.setSynopsisPreview(currentSummary, newSummary);
                }
                if (modal.updateProgress) {
                    modal.updateProgress(processedCount, scenesToProcess.length, sceneName);
                }
                modal.markSummarySaved(scene.file.path, alsoUpdateSynopsis && newSynopsis === undefined);
            } catch (saveError) {
                const message = saveError instanceof Error ? saveError.message : String(saveError);
                modal.addError(t('sceneAnalysis.synopsis.aiErrors.saveError', { name: sceneName, message }));
                if (modal.markQueueStatus) modal.markQueueStatus(scene.file.path, 'error');
            }
        } catch (err) {
            // Stopped while with the AI: the scene is not done, and did not fail.
            if (modal.isAborted()) break;
            const reason = explainSummaryRefreshFailure(err, {
                sceneBody: scene.body,
                sceneName,
                passLabel: 'summary'
            });
            modal.addError(t('sceneAnalysis.synopsis.aiErrors.summaryFailed', { name: sceneName, reason }));
            if (modal.markQueueStatus) modal.markQueueStatus(scene.file.path, 'error');
            recordFailure(batchFailureFromError(err));
        }

        // Small delay to let UI render
        await sleep(100);
    }

    // Results are written per-scene during processing; nothing left to apply at completion.
}
