import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { isModelCertifiedFor } from './certifiedFeatures';

describe('feature certification results', () => {
    it('the bundled module matches docs/audits/feature-certification (run npm run certify:sync if not)', () => {
        const script = resolve(process.cwd(), 'scripts', 'sync-feature-certification.mjs');
        expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).not.toThrow();
    });

    it('reads Haiku 5.5 from its October report: Pulse, Gossamer and Inquiry, not Summary', () => {
        const haiku = { provider: 'anthropic' as const, id: 'claude-haiku-5-5' };
        expect(isModelCertifiedFor(haiku, 'PulseAnalysis')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'Gossamer')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'InquiryMode')).toBe(true);
        expect(isModelCertifiedFor(haiku, 'SummaryRefresh')).toBe(false);
    });

    it('nothing is certified for a feature the certification does not run, or with no feature named', () => {
        const opus = { provider: 'anthropic' as const, id: 'claude-opus-5-5' };
        expect(isModelCertifiedFor(opus, 'RuntimeAI')).toBe(false);
        expect(isModelCertifiedFor(opus, 'TimelineAuditAI')).toBe(false);
        expect(isModelCertifiedFor(opus, undefined)).toBe(false);
        expect(isModelCertifiedFor({ provider: 'anthropic', id: 'not-a-model' }, 'Gossamer')).toBe(false);
    });
});
