import type RadialTimelinePlugin from '../../main';
import type { AIRunResult } from '../types';
import { extractTokenUsage } from '../usage/providerUsage';
import { billableOutputTokensFromUsage } from './costComparison';
import type { PreviewTask } from './outputProfile';

/** Call only after the feature has accepted the answer. Persist counts alone. */
export function recordPreview(plugin: RadialTimelinePlugin, task: PreviewTask, result: AIRunResult, units = 0): void {
    if (result.aiStatus !== 'success' || result.servedFromCache || result.provider === 'none'
        || result.provider === 'ollama' || !result.modelResolved || result.retryCount) return;
    const usage = extractTokenUsage(result.provider, result.responseData);
    const outputTokens = billableOutputTokensFromUsage(result.provider, usage ?? undefined);
    if (!usage?.inputTokens || !outputTokens) return;
    void plugin.getOutputProfileStore?.()?.recordPreview?.({
        task, units, provider: result.provider, modelId: result.modelResolved,
        inputTokens: usage.inputTokens, outputTokens, timestamp: Date.now()
    });
}
