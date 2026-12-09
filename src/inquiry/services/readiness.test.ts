import { describe, expect, it } from 'vitest';
import { buildPassSegments, evaluateInquiryReadiness } from './readiness';

describe('readiness', () => {
    it('returns ready when within safe budget', () => {
        const state = evaluateInquiryReadiness({
            hasEligibleModel: true,
            hasCredential: true,
            estimatedInputTokens: 40000,
            safeInputBudget: 100000
        });
        expect(state.state).toBe('ready');
        expect(state.cause).toBe('ok');
        expect(state.pressureTone).toBe('normal');
    });

    it('returns large when automatic multi-pass can absorb over-budget input', () => {
        const state = evaluateInquiryReadiness({
            hasEligibleModel: true,
            hasCredential: true,
            estimatedInputTokens: 120000,
            safeInputBudget: 100000
        });
        expect(state.state).toBe('large');
        expect(state.cause).toBe('multi_pass_expected');
        expect(state.pressureTone).toBe('red');
    });

    it('returns ready when corpus fits in budget', () => {
        const state = evaluateInquiryReadiness({
            hasEligibleModel: true,
            hasCredential: true,
            estimatedInputTokens: 40000,
            safeInputBudget: 100000
        });
        expect(state.state).toBe('ready');
        expect(state.cause).toBe('ok');
    });

    it('returns blocked when capability floor is not met', () => {
        const state = evaluateInquiryReadiness({
            hasEligibleModel: false,
            hasCredential: true,
            estimatedInputTokens: 20000,
            safeInputBudget: 100000
        });
        expect(state.state).toBe('blocked');
        expect(state.cause).toBe('capability_floor');
    });

    it('returns blocked when key is missing', () => {
        const state = evaluateInquiryReadiness({
            hasEligibleModel: true,
            hasCredential: false,
            estimatedInputTokens: 20000,
            safeInputBudget: 100000
        });
        expect(state.state).toBe('blocked');
        expect(state.cause).toBe('missing_key');
    });

    const plan = {
        displayPassCount: 13,
        estimatedPassCount: 13,
        multiPassExpected: true,
        recentExactPassCount: null,
        multiPassTriggerReason: null
    };

    it('shows estimated passes as queued and leaves a single idle pass unsegmented', () => {
        expect(buildPassSegments(plan, null)).toEqual(Array(13).fill('queued'));
        expect(buildPassSegments({ ...plan, displayPassCount: 1 }, null)).toEqual([]);
    });

    it('uses confirmed progress rather than the idle estimate', () => {
        expect(buildPassSegments(plan, { phase: 'one_pass', currentPass: 1, totalPasses: 1 })).toEqual(['active']);
        expect(buildPassSegments(plan, { phase: 'chunk', currentPass: 2, totalPasses: 3 }))
            .toEqual(['complete', 'active', 'queued']);
        expect(buildPassSegments(plan, { phase: 'finalizing', currentPass: 3, totalPasses: 3 }))
            .toEqual(['complete', 'complete', 'complete']);
    });

    it('groups an unusually long run while keeping one active position', () => {
        const segments = buildPassSegments(plan, { phase: 'chunk', currentPass: 61, totalPasses: 120 });
        expect(segments).toHaveLength(48);
        expect(segments.slice(0, 24).every(state => state === 'complete')).toBe(true);
        expect(segments[24]).toBe('active');
        expect(segments.slice(25).every(state => state === 'queued')).toBe(true);
    });
});
