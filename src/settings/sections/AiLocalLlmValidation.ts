import { Component, Notice, Setting } from 'obsidian';
import type { DetectedLocalServer } from '../../ai/localLlm/detection';
import type { LocalLlmSettings } from '../../ai/types';
import type { LocalLlmModelEntry } from '../../ai/localLlm/transport';
import type { LocalLlmDiagnosticsReport } from '../../ai/localLlm/diagnostics';
import { withTimeout } from '../../ai/localLlm/transport';
import { t } from '../../i18n';

interface ValidationState {
    report: LocalLlmDiagnosticsReport | null;
    error: string | null;
    lastValidatedAt: string | null;
    pending: boolean;
}
/**
 * The last check's result and the Local settings it was made with. Settings
 * owns it, so it outlives a redraw of the Settings page: a redraw shows this
 * result instead of asking the server again. Settings forgets it when closed.
 */
export interface LocalCheckMemory {
    settingsKey: string | null;
    report: LocalLlmDiagnosticsReport | null;
    error: string | null;
    lastValidatedAt: string | null;
    discovery: {
        models: LocalLlmModelEntry[];
        servers: DetectedLocalServer[];
        serverError: string | null;
        modelError: string | null;
        lastLoadedAt: string | null;
    } | null;
}

/**
 * The Local settings a check depends on, as one string. The Recommended list's filters (developer country, memory
 * size) only change which models the list shows, so a click on them does not ask the server again.
 */
export function localCheckSettingsKey(settings: LocalLlmSettings): string {
    const { hiddenDeveloperCountries: _countries, memoryTierGB: _memory, ...check } = settings;
    return JSON.stringify(check);
}

export function createLocalCheckMemory(): LocalCheckMemory {
    return { settingsKey: null, report: null, error: null, lastValidatedAt: null, discovery: null };
}

interface ValidationOptions {
    container: HTMLElement;
    scope: Component;
    memory: LocalCheckMemory;
    /** The Local settings a check depends on, as one string. */
    getSettingsKey: () => string;
    isLocalActive: () => boolean;
    getDeadlineMs: () => number;
    detect: () => Promise<void>;
    load: () => Promise<void>;
    diagnose: () => Promise<LocalLlmDiagnosticsReport>;
    onStateChange: () => void;
    onSettled: () => void;
}

/** Owns the validation action, its single in-flight chain, and its debounce timer. */
export function renderAiLocalLlmValidation(options: ValidationOptions) {
    const scope = options.scope.addChild(new Component());
    const { memory } = options;
    // A redraw of Settings shows the last result made with these settings.
    const state: ValidationState = isCurrent()
        ? { report: memory.report, error: memory.error, lastValidatedAt: memory.lastValidatedAt, pending: false }
        : { report: null, error: null, lastValidatedAt: null, pending: false };
    let disposed = false;
    let inFlight: Promise<void> | null = null;
    let timer: number | null = null;
    let revision = 0;
    let activeRevision = 0;
    /** The Local settings when the running check started. */
    let activeKey: string | null = null;
    let rerunRequested = false;
    const clearTimer = (): void => {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
    };
    scope.register(() => { disposed = true; clearTimer(); });

    function reset(): void {
        state.report = null;
        state.error = null;
        state.lastValidatedAt = null;
        Object.assign(memory, createLocalCheckMemory());
    }

    function remember(): void {
        Object.assign(memory, {
            // A change made during the check gets its own check next, so this
            // result is not taken for the new settings in the meantime.
            settingsKey: rerunRequested ? null : options.getSettingsKey(),
            report: state.report,
            error: state.error,
            lastValidatedAt: state.lastValidatedAt
        });
    }

    /** Whether the shown result was made with the Local settings as they are now. */
    function isCurrent(): boolean {
        return memory.settingsKey !== null && memory.settingsKey === options.getSettingsKey();
    }

    async function run(quiet = false): Promise<void> {
        if (disposed) return;
        if (inFlight) return inFlight;
        clearTimer();
        state.pending = true;
        state.error = null;
        options.onStateChange();
        const runRevision = revision;
        activeRevision = revision;
        activeKey = options.getSettingsKey();
        let active = true;
        inFlight = (async () => {
            try {
                // Keep the proven sequential budget and diagnostic path intact.
                // Closing the pane stops later steps; an active generation may finish.
                const report = await withTimeout((async () => {
                    await options.detect();
                    if (disposed || !active || revision !== runRevision) return;
                    await options.load();
                    if (disposed || !active || revision !== runRevision) return;
                    return options.diagnose();
                })(), options.getDeadlineMs(), t('settings.ai.localLlm.validationDeadline'));
                if (disposed || revision !== runRevision || !report) return;
                state.report = report;
                state.error = null;
                state.lastValidatedAt = new Date().toISOString();
                remember();
                if (!quiet) new Notice(t('ui.aiLocalLlmValidation.completeNotice'));
            } catch (error) {
                if (disposed || revision !== runRevision) return;
                state.report = null;
                state.error = error instanceof Error ? error.message : String(error);
                state.lastValidatedAt = new Date().toISOString();
                remember();
                if (!quiet) new Notice(t('ui.aiLocalLlmValidation.failedNotice', { error: state.error }));
            } finally {
                active = false;
                state.pending = false;
                inFlight = null;
                if (!disposed) {
                    options.onStateChange();
                    if (options.isLocalActive()) options.onSettled();
                    if (rerunRequested) { rerunRequested = false; queue(); }
                }
            }
        })();
        return inFlight;
    }

    function queue(): void {
        if (disposed || !options.isLocalActive()) return;
        if (inFlight) {
            // Asked again during a check: check again after it only if something changed.
            if (revision !== activeRevision || options.getSettingsKey() !== activeKey) rerunRequested = true;
            return;
        }
        clearTimer();
        timer = window.setTimeout(() => {
            timer = null;
            if (!disposed && options.isLocalActive()) void run(true);
        }, 150);
    }

    new Setting(options.container)
        .setName(t('settings.ai.localLlm.actionsName'))
        .setDesc(t('settings.ai.localLlm.actionsDesc'))
        .addButton(button => {
            button.setButtonText(t('settings.ai.localLlm.validateButton')).setCta();
            scope.registerDomEvent(button.buttonEl, 'click', () => {
                button.setDisabled(true);
                void run().finally(() => {
                    // ButtonComponent is thenable. Never return setDisabled() here:
                    // promise assimilation would freeze Obsidian in a microtask loop.
                    if (!disposed) button.setDisabled(false);
                });
            });
        });

    return { state: state as Readonly<ValidationState>, reset, invalidate: () => { revision++; reset(); }, queue, run, isCurrent };
}
