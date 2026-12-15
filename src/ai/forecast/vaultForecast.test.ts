import { describe, expect, it } from 'vitest';
import { resolveGossamerProviderCount } from './vaultForecast';

describe('Gossamer card total', () => {
    it('uses the real request count, the one the run checks, even though it is counted locally', () => {
        // The Odyssey: ~152.7k of scenes plus ~10k for the prompt, beats and schema.
        const count = resolveGossamerProviderCount(true, {
            providerExecutionEstimate: { estimatedTokens: 163_900, method: 'heuristic_chars', promptEnvelopeCharsAdded: 0 },
            providerExecutionIsCanonical: true
        });
        expect(count).toEqual({ source: 'local_estimate', tokens: 163_900 });
    });

    it('leaves the stand-in out, so the card sums its own lines before the book has beats', () => {
        const count = resolveGossamerProviderCount(true, {
            providerExecutionEstimate: { estimatedTokens: 155_000, method: 'heuristic_chars', promptEnvelopeCharsAdded: 8_000 },
            providerExecutionIsCanonical: false
        });
        expect(count).toEqual({ source: 'unavailable' });
    });

    it('has no total without an engine', () => {
        const count = resolveGossamerProviderCount(false, {
            providerExecutionEstimate: { estimatedTokens: 163_900, method: 'heuristic_chars', promptEnvelopeCharsAdded: 0 },
            providerExecutionIsCanonical: true
        });
        expect(count).toEqual({ source: 'unavailable' });
    });
});
