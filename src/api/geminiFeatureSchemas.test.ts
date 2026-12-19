import { describe, expect, it } from 'vitest';
import { getOnboardingSceneJsonSchema } from '../ai/prompts/onboarding';
import { getTimelineAuditAiResponseSchema, parseAuditAiResponse } from '../timelineAudit/AuditPipeline';
import { sanitizeGeminiSchema } from './geminiApi';

describe('Google feature request schemas', () => {
    it('keeps a clean Date audit possible without an empty Google enum member', () => {
        const original = getTimelineAuditAiResponseSchema();
        const schema = sanitizeGeminiSchema(original);
        expect(schema).toHaveProperty('properties.issueType', { type: 'string' });
        expect(schema).toHaveProperty('properties.confidence.enum', ['high', 'med', 'low']);
        expect(original).toHaveProperty('properties.issueType.enum', expect.arrayContaining(['']));
        expect(parseAuditAiResponse('{"rationale":"Fits","issueType":""}')).toMatchObject({ issueType: undefined });
    });

    it('translates both nullable import fields without mutating the shared schema', () => {
        const original = getOnboardingSceneJsonSchema();
        const schema = sanitizeGeminiSchema(original);
        for (const field of ['when', 'duration']) {
            expect(schema).toHaveProperty(`properties.${field}`, expect.objectContaining({ type: 'string', nullable: true }));
            expect(original).toHaveProperty(`properties.${field}.type`, ['string', 'null']);
        }
    });
});
