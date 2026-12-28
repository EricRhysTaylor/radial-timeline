/** A report lives only for the current plugin instance. No text from either side of a request is retained. */
import { stoppedAtAnswerLimit } from './structuredJson';
import type { AIRunPreparedEstimate, LocalLlmBackendId } from '../types';

function count(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function field(data: unknown, key: string): unknown {
    return data && typeof data === 'object' && key in data ? Reflect.get(data, key) : undefined;
}

function family(id: string): string {
    // Server paths and registry namespaces can name a different model family.
    const parts = id.split(/[\\/]/);
    const leaf = parts.at(-1) ?? '';
    const parent = parts.at(-2) ?? '';
    const model = /^model-\d+-of-\d+\.safetensors$/i.test(leaf) && /\.(gguf|safetensors)$/i.test(parent)
        ? parent : leaf;
    if (/(?:^|[^a-z])codellama(?![a-z])/i.test(model)) return 'llama';
    return ['qwen', 'llama', 'mistral', 'gemma', 'deepseek', 'phi', 'gpt-oss'].find(name => new RegExp(`(?:^|[^a-z])${name}(?![a-z])`, 'i').test(model)) ?? 'other';
}

function measure(backend: LocalLlmBackendId, model: string, reply: number | undefined,
    data: unknown, success: boolean, error?: string) {
    const usage = field(data, 'usage');
    const prompt = count(field(usage, 'prompt_tokens')) ?? count(field(usage, 'input_tokens'));
    const completion = count(field(usage, 'completion_tokens')) ?? count(field(usage, 'output_tokens'));
    const contextError = /context[_ ](?:length|window|size)|too many (?:input )?tokens|exceeds? .*token limit/i.test(error ?? '');
    return {
        backend: backend === 'ollama' || backend === 'lmStudio' || backend === 'openaiCompatible' ? backend : 'other',
        family: family(model),
        reservedOutput: count(reply),
        reportedInput: prompt,
        reportedOutput: completion,
        cachedInput: count(field(field(usage, 'prompt_tokens_details'), 'cached_tokens')),
        reasoningOutput: count(field(field(usage, 'completion_tokens_details'), 'reasoning_tokens')),
        outcome: stoppedAtAnswerLimit(data) ? 'output limit' : success ? 'response received' : contextError ? 'context error' : 'request failed'
    };
}

interface TokenReport {
    contextWindow: number | null;
    estimatedInput: number | null;
    inputCeiling: number | null;
    plannedOutput: number | null;
    blockedBeforeSend: boolean;
    attempts: (ReturnType<typeof measure> & { inputDifference: number | null })[];
}

type Source = 'generation' | 'search';
const reports = {
    generation: new WeakMap<object, TokenReport>(),
    search: new WeakMap<object, TokenReport>()
};

/** Feature guards can reject a prepared request before it reaches AIClient.run. */
export function beginGenerationReport(owner: object, estimate: AIRunPreparedEstimate) {
    if (estimate.provider !== 'ollama') return undefined;
    return beginTokenReport(owner, estimate.model.contextWindow, estimate.tokenEstimateInput,
        estimate.effectiveInputCeiling, estimate.maxOutputTokens);
}

export function beginTokenReport(owner: object, context: number | null, estimate: number, ceiling: number, reply: number, source: Source = 'generation') {
    const report: TokenReport = {
        contextWindow: count(context), estimatedInput: count(estimate), inputCeiling: count(ceiling),
        plannedOutput: count(reply), blockedBeforeSend: estimate > ceiling, attempts: []
    };
    if (report.blockedBeforeSend) reports[source].set(owner, report);
    return (...args: Parameters<typeof measure>): void => {
        const attempt = measure(...args);
        const inputDifference = attempt.reportedInput === null || report.estimatedInput === null
            ? null : attempt.reportedInput - report.estimatedInput;
        report.attempts.push({ ...attempt, inputDifference });
        reports[source].set(owner, report);
    };
}

export function previewTokenReport(owner: object, source: Source = 'generation'): string | undefined {
    const report = reports[source].get(owner);
    return report && JSON.stringify(report, null, 2);
}

export function clearTokenReport(owner: object, source: Source = 'generation'): void {
    reports[source].delete(owner);
}
