import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { RadialTimelineSettings } from '../types/settings';
import { normalizeCommunityShareSettings } from '../communityShare/communityShareSettings';
import { keepDeskLampsOffFromSwitch } from './deskLampsOff';

const FRIEND = '11111111-2222-4333-8444-555555555555';

/** Settings as 8.11.0 saved them: a shared session, and the Desk Lamps switch as given. */
function savedBy8110(showDeskLamps: boolean | undefined): RadialTimelineSettings {
    const communityShare = normalizeCommunityShareSettings({
        deskLamps: { profileId: 'profile-1', audience: [FRIEND], activeSessionId: 'session-1' }
    });
    return {
        ...DEFAULT_SETTINGS,
        communityShare,
        ...(showDeskLamps === undefined ? {} : { showDeskLamps })
    } as RadialTimelineSettings;
}

describe('Desk Lamps switched off in 8.11.0', () => {
    it('clears the shared session and the remembered friends', () => {
        const settings = savedBy8110(false);
        expect(keepDeskLampsOffFromSwitch(settings)).toBe(true);
        expect(settings.communityShare?.deskLamps).toEqual({ profileId: 'profile-1', audience: [] });
    });

    it('leaves a lamp the author had on', () => {
        for (const value of [true, undefined]) {
            const settings = savedBy8110(value);
            expect(keepDeskLampsOffFromSwitch(settings)).toBe(false);
            expect(settings.communityShare?.deskLamps).toEqual({ profileId: 'profile-1', audience: [FRIEND], activeSessionId: 'session-1' });
        }
    });

    it('runs at load before the old switch is deleted', () => {
        const main = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
        const call = main.indexOf('keepDeskLampsOffFromSwitch(this.settings)');
        const strip = main.indexOf('for (const key of FINISHED_DEPRECATION_KEYS)');
        expect(call).toBeGreaterThan(0);
        expect(call).toBeLessThan(strip);
    });
});
