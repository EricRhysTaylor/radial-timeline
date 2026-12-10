import { describe, expect, it } from 'vitest';
import { foldAfterLocalLlmCheck, isLocalLlmAdvancedOpen, localLlmAdvancedLimits, type LocalLlmAdvancedFold } from './localLlmAdvanced';

// From the 8.9.0 release review (docs/releases/checked-8.9.0.md): the folded summary showed the typed Answer limit
// even when the server is sent less, and a second failed check could leave Advanced folded.
describe('Local LLM Advanced card', () => {
    const folded: LocalLlmAdvancedFold = { expanded: null, checksFailed: false, failedCheckAt: null };

    it('opens on a failed check, and again on the next failed check after the author folds it', () => {
        let fold = foldAfterLocalLlmCheck(folded, true, '2026-12-09T10:00:00.000Z');
        expect(isLocalLlmAdvancedOpen(fold)).toBe(true);
        fold = { ...fold, expanded: false }; // The author folds it.
        // Other redraws of the same result leave it folded.
        fold = foldAfterLocalLlmCheck(fold, true, '2026-12-09T10:00:00.000Z');
        expect(isLocalLlmAdvancedOpen(fold)).toBe(false);
        // The author runs the checks again, and they fail again.
        fold = foldAfterLocalLlmCheck(fold, true, '2026-12-09T10:05:00.000Z');
        expect(isLocalLlmAdvancedOpen(fold)).toBe(true);
    });

    it('keeps the author\'s click after a pass, and folds on a pass when they never clicked', () => {
        const failed = foldAfterLocalLlmCheck(folded, true, '2026-12-09T10:00:00.000Z');
        expect(isLocalLlmAdvancedOpen(foldAfterLocalLlmCheck(failed, false, '2026-12-09T10:05:00.000Z'))).toBe(false);
        const pinned = { ...failed, expanded: true };
        expect(isLocalLlmAdvancedOpen(foldAfterLocalLlmCheck(pinned, false, '2026-12-09T10:05:00.000Z'))).toBe(true);
        expect(isLocalLlmAdvancedOpen(foldAfterLocalLlmCheck(folded, false, null))).toBe(false);
    });

    it('keeps a card the author opened open through failures and the pass that follows', () => {
        let fold: LocalLlmAdvancedFold = { ...folded, expanded: true };
        fold = foldAfterLocalLlmCheck(fold, true, '2026-12-09T10:00:00.000Z');
        fold = foldAfterLocalLlmCheck(fold, true, '2026-12-09T10:05:00.000Z');
        fold = foldAfterLocalLlmCheck(fold, false, '2026-12-09T10:10:00.000Z');
        expect(isLocalLlmAdvancedOpen(fold)).toBe(true);
    });

    it('does not reopen a folded card for a server that is still not found, with no check run since', () => {
        let fold = foldAfterLocalLlmCheck(folded, true, null);
        fold = foldAfterLocalLlmCheck({ ...fold, expanded: false }, true, null);
        expect(isLocalLlmAdvancedOpen(fold)).toBe(false);
    });

    it('shows the answer limit the server is sent: at most half the context window', () => {
        expect(localLlmAdvancedLimits({ contextWindow: 32_000, maxOutput: 4_000 })).toEqual({ context: 32_000, answer: 4_000 });
        // 64,000 typed with a 32,000 context window: each answer gets 16,000.
        expect(localLlmAdvancedLimits({ contextWindow: 32_000, maxOutput: 64_000 })).toEqual({ context: 32_000, answer: 16_000 });
    });
});
