import type { RadialTimelineSettings } from '../types/settings';

/**
 * 8.11.0 had a Desk Lamps switch; 9.0.0 has none: the lamps follow the
 * Community connection (Eric, 2026-12-14). An author who had the switch off
 * never meant to share. So the session lamp and the friends remembered for it
 * are cleared once, before the old key is deleted: no session reopens lit, and
 * Begin Session pre-ticks nobody. loadSettings runs this before it strips
 * `showDeskLamps`, so it runs only on the first load after the update.
 *
 * Returns true when settings changed and should be saved.
 */
export function keepDeskLampsOffFromSwitch(settings: RadialTimelineSettings): boolean {
    const legacy = settings as RadialTimelineSettings & { showDeskLamps?: unknown };
    if (legacy.showDeskLamps !== false) return false;
    const share = settings.communityShare;
    const record = share?.deskLamps;
    if (!share || !record) return false;
    const audience: unknown = record.audience;
    if (Array.isArray(audience) && audience.length === 0 && record.activeSessionId === undefined) return false;
    settings.communityShare = { ...share, deskLamps: { profileId: record.profileId, audience: [] } };
    return true;
}
