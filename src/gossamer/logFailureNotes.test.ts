import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildGossamerLogFailureNotes } from './logFailureNotes';

describe('Gossamer log failure notes', () => {
    it('a stopped run says the author stopped it and names the model and provider that ran', () => {
        const notes = buildGossamerLogFailureNotes({
            provider: 'anthropic',
            modelId: 'claude-opus-5-5',
            error: 'AI request cancelled: permission was withdrawn or the run was stopped.',
            stoppedByAuthor: true
        });
        expect(notes.errorReason).toBe('Stopped by the author while Claude Opus 5.5 (Anthropic) was running. No scores were saved.');
        expect(notes.suggestedFixes).toBeUndefined();
    });

    it('a failed run suggests checking the provider that ran, never a fixed one', () => {
        const notes = buildGossamerLogFailureNotes({
            provider: 'openai',
            modelId: 'gpt-6.2-sol',
            error: 'Provider request timed out.',
            stoppedByAuthor: false
        });
        expect(notes.errorReason).toBe('Provider request timed out.');
        expect(notes.suggestedFixes).toEqual(['Retry, or check your OpenAI settings in AI settings.']);
    });

    it('the Gossamer log no longer hard-codes Gemini', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/GossamerCommands.ts'), 'utf8');
        expect(source).not.toContain('retryGemini');
    });
});
