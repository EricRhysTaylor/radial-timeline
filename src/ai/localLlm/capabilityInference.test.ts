import { describe, expect, it } from 'vitest';
import { inferLocalLlmCapability, LOCAL_LLM_TIER_FEATURES } from './capabilityInference';
import type { LocalLlmDiagnosticsReport } from './diagnostics';
import { matchLocalModel } from './localModelList';

const buildDiagnostics = (overrides: Partial<LocalLlmDiagnosticsReport> = {}): LocalLlmDiagnosticsReport => ({
    backend: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    modelId: 'mistral-nemo:12b',
    reachable: { ok: true, message: 'Ollama responded with 4 models.' },
    modelAvailable: { ok: true, message: 'Model "mistral-nemo:12b" is available.' },
    basicCompletion: { ok: true, message: 'Basic completion succeeded.' },
    structuredJson: { ok: true, message: 'Structured JSON path succeeded.' },
    ...overrides
});

describe('inferLocalLlmCapability', () => {
    it('takes a listed model\'s tier from the model list instead of the size in its name', () => {
        const listed = matchLocalModel('gpt-oss:20b');
        expect(listed?.tier).toBe(3);
        // By name alone, 20b reads as Tier 4.
        expect(inferLocalLlmCapability({ modelId: 'gpt-oss:20b', listed: null }).tier).toBe(4);
        const assessment = inferLocalLlmCapability({ modelId: 'gpt-oss:20b', listed });
        expect(assessment.tier).toBe(3);
        expect(assessment.explanation).toContain("Radial Timeline's model list");
        expect(assessment.explanation).toContain('Untested by Radial Timeline');
    });

    it('looks the model up in the list when the caller does not, so onboarding and Settings agree', () => {
        expect(inferLocalLlmCapability({ modelId: 'gpt-oss:20b' }).tier).toBe(3);
        expect(inferLocalLlmCapability({ modelId: 'gpt-oss:20b', diagnostics: buildDiagnostics({ modelId: 'gpt-oss:20b' }) }).tier).toBe(3);
    });

    it('names where a tested listed model was tested, before and after a passed check', () => {
        expect(inferLocalLlmCapability({ modelId: 'qwen3-next:80b' }).explanation).toContain(
            'Last tested by Radial Timeline, Jul 2026: Mac Studio M4 Max, 64 GB, MLX 4-bit: manuscript import.'
        );
        const validated = inferLocalLlmCapability({ modelId: 'qwen3-next:80b', diagnostics: buildDiagnostics({ modelId: 'qwen3-next:80b' }) });
        expect(validated.explanation).toContain('Structured JSON validated cleanly');
        expect(validated.explanation).toContain('Last tested by Radial Timeline, Jul 2026');
    });

    it('lets a failed check override the list', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'gemma4:31b',
            listed: matchLocalModel('gemma4:31b'),
            diagnostics: buildDiagnostics({ structuredJson: { ok: false, message: 'bad json' } })
        });
        expect(assessment.tier).toBe(1);
    });

    it('returns tier 0 when backend validation fails', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'llama3.1:8b',
            diagnostics: buildDiagnostics({
                reachable: { ok: false, message: 'connect timeout' }
            })
        });
        expect(assessment.tier).toBe(0);
        expect(assessment.confidence).toBe('validated');
    });

    it('returns tier 1 when structured JSON fails', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'llama3.1:8b',
            diagnostics: buildDiagnostics({
                structuredJson: { ok: false, message: 'Expected object but got markdown.' }
            })
        });
        expect(assessment.tier).toBe(1);
        expect(assessment.featureSupport).toEqual(LOCAL_LLM_TIER_FEATURES[1]);
    });

    it('returns tier 4 for a validated strong local model', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'mistral-nemo:12b',
            contextWindow: 131072,
            maxOutput: 8192,
            diagnostics: buildDiagnostics()
        });
        expect(assessment.tier).toBe(4);
        expect(assessment.featureSupport.inquiry).toBe('yes');
    });

    /*
     * Every feature runs on a Local model, whatever capabilities the author
     * declared in earlier versions (Eric, 2026-12-06). featureSupport is only
     * a guess from the tier, shown in Settings to set expectations.
     */
    it('guesses feature support from the tier alone', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'qwen/qwen3-30b-a3b-2507',
            contextWindow: 131072,
            maxOutput: 8192,
            diagnostics: buildDiagnostics({ modelId: 'qwen/qwen3-30b-a3b-2507' })
        });
        expect(assessment.tier).toBe(4);
        expect(assessment.featureSupport).toEqual(LOCAL_LLM_TIER_FEATURES[4]);
        expect(assessment.explanation).not.toMatch(/blocked|declare/i);
    });

    it('returns a conservative heuristic tier for an unvalidated 8B model', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'llama3.1:8b',
            contextWindow: 32768,
            maxOutput: 4096
        });
        expect(assessment.tier).toBe(3);
        expect(assessment.confidence).toBe('heuristic');
    });

    it('keeps models without clear size hints conservative', () => {
        const assessment = inferLocalLlmCapability({
            modelId: 'local-model',
            contextWindow: 32768,
            maxOutput: 2048
        });
        expect(assessment.tier).toBe(2);
    });
});
