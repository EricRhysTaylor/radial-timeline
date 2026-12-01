import { describe, expect, it } from 'vitest';
import { judgeAbsentSettings } from './missingSettingsGuard';

const adapterWith = (folders: string[]) => ({ exists: async (path: string) => folders.includes(path) });

describe('what a missing data.json means', () => {
    it('a vault with the Radial Timeline folder has used the plugin: its settings are missing', async () => {
        expect(await judgeAbsentSettings(adapterWith(['Radial Timeline']))).toBe('missing_from_used_vault');
    });

    it('a vault without it is a fresh install', async () => {
        expect(await judgeAbsentSettings(adapterWith(['Book 1']))).toBe('fresh_install');
    });
});
