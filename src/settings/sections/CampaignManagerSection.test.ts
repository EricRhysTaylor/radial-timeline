import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('campaign Community publishing controls', () => {
    it('keeps consent, status, and the immediate send action in one setting row', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/CampaignManagerSection.ts'), 'utf8');

        expect(source.match(/\.setName\(t\('ui\.campaignManagerSection\.sendToCommunityName'\)\)/g)).toHaveLength(1);
        expect(source.includes(".setName('Community APR')")).toBe(false);
        const row = source.split("setName(t('ui.campaignManagerSection.sendToCommunityName'))")[1].split('new Setting(')[0];
        expect(row).toMatch(/\.addToggle\([\s\S]*\.addButton\([\s\S]*sendNowButton/);
        expect(source.includes('{ status: communityStatus }')).toBe(true);
    });
});
