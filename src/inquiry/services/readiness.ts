import type { InquiryRunProgressEvent } from '../runner/types';
import type { PassPlanResult } from '../types';

export type InquiryReadinessState = 'ready' | 'large' | 'blocked';
export type InquiryPressureTone = 'normal' | 'amber' | 'red';
export type InquiryReadinessCause =
    | 'ok'
    | 'multi_pass_expected'
    | 'capability_floor'
    | 'missing_key';

export interface EvaluateInquiryReadinessInput {
    hasEligibleModel: boolean;
    hasCredential: boolean;
    estimatedInputTokens: number;
    safeInputBudget: number;
    estimateUncertaintyTokens?: number;
}

export interface InquiryReadinessResult {
    state: InquiryReadinessState;
    cause: InquiryReadinessCause;
    pressureRatio: number;
    pressureTone: InquiryPressureTone;
    exceedsBudget: boolean;
    materiallyExceedsBudget: boolean;
}

function toPressureTone(ratio: number): InquiryPressureTone {
    if (!Number.isFinite(ratio) || ratio >= 0.9) return 'red';
    if (ratio >= 0.7) return 'amber';
    return 'normal';
}

export function evaluateInquiryReadiness(input: EvaluateInquiryReadinessInput): InquiryReadinessResult {
    const safeInputBudget = Number.isFinite(input.safeInputBudget) ? Math.max(0, input.safeInputBudget) : 0;
    const estimatedInputTokens = Number.isFinite(input.estimatedInputTokens) ? Math.max(0, input.estimatedInputTokens) : 0;
    const uncertaintyTokens = Number.isFinite(input.estimateUncertaintyTokens)
        ? Math.max(0, Math.floor(input.estimateUncertaintyTokens as number))
        : 0;
    const pressureRatio = safeInputBudget > 0 ? (estimatedInputTokens / safeInputBudget) : Number.POSITIVE_INFINITY;
    const exceedsBudget = safeInputBudget > 0 ? estimatedInputTokens > safeInputBudget : true;
    const materiallyExceedsBudget = safeInputBudget > 0
        ? estimatedInputTokens > (safeInputBudget + uncertaintyTokens)
        : true;

    if (!input.hasCredential) {
        return {
            state: 'blocked',
            cause: 'missing_key',
            pressureRatio,
            pressureTone: toPressureTone(pressureRatio),
            exceedsBudget,
            materiallyExceedsBudget
        };
    }

    if (!input.hasEligibleModel || safeInputBudget <= 0) {
        return {
            state: 'blocked',
            cause: 'capability_floor',
            pressureRatio,
            pressureTone: toPressureTone(pressureRatio),
            exceedsBudget,
            materiallyExceedsBudget
        };
    }

    if (exceedsBudget) {
        return {
            state: 'large',
            cause: 'multi_pass_expected',
            pressureRatio,
            pressureTone: toPressureTone(pressureRatio),
            exceedsBudget,
            materiallyExceedsBudget
        };
    }

    return {
        state: 'ready',
        cause: 'ok',
        pressureRatio,
        pressureTone: toPressureTone(pressureRatio),
        exceedsBudget,
        materiallyExceedsBudget
    };
}

/** Show individual passes where they fit. For long runs, group adjacent passes. */
export function buildPassSegments(
    plan: PassPlanResult | null,
    progress: InquiryRunProgressEvent | null
): Array<'queued' | 'active' | 'complete'> {
    const count = progress?.totalPasses ?? plan?.displayPassCount ?? 0;
    if (!Number.isSafeInteger(count) || count < (progress ? 1 : 2)) return [];
    const visibleCount = Math.min(count, 48);
    const activePass = progress ? progress.currentPass - 1 : -1;
    return Array.from({ length: visibleCount }, (_, index) => {
        const end = Math.floor((index + 1) * count / visibleCount);
        if (progress?.phase === 'finalizing' || end <= activePass) return 'complete';
        const start = Math.floor(index * count / visibleCount);
        return activePass >= start ? 'active' : 'queued';
    });
}
