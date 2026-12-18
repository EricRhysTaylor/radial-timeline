import { AiBatchGuard, type BatchFailure } from '../ai/runtime/batchGuard';
import type RadialTimelinePlugin from '../main';

/** Linking failures are independent of successful analysis calls between scenes. */
export class PassageBatch {
    private readonly guard = new AiBatchGuard();
    textOnly = false;

    recordFailure(failure: BatchFailure): void {
        if (this.guard.recordFailure(failure)) this.textOnly = true;
    }

    recordSuccess(): void {
        this.guard.recordSuccess();
    }
}

// Shared by the analysis window and stand-alone AI linking. Automatic linking
// belongs to its analysis run. Offline text search needs no AI permission.
const active = new WeakSet<RadialTimelinePlugin>();
const permissions = new WeakMap<RadialTimelinePlugin, AbortController>();

export function pulsePermission(plugin: RadialTimelinePlugin): AbortSignal {
    let permission = permissions.get(plugin);
    if (!permission) {
        permission = new AbortController();
        permissions.set(plugin, permission);
    }
    return permission.signal;
}

/** Re-enabling AI can only authorize a new start, even during a provider wait. */
export function revokePulsePermission(plugin: RadialTimelinePlugin): void {
    permissions.get(plugin)?.abort();
    permissions.delete(plugin);
    plugin.activeBeatsModal?.abort();
}

export function reservePulseRun(plugin: RadialTimelinePlugin): (() => void) | undefined {
    if (plugin.activeBeatsModal?.isProcessing || active.has(plugin)) return;
    active.add(plugin);
    return () => { active.delete(plugin); };
}
