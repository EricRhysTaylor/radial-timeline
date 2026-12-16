import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');
const rule = (css: string, selector: string): string => {
    const start = css.indexOf(`${selector} {`);
    return start < 0 ? '' : css.slice(start, css.indexOf('}', start) + 1);
};

describe('Settings in a narrow window (390 px leaves about 85 px beside Obsidian’s list)', () => {
    const ui = read('src/styles/rt-ui.css');
    const helpers = read('src/styles/features/settings-helpers.css');

    it('scrolls the tab bar sideways instead of squeezing each tab under its name', () => {
        const bar = rule(ui, '.ert-ui.ert-scope--settings .ert-settings-tab-bar');
        const tab = rule(ui, '.ert-ui.ert-scope--settings .ert-settings-tab');
        expect(bar).toContain('overflow-x: auto;');
        // No tab shrinks below its icon and name; with room, the tabs share the width equally.
        expect(tab).toContain('min-width: max-content;');
        expect(tab).toContain('flex: 1 0 0;');
        expect(tab).not.toContain('min-width: 0;');
    });

    it('keeps the open tab in view when the bar scrolls', () => {
        const source = read('src/settings/SettingsTab.ts');
        const state = source.slice(source.indexOf('private updateRenderedTabState(): void {'), source.indexOf('private async scheduleKeyValidation'));
        expect(state).toContain('bar.scrollWidth > bar.clientWidth');
        expect(state).toContain('bar.scrollLeft');
    });

    it('puts a switch under its words and wraps a panel title row when the settings column is phone narrow', () => {
        const start = helpers.indexOf('@container ert-settings (max-width: 320px)');
        expect(start).toBeGreaterThan(-1);
        const narrow = helpers.slice(start, helpers.indexOf('\n}\n', start));
        expect(narrow).toContain('.setting-item.mod-toggle {\n    grid-template-columns: minmax(0, 1fr);');
        expect(narrow).toContain('.setting-item.mod-toggle .setting-item-info {\n    margin-inline-end: 0;');
        expect(narrow).toContain('.ert-modal-header__bar');
        expect(narrow).toContain('flex-wrap: wrap;');
    });
});

describe('Scene hover notices', () => {
    it('never cuts a notice such as “Can’t be placed · Pluto is not in Planetary time”', () => {
        const scenes = read('src/styles/scenes.css');
        const clamp = scenes.slice(0, scenes.indexOf('-webkit-line-clamp: 2;'));
        const selector = clamp.slice(clamp.lastIndexOf('.ert-scene-details:not(.is-pinned)'));
        expect(selector).toContain('.ert-reference-note');
        expect(selector).not.toContain('.ert-reference-notice-copy');
        expect(scenes).not.toMatch(/ert-reference-notice-copy[^{]*\{[^}]*line-clamp/);
    });
});
