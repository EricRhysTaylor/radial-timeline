import { describe, expect, it } from 'vitest';
import { AiBatchGuard, MAX_CONSECUTIVE_BATCH_FAILURES, batchFailureFromError, describeBatchStop } from './batchGuard';

describe('A scene-by-scene AI run stops when it can only keep failing', () => {
    it('stops at the first scene a wrong key, spending cap or empty account fails', () => {
        expect(new AiBatchGuard().recordFailure({ aiStatus: 'auth' })).toBe('auth');
        expect(new AiBatchGuard().recordFailure({ aiStatus: 'rejected', aiReason: 'spend_cap' })).toBe('spend_cap');
        expect(new AiBatchGuard().recordFailure({ aiStatus: 'rejected', aiReason: 'quota_exceeded' })).toBe('quota_exceeded');
    });

    it('stops after three other failures in a row, and a success starts the count again', () => {
        const guard = new AiBatchGuard();
        const timeout = { aiStatus: 'timeout' };
        expect(guard.recordFailure(timeout)).toBeNull();
        expect(guard.recordFailure(timeout)).toBeNull();
        guard.recordSuccess();
        expect(guard.recordFailure(timeout)).toBeNull();
        expect(guard.recordFailure({ aiStatus: 'rejected', aiReason: 'invalid_response' })).toBeNull();
        expect(guard.recordFailure(timeout)).toBe('repeated_failures');
        expect(MAX_CONSECUTIVE_BATCH_FAILURES).toBe(3);
    });

    it('reads a thrown provider error the same way', () => {
        expect(new AiBatchGuard().recordFailure(batchFailureFromError({ status: 401, error: 'invalid x-api-key' }))).toBe('auth');
    });

    it('tells the author why and that no more scenes were sent', () => {
        for (const reason of ['auth', 'spend_cap', 'quota_exceeded', 'repeated_failures'] as const) {
            expect(describeBatchStop(reason)).toContain('No more scenes were sent.');
        }
    });
});
