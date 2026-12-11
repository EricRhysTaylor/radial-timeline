import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Component } from 'obsidian';
import { createLocalCheckMemory, renderAiLocalLlmValidation, type LocalCheckMemory } from './AiLocalLlmValidation';
import type { LocalLlmDiagnosticsReport } from '../../ai/localLlm/diagnostics';

interface ButtonStub { buttonEl: EventTarget; disabled: boolean; setDisabled(value: boolean): ButtonStub; }
const ui = vi.hoisted(() => ({ button: null as ButtonStub | null, notices: [] as string[], assimilated: vi.fn() }));
vi.mock('../../../tests/mocks/obsidian.ts', async original => ({
    ...await original<typeof import('obsidian')>(),
    Notice: class { constructor(message: string) { ui.notices.push(message); } },
    Setting: class {
        setName() { return this; } setDesc() { return this; }
        addButton(build: (button: ButtonStub) => void) {
            const button = {
                buttonEl: new EventTarget(), disabled: false,
                setButtonText() { return this; }, setCta() { return this; },
                setDisabled(value: boolean) { this.disabled = value; return this; },
                // Detect promise assimilation without reproducing an endless loop in the test runner.
                then(resolve: (value: undefined) => void) { ui.assimilated(); resolve(undefined); }
            };
            ui.button = button; build(button); return this;
        }
    }
}));
vi.mock('../../i18n', () => ({
    t: (key: string, vars?: Record<string, string | number>) => (vars ? `${key} ${JSON.stringify(vars)}` : key)
}));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
const report: LocalLlmDiagnosticsReport = {
    backend: 'openaiCompatible', baseUrl: 'http://localhost:8080/v1', modelId: 'test-model',
    reachable: { ok: true, message: 'Connected' }, modelAvailable: { ok: true, message: 'Found' },
    basicCompletion: { ok: true, message: 'Passed' }, structuredJson: { ok: true, message: 'Passed' }
};
function render(memory: LocalCheckMemory = createLocalCheckMemory(), settings = { key: 'qwen3-4b|16000' }) {
    const scope = new Component(); scope.load();
    const options = { scope, container: {} as HTMLElement, memory, getSettingsKey: () => settings.key,
        isLocalActive: vi.fn(() => true), getDeadlineMs: () => 125_000,
        detect: vi.fn(async () => {}), load: vi.fn(async () => {}), diagnose: vi.fn(async () => report),
        onStateChange: vi.fn(), onSettled: vi.fn() };
    const control = renderAiLocalLlmValidation(options);
    return { scope, options, control, button: ui.button! };
}
/** Settings → AI as the author sees it: a panel that checks on arrival and draws itself again on a redraw. */
function drawAiTab(memory: LocalCheckMemory, settings: { key: string }) {
    const p = render(memory, settings);
    if (!p.control.isCurrent()) p.control.queue();
    return p;
}
beforeEach(() => { ui.notices = []; ui.assimilated.mockClear(); });
afterEach(() => { vi.useRealTimers(); });
describe('Local LLM validation action', () => {
    it('can be clicked repeatedly without returning the thenable button from promise cleanup', async () => {
        vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-06T16:00:00Z'));
        const p = render(); const pending = deferred<LocalLlmDiagnosticsReport>();
        p.options.diagnose.mockReturnValueOnce(pending.promise);
        p.button.buttonEl.dispatchEvent(new Event('click'));
        expect(p.button.disabled).toBe(true); expect(p.control.state.pending).toBe(true);
        const first = p.control.run();
        pending.resolve(report); await first; await Promise.resolve();
        expect(p.button.disabled).toBe(false); expect(p.control.state.report).toBe(report);
        expect(p.control.state.lastValidatedAt).toBe('2026-09-06T16:00:00.000Z');
        vi.setSystemTime(new Date('2026-09-06T16:00:02Z'));
        p.button.buttonEl.dispatchEvent(new Event('click')); await p.control.run(); await Promise.resolve();
        expect(p.control.state.lastValidatedAt).toBe('2026-09-06T16:00:02.000Z');
        expect(p.options.diagnose).toHaveBeenCalledTimes(2);
        expect(p.options.detect).toHaveBeenCalledTimes(2); expect(p.options.load).toHaveBeenCalledTimes(2);
        expect(p.button.disabled).toBe(false); expect(ui.assimilated).not.toHaveBeenCalled(); p.scope.unload();
    });
    it('retains one detect-load-diagnose chain when automatic and manual checks overlap', async () => {
        vi.useFakeTimers(); const p = render(); const pending = deferred<void>();
        p.options.detect.mockReturnValueOnce(pending.promise);
        p.control.queue(); p.control.queue(); await vi.advanceTimersByTimeAsync(150);
        p.button.buttonEl.dispatchEvent(new Event('click')); const done = p.control.run();
        expect(p.options.detect).toHaveBeenCalledOnce(); expect(p.options.load).not.toHaveBeenCalled();
        pending.resolve(); await done; await Promise.resolve();
        expect(p.options.load).toHaveBeenCalledOnce(); expect(p.options.diagnose).toHaveBeenCalledOnce();
        expect(p.button.disabled).toBe(false); expect(ui.assimilated).not.toHaveBeenCalled(); p.scope.unload();
    });
    it('reports a failure, re-enables the button, and allows a successful retry', async () => {
        const p = render(); p.options.diagnose.mockRejectedValueOnce(new Error('connection refused'));
        p.button.buttonEl.dispatchEvent(new Event('click')); await p.control.run(); await Promise.resolve();
        expect(p.control.state).toMatchObject({ pending: false, report: null, error: 'connection refused' });
        expect(p.button.disabled).toBe(false); expect(ui.notices.at(-1)).toContain('connection refused');
        p.button.buttonEl.dispatchEvent(new Event('click')); await p.control.run(); await Promise.resolve();
        expect(p.control.state).toMatchObject({ pending: false, report, error: null });
        expect(ui.assimilated).not.toHaveBeenCalled(); p.scope.unload();
    });
    it('keeps the cold-start budget and stops later steps after the aggregate deadline', async () => {
        vi.useFakeTimers(); const p = render(); const stalled = deferred<void>();
        p.options.detect.mockReturnValueOnce(stalled.promise); const done = p.control.run();
        await vi.advanceTimersByTimeAsync(90_000); expect(p.control.state.pending).toBe(true);
        await vi.advanceTimersByTimeAsync(35_001); await done;
        expect(p.control.state.pending).toBe(false); expect(p.control.state.error).toBeTruthy();
        stalled.resolve(); await Promise.resolve(); await Promise.resolve();
        expect(p.options.diagnose).not.toHaveBeenCalled(); expect(p.options.load).not.toHaveBeenCalled();
        await p.control.run(); expect(p.control.state.report).toBe(report); p.scope.unload();
    });
    it('cancels queued work when closed and removes the button listener', async () => {
        vi.useFakeTimers(); const p = render(); p.control.queue(); p.scope.unload();
        p.button.buttonEl.dispatchEvent(new Event('click')); await vi.advanceTimersByTimeAsync(200);
        expect(p.options.detect).not.toHaveBeenCalled(); expect(p.options.onStateChange).not.toHaveBeenCalled();
    });
    it('does not start diagnostics or repaint if closed during discovery', async () => {
        const p = render(); const pending = deferred<void>(); p.options.detect.mockReturnValueOnce(pending.promise);
        const done = p.control.run(); p.scope.unload(); const count = p.options.onStateChange.mock.calls.length;
        pending.resolve(); await done;
        expect(p.options.load).not.toHaveBeenCalled(); expect(p.options.diagnose).not.toHaveBeenCalled();
        expect(p.options.onStateChange).toHaveBeenCalledTimes(count); expect(ui.notices).toEqual([]);
    });
    it('lets active diagnostics finish without publishing to a closed pane', async () => {
        const p = render(); const pending = deferred<LocalLlmDiagnosticsReport>(); p.options.diagnose.mockReturnValueOnce(pending.promise);
        const done = p.control.run(); await vi.waitFor(() => expect(p.options.diagnose).toHaveBeenCalledOnce());
        p.scope.unload(); const count = p.options.onStateChange.mock.calls.length; pending.resolve(report); await done;
        expect(p.control.state.report).toBeNull(); expect(p.options.onStateChange).toHaveBeenCalledTimes(count);
        expect(p.options.onSettled).not.toHaveBeenCalled(); expect(ui.notices).toEqual([]);
    });
    it('skips auto-validation and preview refresh when another provider is selected', async () => {
        vi.useFakeTimers(); const p = render(); p.control.queue(); p.options.isLocalActive.mockReturnValue(false);
        await vi.advanceTimersByTimeAsync(200); expect(p.options.detect).not.toHaveBeenCalled();
        await p.control.run(); expect(p.options.onSettled).not.toHaveBeenCalled(); p.scope.unload();
    });
    it('discards an invalidated result and queues exactly one replacement without overlapping generations', async () => {
        vi.useFakeTimers(); const p = render(); const old = deferred<LocalLlmDiagnosticsReport>();
        p.options.diagnose.mockReturnValueOnce(old.promise);
        const first = p.control.run(); await vi.advanceTimersByTimeAsync(0);
        expect(p.options.diagnose).toHaveBeenCalledOnce();
        p.control.invalidate(); p.control.queue(); p.control.queue();
        await vi.advanceTimersByTimeAsync(200); expect(p.options.diagnose).toHaveBeenCalledOnce();
        old.resolve({ ...report, modelId: 'old-model' }); await first;
        expect(p.control.state.report).toBeNull();
        await vi.advanceTimersByTimeAsync(150);
        expect(p.options.diagnose).toHaveBeenCalledTimes(2); expect(p.control.state.report).toBe(report);
        expect(ui.assimilated).not.toHaveBeenCalled(); p.scope.unload();
    });
    it('asks the server once while Settings redraws itself, and shows that result on every redraw', async () => {
        // On a finished book Settings redrew about once a second (data.json
        // saved on every draw). Each redraw builds the AI panel anew.
        vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-06T21:00:00Z'));
        const memory = createLocalCheckMemory(); const settings = { key: 'qwen3-4b|16000' };
        const opened = drawAiTab(memory, settings);
        await vi.advanceTimersByTimeAsync(150); await Promise.resolve();
        expect(opened.options.diagnose).toHaveBeenCalledOnce();
        opened.scope.unload();
        const redraws = [];
        for (let second = 0; second < 30; second += 1) {
            const redrawn = drawAiTab(memory, settings); redraws.push(redrawn);
            await vi.advanceTimersByTimeAsync(1000);
            expect(redrawn.control.state).toMatchObject({ pending: false, report, lastValidatedAt: '2026-12-06T21:00:00.150Z' });
            redrawn.scope.unload();
        }
        expect(redraws.every(r => r.options.detect.mock.calls.length === 0 && r.options.diagnose.mock.calls.length === 0)).toBe(true);
    });
    it('checks again after a real change: other settings, the Validate button, or Settings closed and opened', async () => {
        vi.useFakeTimers();
        const memory = createLocalCheckMemory(); const settings = { key: 'qwen3-4b|16000' };
        const first = drawAiTab(memory, settings); await vi.advanceTimersByTimeAsync(150); first.scope.unload();
        // Answer limit changed (on this computer or synced from another): the redraw checks once.
        settings.key = 'qwen3-4b|8000';
        const changed = drawAiTab(memory, settings); await vi.advanceTimersByTimeAsync(150);
        expect(changed.options.diagnose).toHaveBeenCalledOnce();
        // Validate Local LLM always asks.
        changed.button.buttonEl.dispatchEvent(new Event('click')); await changed.control.run(); await Promise.resolve();
        expect(changed.options.diagnose).toHaveBeenCalledTimes(2); changed.scope.unload();
        // A server, model or key change clears the kept result before it queues a check.
        const invalidated = drawAiTab(memory, settings); invalidated.control.invalidate();
        expect(invalidated.control.isCurrent()).toBe(false); invalidated.scope.unload();
        // Settings closed (SettingsTab.hide clears the memory) and opened again: one new check.
        Object.assign(memory, createLocalCheckMemory());
        const reopened = drawAiTab(memory, settings); await vi.advanceTimersByTimeAsync(150);
        expect(reopened.options.diagnose).toHaveBeenCalledOnce(); reopened.scope.unload();
    });
    it('checks again when Context window or Answer limit changes while a check is running', async () => {
        vi.useFakeTimers();
        const memory = createLocalCheckMemory(); const settings = { key: 'qwen3-4b|32768' };
        const p = drawAiTab(memory, settings); const running = deferred<LocalLlmDiagnosticsReport>();
        p.options.diagnose.mockReturnValueOnce(running.promise);
        await vi.advanceTimersByTimeAsync(150); expect(p.options.diagnose).toHaveBeenCalledOnce();
        // The author sets Context window to 2,048 while the first check waits on the server.
        settings.key = 'qwen3-4b|2048'; p.control.queue();
        running.resolve(report); await vi.advanceTimersByTimeAsync(0);
        // The first result was made with 32,768: a redraw now must not take it for the 2,048 result.
        expect(p.control.isCurrent()).toBe(false);
        await vi.advanceTimersByTimeAsync(150);
        expect(p.options.diagnose).toHaveBeenCalledTimes(2); expect(p.control.isCurrent()).toBe(true);
        // A tab switch during a check, with nothing changed, still adds no check.
        const q = render(createLocalCheckMemory(), settings); const again = deferred<LocalLlmDiagnosticsReport>();
        q.options.diagnose.mockReturnValueOnce(again.promise);
        void q.control.run(); await vi.advanceTimersByTimeAsync(0); q.control.queue();
        again.resolve(report); await vi.advanceTimersByTimeAsync(200);
        expect(q.options.diagnose).toHaveBeenCalledOnce(); expect(q.control.isCurrent()).toBe(true);
        p.scope.unload(); q.scope.unload();
    });

});

// Code review 2026-12-08 (CR-2026-12-08): a Developer country tile or a memory size made Settings ask the Local server again.
describe('the Local check settings key', () => {
    it('ignores the Recommended list filters, and follows the server settings', async () => {
        const { localCheckSettingsKey } = await import('./AiLocalLlmValidation');
        const { DEFAULT_LOCAL_LLM_SETTINGS } = await import('../../ai/settings/aiSettings');
        const base = localCheckSettingsKey(DEFAULT_LOCAL_LLM_SETTINGS);
        expect(localCheckSettingsKey({ ...DEFAULT_LOCAL_LLM_SETTINGS, hiddenDeveloperCountries: ['US'], memoryTierGB: 128 })).toBe(base);
        expect(localCheckSettingsKey({ ...DEFAULT_LOCAL_LLM_SETTINGS, baseUrl: 'http://localhost:1234/v1' })).not.toBe(base);
        expect(localCheckSettingsKey({ ...DEFAULT_LOCAL_LLM_SETTINGS, defaultModelId: 'other-model' })).not.toBe(base);
    });
});
