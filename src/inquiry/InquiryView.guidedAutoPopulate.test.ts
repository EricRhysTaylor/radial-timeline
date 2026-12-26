import { describe, expect, it, vi } from 'vitest';
import { InquiryView } from './InquiryView';

/**
 * Ask every question runs unattended, so it never writes Pending Edits into
 * scene files, even with Auto-populate Pending Edits on. The Omnibus run
 * behaves the same way. A single question asked by hand still auto-populates.
 */

function guidedView() {
    const runInquiry = vi.fn().mockResolvedValue({
        kind: 'answered',
        session: { key: 'k', briefPath: 'Briefing/Setup.md' },
        result: { questionId: 'setup-1', findings: [] },
        trace: null
    });
    const view = Object.assign(Object.create(InquiryView.prototype), {
        state: { isRunning: false },
        guidedScopeKey: 'book-1',
        guidedEngineKey: 'local|llama3',
        getScopeKey: () => 'book-1',
        resolveEngineSelectionForRun: () => ({ provider: 'local', modelId: 'llama3' }),
        countCitedScenes: () => 2,
        runInquiry
    }) as { askGuidedQuestion(question: unknown): Promise<{ kind: string }> }; // SAFE: the guided ask step with only its run seam supplied
    return { view, runInquiry };
}

describe('Ask every question and Auto-populate Pending Edits', () => {
    it('asks each question with auto-populate skipped', async () => {
        const { view, runInquiry } = guidedView();
        const outcome = await view.askGuidedQuestion({ id: 'setup-1', zone: 'setup', label: 'Opening promise' });
        expect(outcome.kind).toBe('answered');
        expect(runInquiry).toHaveBeenCalledTimes(1);
        expect(runInquiry.mock.calls[0][1]).toEqual({ skipAutoPopulate: true });
    });

    it('never auto-populates a run that skips it, even with the setting on', () => {
        const withSetting = (on: boolean) => Object.assign(Object.create(InquiryView.prototype), {
            settingsAccessor: { getActionNotesAutoPopulate: () => on }
        }) as { shouldAutoPopulatePendingEdits(options?: { skipAutoPopulate?: boolean }): boolean }; // SAFE: the auto-populate check with only its setting supplied
        expect(withSetting(true).shouldAutoPopulatePendingEdits()).toBe(true);
        expect(withSetting(true).shouldAutoPopulatePendingEdits({ skipAutoPopulate: true })).toBe(false);
        expect(withSetting(false).shouldAutoPopulatePendingEdits()).toBe(false);
    });
});
