/*
 * Chunker cascade tests for buildEvidenceChunkPrompts.
 *
 * Pins the contract that the chunker MUST produce >= 2 chunks for any
 * non-trivial evidence — first via `## ` heading splits, then paragraph
 * splits, then a hard char-bounded chop as last resort. The prior
 * implementation returned 1 chunk (and broke multi-pass preflight) when
 * the corpus lacked `## ` boundaries — this suite catches that regression.
 */

import { describe, it, expect } from 'vitest';
import { InquiryRunnerService } from './InquiryRunnerService';
import { INQUIRY_EVIDENCE_HEADING } from '../promptScaffold';
import { estimateHeuristicInputTokens } from '../../ai/tokens/inputTokenEstimate';

type ChunkPromptPlan = {
    prompts: string[];
    maxChunkTokens: number;
    maxChunkChars: number;
    evidenceChars: number;
    prefixChars: number;
    targetPasses: number | null;
} | null;

interface ChunkOptions {
    maxChunkTokens: number;
    estimatedInputTokens?: number;
    safeInputTokens?: number;
    overheadTokens?: number;
}

function instance(): InquiryRunnerService {
    // The chunker doesn't touch plugin/vault/metadataCache, so undefined
    // stand-ins are fine for the pure-function surface under test.
    return new InquiryRunnerService(
        undefined as never,
        undefined as never,
        undefined as never
    );
}

function callChunker(userPrompt: string, options: ChunkOptions): ChunkPromptPlan {
    const runner = instance() as unknown as {
        buildEvidenceChunkPrompts(p: string, o: ChunkOptions): ChunkPromptPlan;
    };
    return runner.buildEvidenceChunkPrompts(userPrompt, options);
}

const PREFIX = `Instructions: do the thing.\n${INQUIRY_EVIDENCE_HEADING}\n`;

function wrapEvidence(body: string): string {
    return `${PREFIX}${body}`;
}

describe('buildEvidenceChunkPrompts cascade', () => {
    it('splits on `## ` headings when the corpus is structured', () => {
        const body = ['## Scene 1', 'a'.repeat(8000),
            '## Scene 2', 'b'.repeat(8000),
            '## Scene 3', 'c'.repeat(8000)].join('\n\n');
        const plan = callChunker(wrapEvidence(body), { maxChunkTokens: 4000 });
        expect(plan).not.toBeNull();
        expect(plan!.prompts.length).toBeGreaterThanOrEqual(2);
    });

    it('falls back to paragraph splits when there are no `## ` headings', () => {
        // Three "scenes" separated by blank lines but no `## ` markers.
        const body = [
            'a'.repeat(8000),
            'b'.repeat(8000),
            'c'.repeat(8000)
        ].join('\n\n');
        const plan = callChunker(wrapEvidence(body), { maxChunkTokens: 4000 });
        expect(plan).not.toBeNull();
        expect(plan!.prompts.length).toBeGreaterThanOrEqual(2);
    });

    it('hard-chops a single unbroken blob (no headings, no paragraph breaks)', () => {
        // Worst case: one giant paragraph with no markdown structure at all.
        // The chunker must still produce multiple chunks so multi-pass can run.
        const body = 'x'.repeat(40000);
        const plan = callChunker(wrapEvidence(body), { maxChunkTokens: 2000 });
        expect(plan).not.toBeNull();
        expect(plan!.prompts.length).toBeGreaterThanOrEqual(2);
    });

    it('returns null when the prompt lacks the evidence heading', () => {
        // Defensive guard at the top of the chunker — no marker means no
        // evidence to slice and the caller (multi-pass) bails out cleanly.
        const plan = callChunker('Just a prompt, no marker.', { maxChunkTokens: 4000 });
        expect(plan).toBeNull();
    });

    it('preserves the prefix in every produced chunk prompt', () => {
        const body = ['## Scene 1', 'a'.repeat(5000),
            '## Scene 2', 'b'.repeat(5000)].join('\n\n');
        const plan = callChunker(wrapEvidence(body), { maxChunkTokens: 2000 });
        expect(plan).not.toBeNull();
        for (const prompt of plan!.prompts) {
            expect(prompt.startsWith(PREFIX)).toBe(true);
        }
    });
});

describe('buildEvidenceChunkPrompts fits each pass under the safe input budget', () => {
    // A 32k-context Local model with a 16,000-token Answer limit leaves 16,768
    // input tokens (Seth's setup, checked with Qwen3-4B on The Valley of Fear).
    const SAFE_INPUT_TOKENS = 16768;
    const SYSTEM_PROMPT = 'You are an editorial analyst. '.repeat(200);
    const JSON_SCHEMA = { type: 'object', properties: { findings: { type: 'array', items: { type: 'object', properties: { ref_id: { type: 'string' }, headline: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } } } } } };
    // Typeset prose: curly quotes and dashes count as 3 tokens each in the guard.
    const SENTENCE = '“I fear,” said Holmes, “that the matter is one of some delicacy—and of some danger.” ';
    // About as dense as The Valley of Fear: the guard counts ~1.3 tokens for every 4 characters.
    const PROSE = 'Holmes leaned back in his chair and regarded the fire for a long while before he answered me—“Quite so,” said he. ';

    function scene(n: number, sentences: number, text = SENTENCE): string {
        return `## Scene ${n}\n\n${text.repeat(sentences)}End of scene ${n}.`;
    }

    function guardTokens(prompt: string): number {
        return estimateHeuristicInputTokens({ systemPrompt: SYSTEM_PROMPT, userPrompt: prompt, jsonSchema: JSON_SCHEMA });
    }
    // What the run measures before splitting: everything in a pass except the book text.
    const OVERHEAD_TOKENS = guardTokens(PREFIX);

    it('keeps every chunk, counted the way the request guard counts it, at or under the budget', () => {
        // Books of 20 to 80 short scenes: some sizes fill a chunk right up to its limit.
        for (let scenes = 20; scenes <= 80; scenes += 1) {
            const userPrompt = wrapEvidence(Array.from({ length: scenes }, (_, i) => scene(i + 1, 25, PROSE)).join('\n\n'));
            const plan = callChunker(userPrompt, {
                maxChunkTokens: 12000,
                estimatedInputTokens: guardTokens(userPrompt),
                safeInputTokens: SAFE_INPUT_TOKENS,
                overheadTokens: OVERHEAD_TOKENS
            });
            expect(plan).not.toBeNull();
            expect(plan!.prompts.length).toBeGreaterThanOrEqual(2);
            const largest = Math.max(...plan!.prompts.map(guardTokens));
            expect({ scenes, largest }).toEqual({ scenes, largest: Math.min(largest, SAFE_INPUT_TOKENS) });
            const joined = plan!.prompts.join('\n');
            for (let n = 1; n <= scenes; n += 1) expect(joined).toContain(`End of scene ${n}.`);
        }
    });

    it('keeps the end of a paragraph too long for one pass', () => {
        const longParagraph = `${SENTENCE.repeat(900)}The last words of the long paragraph.`;
        const userPrompt = wrapEvidence([scene(1, 10), `## Scene 2\n\n${longParagraph}`, scene(3, 10)].join('\n\n'));
        const plan = callChunker(userPrompt, {
            maxChunkTokens: 12000,
            estimatedInputTokens: guardTokens(userPrompt),
            safeInputTokens: SAFE_INPUT_TOKENS,
            overheadTokens: OVERHEAD_TOKENS
        });
        expect(plan).not.toBeNull();
        for (const prompt of plan!.prompts) {
            expect(guardTokens(prompt)).toBeLessThanOrEqual(SAFE_INPUT_TOKENS);
        }
        expect(plan!.prompts.join('\n')).toContain('The last words of the long paragraph.');
    });

    it('makes no plan when the instructions leave no room for book text', () => {
        // A small context: the instructions alone nearly fill the input budget.
        const userPrompt = wrapEvidence(Array.from({ length: 30 }, (_, i) => scene(i + 1, 25, PROSE)).join('\n\n'));
        const plan = callChunker(userPrompt, {
            maxChunkTokens: 12000,
            estimatedInputTokens: guardTokens(userPrompt),
            safeInputTokens: OVERHEAD_TOKENS + 1000,
            overheadTokens: OVERHEAD_TOKENS
        });
        expect(plan).toBeNull();
    });
});
