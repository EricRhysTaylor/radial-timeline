import { expect, it } from 'vitest';
import { beginTokenReport, clearTokenReport, previewTokenReport } from './tokenReport';

it('matches Ollama answer limit reporting even without a choices array', () => {
    const owner = {};
    beginTokenReport(owner, 4000, 100, 3000, 500)('ollama', 'phi3', 500, { done_reason: 'length' }, false);
    expect(JSON.parse(previewTokenReport(owner)!).attempts[0].outcome).toBe('output limit');
});

it.each([
    ['/models/llama.cpp/gemma-3-4b.gguf', 'gemma'],
    ['C:\\llama.cpp\\models\\phi4.gguf', 'phi'],
    ['local/Qwen3.gguf/model-00001-of-00002.safetensors', 'qwen'],
    ['llama.cpp/unknown.gguf', 'other'],
    ['phind-codellama', 'llama'], ['phi3', 'phi'], ['phind', 'other'], ['dolphin3', 'other'], ['dolphin-mixtral', 'other'], ['local/Phi-4', 'phi'], ['Qwen3', 'qwen']])(
    'matches the family at a word boundary for %s', (name, family) => {
        const owner = {};
        beginTokenReport(owner, 4000, 100, 3000, 500)('ollama', name, 500, {}, true);
        expect(JSON.parse(previewTokenReport(owner)!).attempts[0].family).toBe(family);
    });

it('keeps only fixed facts, separates retries, and distinguishes missing from zero', () => {
    const owner = {};
    const record = beginTokenReport(owner, 32768, 16377, 16384, 16384);
    expect(previewTokenReport(owner)).toBeUndefined();
    record('openaiCompatible', '/private/Qwen3-4B.gguf', 16384, {
        choices: [{ finish_reason: 'length', message: { content: 'private' } }],
        usage: { prompt_tokens: 24396, completion_tokens: 0, prompt_tokens_details: { cached_tokens: 20 },
            completion_tokens_details: { reasoning_tokens: 0 }, other: 'private' }
    }, false, 'private');
    record('ollama', 'private', 4096, { usage: { prompt_tokens: 'private', completion_tokens: -1 } }, false, 'context length exceeded for private');
    const text = previewTokenReport(owner)!;
    expect(text).not.toContain('private');
    expect(JSON.parse(text)).toMatchObject({ estimatedInput: 16377, attempts: [
        { family: 'qwen', reportedInput: 24396, reportedOutput: 0, outcome: 'output limit', cachedInput: 20, reasoningOutput: 0 },
        { family: 'other', reportedInput: null, reportedOutput: null, outcome: 'context error' }
    ] });
    expect(previewTokenReport({})).toBeUndefined();
    clearTokenReport(owner);
    expect(previewTokenReport(owner)).toBeUndefined();
});

it('shows the local stop without pretending the server measured that request', () => {
    const owner = {};
    beginTokenReport(owner, 32000, 17001, 17000, 4000);
    expect(JSON.parse(previewTokenReport(owner)!)).toMatchObject({ blockedBeforeSend: true, attempts: [] });
});

it('never mixes concurrent calls or copies raw error keys or finish reasons', () => {
    const owner = {};
    const a = beginTokenReport(owner, 8192, 2200, 4000, 400);
    const b = beginTokenReport(owner, 8192, 3000, 4000, 400);
    b('lmStudio', 'not-a-real-model', 400, { choices: [{ finish_reason: 'private data' }] }, false, 'https://private');
    expect(previewTokenReport(owner)).not.toContain('private');
    a('ollama', 'model', 400, null, true);
    expect(JSON.parse(previewTokenReport(owner)!)).toMatchObject({ estimatedInput: 2200, attempts: [{ reportedInput: null, outcome: 'response received' }] });
});

it('keeps the measured generation separate from a streamed search with no usage', () => {
    const owner = {};
    beginTokenReport(owner, 8192, 100, 2000, 500)('ollama', 'qwen', 500, { usage: { prompt_tokens: 140 } }, true);
    const measured = previewTokenReport(owner);
    beginTokenReport(owner, null, 120, 2000, 200, 'search')('ollama', 'qwen', 200, { clientCompletedJson: true }, true);
    expect(JSON.parse(previewTokenReport(owner, 'search')!).attempts[0].reportedInput).toBeNull();
    expect(previewTokenReport(owner)).toBe(measured);
    clearTokenReport(owner, 'search');
    expect(previewTokenReport(owner, 'search')).toBeUndefined();
    expect(previewTokenReport(owner)).toBe(measured);
});
