/*
 * Stops a scene-by-scene AI run that can only keep failing.
 *
 * A wrong key, a spent account or a spending cap fails every remaining scene
 * the same way, so the run ends at the first one. Any other failure three
 * scenes in a row ends it too, so a broken setup never walks a whole
 * manuscript. A success starts the count again.
 */
import { Notice } from 'obsidian';
import { classifyProviderError } from '../../api/providerErrors';
import { t } from '../../i18n';

export const MAX_CONSECUTIVE_BATCH_FAILURES = 3;

export type BatchStopReason = 'auth' | 'spend_cap' | 'quota_exceeded' | 'repeated_failures';

/** A run that stopped itself: why, and the words the author was shown. */
export interface BatchStop {
    reason: BatchStopReason;
    message: string;
}

/** What the author is told when a run stops itself. */
export function describeBatchStop(reason: BatchStopReason): string {
    return t(`notices.aiBatchStopped.${reason}`);
}

/** Tells the author the run stopped itself, and why. Returns the message shown. */
export function announceBatchStop(reason: BatchStopReason): string {
    const message = describeBatchStop(reason);
    new Notice(message);
    return message;
}

export interface BatchFailure {
    aiStatus?: string;
    aiReason?: string;
}

/** A failed AI call turned into an error, keeping why it failed. */
export class AiCallFailedError extends Error {
    constructor(message: string, readonly failure: BatchFailure) {
        super(message);
        this.name = 'AiCallFailedError';
    }
}

/** A failure from a thrown error, classified the way provider replies are. */
export function batchFailureFromError(error: unknown): BatchFailure {
    if (error instanceof AiCallFailedError) return error.failure;
    return classifyProviderError(error);
}

export function terminalReason(failure: BatchFailure): BatchStopReason | null {
    if (failure.aiStatus === 'auth') return 'auth';
    if (failure.aiReason === 'spend_cap') return 'spend_cap';
    if (failure.aiReason === 'quota_exceeded') return 'quota_exceeded';
    return null;
}

export class AiBatchGuard {
    private consecutiveFailures = 0;

    recordSuccess(): void {
        this.consecutiveFailures = 0;
    }

    /** Returns why the run must stop now, or null to go on to the next scene. */
    recordFailure(failure: BatchFailure): BatchStopReason | null {
        const terminal = terminalReason(failure);
        if (terminal) return terminal;
        this.consecutiveFailures += 1;
        return this.consecutiveFailures >= MAX_CONSECUTIVE_BATCH_FAILURES ? 'repeated_failures' : null;
    }
}
