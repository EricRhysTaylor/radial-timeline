/*
 * Onboarding's Local model check (Eric, 2026-12-06: every feature may run on a
 * Local model). A model that fails the JSON check still runs the AI steps, with
 * a warning. A server that doesn't answer, a model it hasn't loaded, or a model
 * that can't answer a plain question keeps AI off.
 */
import { describe, expect, it, vi } from 'vitest';
import type RadialTimelinePlugin from '../main';
import type { LocalLlmDiagnosticsReport } from '../ai/localLlm/diagnostics';

const runDiagnostics = vi.fn<() => Promise<LocalLlmDiagnosticsReport>>();
vi.mock('../ai/localLlm/client', () => ({
    getLocalLlmClient: () => ({ runDiagnostics })
}));

import { OnboardingService } from './OnboardingService';

const report = (overrides: Partial<LocalLlmDiagnosticsReport> = {}): LocalLlmDiagnosticsReport => ({
    backend: 'OpenAI-Compatible',
    baseUrl: 'http://127.0.0.1:8091/v1',
    modelId: 'qwen3-4b',
    reachable: { ok: true, message: 'Server responded.' },
    modelAvailable: { ok: true, message: 'Model is available.' },
    basicCompletion: { ok: true, message: 'Basic completion succeeded.' },
    structuredJson: { ok: true, message: 'Structured JSON path succeeded.' },
    ...overrides
});

const service = () => new OnboardingService({
    settings: { enableAiSceneAnalysis: true }
} as unknown as RadialTimelinePlugin); // SAFE: preflight reads only the AI switch

describe('onboarding Local model check', () => {
    it('lets a model that fails the JSON check run, with a warning', async () => {
        runDiagnostics.mockResolvedValueOnce(report({
            structuredJson: { ok: false, message: 'Expected object but got markdown.' }
        }));

        const result = await service().preflight();

        expect(result.ok).toBe(true);
        expect(result.modelId).toBe('qwen3-4b');
        expect(result.warning).toContain('failed the JSON check');
        expect(result.warning).toContain('Structured JSON mode');
    });

    it('runs a model that passes, with no warning', async () => {
        runDiagnostics.mockResolvedValueOnce(report());

        const result = await service().preflight();

        expect(result.ok).toBe(true);
        expect(result.warning).toBeUndefined();
    });

    it('keeps AI off when the server does not answer', async () => {
        runDiagnostics.mockResolvedValueOnce(report({
            reachable: { ok: false, message: 'connect ECONNREFUSED' }
        }));

        const result = await service().preflight();

        expect(result.ok).toBe(false);
        expect(result.reason).toBe('connect ECONNREFUSED');
        expect(result.advice).toBeUndefined();
    });

    it('keeps AI off when the model cannot answer a plain question', async () => {
        runDiagnostics.mockResolvedValueOnce(report({
            basicCompletion: { ok: false, message: 'Empty response.', noAnswer: true },
            structuredJson: { ok: false, message: 'Empty response.' }
        }));

        const result = await service().preflight();

        expect(result.ok).toBe(false);
        expect(result.reason).toBe('Empty response.');
        expect(result.advice).toContain('Set an Answer limit');
    });

    it('gives no Answer limit advice when the test question timed out or was refused', async () => {
        runDiagnostics.mockResolvedValueOnce(report({
            basicCompletion: { ok: false, message: 'Provider request timed out; it was not automatically resubmitted.' },
            structuredJson: { ok: false, message: 'Not tested.' }
        }));

        const result = await service().preflight();

        expect(result.ok).toBe(false);
        expect(result.advice).toBeUndefined();
    });
});
