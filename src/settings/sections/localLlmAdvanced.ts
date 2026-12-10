import { resolveLocalOutputTokens } from '../../ai/caps/computeCaps';
import type { ModelInfo } from '../../ai/types';

/**
 * The Local LLM Advanced card's fold. `expanded` is the author's own click (null: open only while the checks fail);
 * `failedCheckAt` is when the failed check it last opened for finished.
 */
export interface LocalLlmAdvancedFold {
    expanded: boolean | null;
    checksFailed: boolean;
    failedCheckAt: string | null;
}

export const isLocalLlmAdvancedOpen = (fold: LocalLlmAdvancedFold): boolean => fold.expanded ?? fold.checksFailed;

/**
 * After a finished check. A failure opens Advanced, because its settings fix most failures. Each new failed check
 * opens it again, even after the author folded it on an earlier failure; a card the author opened stays open. A pass
 * leaves the author's click as it was. A server that is still not found, with no check run since, is the same failure:
 * it doesn't reopen a card the author folded.
 */
export function foldAfterLocalLlmCheck(fold: LocalLlmAdvancedFold, failed: boolean, checkedAt: string | null): LocalLlmAdvancedFold {
    const newFailure = failed && (!fold.checksFailed || checkedAt !== fold.failedCheckAt);
    return { expanded: newFailure && fold.expanded === false ? null : fold.expanded, checksFailed: failed, failedCheckAt: failed ? checkedAt : null };
}

/**
 * The folded summary's numbers: the context window, and the answer limit the server is really sent. Prompt and answer
 * share the context window, so a typed Answer limit above half of it is sent as half.
 */
export function localLlmAdvancedLimits(model: Pick<ModelInfo, 'contextWindow' | 'maxOutput'>): { context: number; answer: number } {
    return { context: model.contextWindow, answer: resolveLocalOutputTokens(model) };
}
