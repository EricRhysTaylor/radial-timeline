import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { isModelCertifiedFor } from './certifiedFeatures';

describe('feature certification results', () => {
    it('the bundled module matches docs/audits/feature-certification (run npm run certify:sync if not)', () => {
        const script = resolve(process.cwd(), 'scripts', 'sync-feature-certification.mjs');
        expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).not.toThrow();
    });

    it('retains the earlier Haiku passes and adds Summary refresh and Runtime', () => {
        const haiku = { provider: 'anthropic' as const, id: 'claude-haiku-5-5' };
        expect(isModelCertifiedFor(haiku, 'PulseAnalysis')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'Gossamer')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'InquiryMode')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'SummaryRefresh')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'RuntimeAI')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'UncertifiedFeature')).toBe(false);
    });

    it('certifies the complete import for the tested Haiku model only', () => {
        expect(isModelCertifiedFor({ provider: 'anthropic', id: 'claude-haiku-5-5' }, 'Onboarding')).toBe(true);
        expect(isModelCertifiedFor({ provider: 'anthropic', id: 'claude-sonnet-5-5' }, 'Onboarding')).toBe(false);
    });

    it('certifies the Date audit scan only for the exact provider and model tested', () => {
        expect(isModelCertifiedFor({ provider: 'anthropic', id: 'claude-haiku-5-5' }, 'TimelineAuditAI')).toBe(true);
        expect(isModelCertifiedFor({ provider: 'openai', id: 'claude-haiku-5-5' }, 'TimelineAuditAI')).toBe(false);
    });

    it('models without a matching feature pass get no exception', () => {
        const opus = { provider: 'anthropic' as const, id: 'claude-opus-5-5' };
        expect(isModelCertifiedFor(opus, 'RuntimeAI')).toBe(false);
        expect(isModelCertifiedFor(opus, 'TimelineAuditAI')).toBe(false);
        expect(isModelCertifiedFor(opus, undefined)).toBe(false);
        expect(isModelCertifiedFor({ provider: 'anthropic', id: 'not-a-model' }, 'Gossamer')).toBe(false);
    });
});
