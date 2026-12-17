import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from './en';

describe('locale placeholders', () => {
    it('uses the double-brace form t() substitutes; a single-brace {name} would ship literally', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/i18n/locales/en.ts'), 'utf8');
        const singleBrace = source.split('\n').filter(line => /(?<!\{)\{[a-zA-Z]+\}(?!\})/.test(line));
        expect(singleBrace).toEqual([]);
    });
});

/*
 * The book's own clock is its Setting time zone (Eric, 2026-12-16): "Home"
 * read as the computer's time zone. Chronologue's TZ choice is Setting (the
 * book's clock) or Scene (each scene's own clock).
 */
const SETTING_CLOCK_KEYS = [
    'modalSetup.home',
    'ui.generalSection.homeTimeZoneName', 'ui.generalSection.homeTimeZoneDesc', 'ui.generalSection.homeTimeZoneNotSet',
    'ui.generalSection.homeTimeZoneSuggest', 'ui.generalSection.homeTimeZoneUnknown', 'ui.generalSection.metadataTooltip',
    'ui.planetTime.homeIn', 'ui.planetTime.home', 'ui.planetTime.sameTime', 'ui.planetTime.earthClockZone', 'ui.planetTime.earthClockNone',
    'ui.sceneDetails.home', 'ui.sceneDetails.badHomeZone',
    'ui.sceneWhen.sourceHome', 'ui.sceneWhen.isHome', 'ui.sceneWhen.noHome',
    'ui.sceneClock.awayWhen', 'ui.sceneClock.homeDayClock', 'ui.sceneClock.unknownHomeZone',
    'ui.timeLineView.clockSwitchAria', 'ui.timeLineView.clockHome', 'ui.timeLineView.clockHomeAria',
    'ui.timeLineView.clockLocal', 'ui.timeLineView.clockLocalAria',
];

describe('the book’s Setting time zone', () => {
    it('names the TZ choice Setting and Scene', () => {
        expect(en.ui.timeLineView.clockHome).toBe('Setting');
        expect(en.ui.timeLineView.clockLocal).toBe('Scene');
        expect(en.ui.generalSection.homeTimeZoneName).toBe('Setting time zone');
    });

    it('never calls the book’s clock home', () => {
        const value = (key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
        const missing = SETTING_CLOCK_KEYS.filter(key => typeof value(key) !== 'string');
        expect(missing).toEqual([]);
        const home = SETTING_CLOCK_KEYS.filter(key => /\bhome\b/i.test(String(value(key)).replace(/\{\{\s*\w+\s*\}\}/g, ''))).map(key => `${key}: ${String(value(key))}`);
        expect(home).toEqual([]);
    });
});
