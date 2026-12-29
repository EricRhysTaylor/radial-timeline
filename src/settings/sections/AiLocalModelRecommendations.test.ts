/**
 * Settings → AI → Local LLM → Recommended models: the Developer country chips, Select all and
 * Select none, the copy pills and the tested label. Runs the real panel against the bundled model
 * list; only Obsidian's widgets are faked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    return { ...await original<typeof import('../../../tests/mocks/obsidian')>(), Setting: dom.FakeSetting, Notice: dom.FakeNotice };
});
// The header's chevron label needs a real document; the panel's other parts don't. Hover help
// keeps its spoken name in aria-label, as the real one does.
vi.mock('../../utils/domTooltip', () => ({
    withAccessibleLabel: <T>(el: T): T => el,
    withTooltip: <T extends { setAttribute(name: string, value: string): void }>(el: T, text: string): T => {
        el.setAttribute('aria-label', text);
        return el;
    }
}));

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Component } from 'obsidian';
import { FakeElement, notices, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { listDeveloperCountries, UNKNOWN_COUNTRY } from '../../ai/localLlm/localModelList';
import type { LocalLlmSettings } from '../../ai/types';
import { createLocalModelRecommendations } from './AiLocalModelRecommendations';
import { FLAG_COUNTRY_CODES } from './AiCountryFlags';

function harness() {
    const container = new FakeElement();
    const settings = { hiddenDeveloperCountries: [] as string[], memoryTierGB: 64 } as unknown as LocalLlmSettings;
    const saves: string[][] = [];
    const scope = new Component();
    scope.load();
    // eslint-disable-next-line prefer-const -- SAFE: onFilterChange redraws the panel this assignment creates
    let panel: ReturnType<typeof createLocalModelRecommendations>;
    panel = createLocalModelRecommendations({
        container: container as unknown as HTMLElement,
        scope,
        getSettings: () => settings,
        saveSettings: async (patch) => {
            settings.hiddenDeveloperCountries = patch.hiddenDeveloperCountries;
            settings.memoryTierGB = patch.memoryTierGB;
            saves.push([...patch.hiddenDeveloperCountries]);
        },
        getInstalledModelIds: () => [],
        onFilterChange: () => panel.render()
    });
    panel.render();
    const chips = () => container.find('ert-ai-local-models-country');
    const chip = (code: string) => chips().find(el => el.attributes['data-country'] === code)!;
    const tool = (which: 'all' | 'none') => container.querySelector(`[data-country-tool="${which}"]`)!;
    const status = () => container.find('ert-ai-local-models-country-status')[0].text;
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    return { container, settings, saves, chips, chip, tool, status, settle };
}

describe('Developer country chips', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    it('draws one slim toggle chip per country: small flag, name, count and check, all on at first', () => {
        const h = harness();
        expect(h.chips().map(el => el.attributes['data-country'])).toEqual(['CN', 'FR', 'US', UNKNOWN_COUNTRY]);
        expect(h.chips().map(el => el.content)).toEqual(['China 9', 'France 2', 'United States 8', 'Not recorded']);
        // The spoken name and the hover say the count in words.
        expect(h.chips().map(el => el.attributes['aria-label'])).toEqual([
            'China, 9 models', 'France, 2 models', 'United States, 8 models', 'Not recorded, Other models'
        ]);
        for (const el of h.chips()) {
            expect(el.tag).toBe('button');
            expect(el.attributes.type).toBe('button');
            expect(el.attributes['aria-pressed']).toBe('true');
            expect(el.classList.contains('is-shown')).toBe(true);
            // One row of chips: a flag swatch, the name, the count and a check; no map, no tile label block.
            expect(el.children.map(child => child.cls)).toEqual([
                'ert-ai-local-models-country-flag',
                'ert-ai-local-models-country-name',
                ...(el.attributes['data-country'] === UNKNOWN_COUNTRY ? [] : ['ert-ai-local-models-country-count']),
                'ert-ai-local-models-country-tick'
            ]);
            expect(el.find('ert-ai-local-models-country-flag')[0].attributes['aria-hidden']).toBe('true');
            expect(el.find('ert-ai-local-models-country-map')).toHaveLength(0);
            expect(el.find('ert-ai-local-models-country-label')).toHaveLength(0);
        }
        // Each flag is one vector SVG drawn at its real size: never an image, an emoji or a CSS gradient.
        for (const el of h.chips()) {
            const flag = el.find('ert-ai-local-models-country-flag')[0];
            expect(flag.children).toHaveLength(1);
            const svg = flag.children[0];
            expect(svg.tag).toBe('svg');
            expect(svg.attributes.viewBox).toMatch(/^0 0 \d+ \d+$/);
            expect([svg.attributes.width, svg.attributes.height]).toEqual(['20', '13']);
            expect(svg.children.length).toBeGreaterThan(0);
            expect(flag.all().some(node => node.tag === 'img' || node.tag === 'image')).toBe(false);
            expect(flag.content).toBe('');
        }
        const shapes = (code: string) => h.chip(code).find('ert-ai-local-models-country-flag')[0].children[0].children;
        // China: the red field and five stars. United States: white field, 7 red stripes of 1 px, the canton.
        expect(shapes('CN').map(s => s.tag)).toEqual(['rect', 'polygon', 'polygon', 'polygon', 'polygon', 'polygon']);
        const usStripes = shapes('US').filter(s => s.cls === 'ert-flag-us-red');
        expect(usStripes.map(s => [s.attributes.y, s.attributes.height])).toEqual(
            [0, 2, 4, 6, 8, 10, 12].map(y => [String(y), '1'])
        );
        expect(shapes(UNKNOWN_COUNTRY).every(s => s.tag === 'line' && s.cls === 'ert-flag-hatch')).toBe(true);
        expect(h.status()).toBe('All countries');
        expect(h.tool('all').disabled).toBe(true);
        expect(h.tool('none').disabled).toBe(false);
    });

    it('hides a country when its chip is clicked, and shows it again on a second click', async () => {
        const h = harness();
        h.chip('FR').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual(['FR']);
        expect(h.chip('FR').attributes['aria-pressed']).toBe('false');
        expect(h.chip('FR').classList.contains('is-shown')).toBe(false);
        expect(h.chip('CN').attributes['aria-pressed']).toBe('true');
        expect(h.status()).toBe('3 of 4 countries');
        expect(FakeElement.focused).toBe(h.chip('FR'));
        h.chip('FR').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual([]);
        expect(h.chip('FR').attributes['aria-pressed']).toBe('true');
    });

    it('turns a country back on when the second click lands before the redraw', async () => {
        const h = harness();
        const france = h.chip('FR');
        france.click();
        france.click();
        await h.settle();
        expect(h.saves).toEqual([['FR'], []]);
        expect(h.chip('FR').attributes['aria-pressed']).toBe('true');
    });

    it('Select none hides every country and Select all shows them again', async () => {
        const h = harness();
        h.tool('none').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual(['CN', 'FR', 'US', UNKNOWN_COUNTRY].sort());
        expect(h.chips().every(el => el.attributes['aria-pressed'] === 'false')).toBe(true);
        expect(h.status()).toBe('0 of 4 countries');
        expect(h.tool('none').disabled).toBe(true);
        expect(FakeElement.focused).toBe(h.tool('all'));
        expect(h.container.content).toContain('No recommended models match your country filter for 64 GB of memory.');
        h.tool('all').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual([]);
        expect(h.chips().every(el => el.attributes['aria-pressed'] === 'true')).toBe(true);
        expect(h.status()).toBe('All countries');
    });
});

describe('Recommended model cards', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    it('puts each download line in one pill that copies its command, with Copy at its end', async () => {
        const writeText = vi.fn(async (_text: string) => undefined);
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        const h = harness();
        const gemma = h.container.find('ert-ai-local-models-card').find(card => card.content.startsWith('Gemma 4 31B'))!;
        const pills = gemma.find('ert-ai-local-models-get');
        expect(pills.map(pill => pill.content)).toEqual([
            'Ollama ollama pull gemma4:31b Copy',
            'LM Studio search google/gemma-4-31B-it Copy'
        ]);
        expect(pills.every(pill => pill.tag === 'button')).toBe(true);
        expect(gemma.all().filter(el => el.tag === 'button' && el.content === 'Copy')).toHaveLength(0);
        pills[0].click();
        await h.settle();
        expect(writeText).toHaveBeenCalledWith('ollama pull gemma4:31b');
        expect(notices.at(-1)).toBe('Copied: ollama pull gemma4:31b');
    });

    it('labels a model nobody here has tested as Untested by Radial Timeline', () => {
        const h = harness();
        const badges = h.container.find('ert-ai-local-models-badge').map(el => el.text);
        expect(badges).toContain('Untested by Radial Timeline');
        expect(badges).not.toContain('Not yet tested by us');
    });

    it('shows only the dated import experience and keeps the independent comparison available', async () => {
        const h = harness();
        expect(h.container.textContent).toContain('July 2026');
        expect(h.container.textContent).toContain('64 GB Mac Studio M4 Max');
        h.chip('CN').click();
        await h.settle();
        expect(h.container.textContent).not.toContain('64 GB Mac Studio M4 Max');
        const link = h.container.all().find(el => el.href === 'https://github.com/lechmazur/writing#leaderboard');
        expect(link?.attributes.rel).toBe('noopener noreferrer');
    });

    it('shows when we last tested a model we tested', async () => {
        const h = harness();
        // At 64 GB the tested Qwen3-Next is the fourth pick; hiding US models brings it into the three shown.
        h.chip('US').click();
        await h.settle();
        const alert = h.container.find('ert-ai-local-models-filter-notice')[0];
        expect(alert.attributes.role).toBe('alert');
        expect(alert.find('ert-ai-local-models-filter-notice-icon')[0].attributes['aria-hidden']).toBe('true');
        expect(alert.textContent).toContain('Notice: Your country filter has hidden the top recommendation for 64 GB of memory.');
        expect(alert.all().find(el => el.tag === 'strong')?.text).toBe(
            'Your country filter has hidden the top recommendation for 64 GB of memory.'
        );
        const card = h.container.find('ert-ai-local-models-card').find(el => el.content.startsWith('Qwen3-Next 80B A3B'))!;
        expect(card.find('ert-ai-local-models-badge')[0].text).toBe('Last tested: Jul 2026');
        expect(card.content).toContain('Mac Studio M4 Max, 64 GB, MLX 4-bit: manuscript import');
    });
});

describe('Developer country artwork', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/rt-ui.css'), 'utf8');

    /** The body of the first rule whose selector ends with this text. */
    const ruleBody = (selectorEnd: string): string => {
        const at = css.indexOf(`${selectorEnd} {`);
        expect(at, selectorEnd).toBeGreaterThan(-1);
        return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
    };

    it('draws slim chips in one wrapping row, not large tiles in a grid', () => {
        const row = ruleBody('.ert-ui.ert-scope--settings .ert-ai-local-models-countries');
        expect(row).toMatch(/display:\s*flex;/);
        expect(row).toMatch(/flex-wrap:\s*wrap;/);
        expect(row).not.toMatch(/grid/);
        const chip = ruleBody('.ert-ui.ert-scope--settings .ert-ai-local-models-country');
        const height = Number(/(?:^|[\s;])height:\s*(\d+)px/.exec(chip)?.[1]);
        expect(height).toBeGreaterThanOrEqual(28);
        expect(height).toBeLessThanOrEqual(34);
        expect(chip).not.toMatch(/position:\s*absolute/);
        const flag = ruleBody('.ert-ui.ert-scope--settings .ert-ai-local-models-country-flag');
        expect(flag).not.toMatch(/inset:\s*0/);
        expect(Number(/(?:^|[\s;])height:\s*(\d+)px/.exec(flag)?.[1])).toBeLessThanOrEqual(16);
    });

    it('has a vector flag for every country in the bundled model list, and a colour token for every tone', () => {
        for (const { code } of listDeveloperCountries()) {
            expect(FLAG_COUNTRY_CODES, `flag for ${code}`).toContain(code);
        }
        const source = readFileSync(resolve(process.cwd(), 'src/settings/sections/AiCountryFlags.ts'), 'utf8');
        const tones = [...new Set(source.match(/'ert-flag-[a-z-]+'/g) ?? [])].map(tone => tone.slice(1, -1));
        expect(tones.length).toBeGreaterThan(0);
        for (const tone of tones) {
            expect(css.includes(`.ert-ai-local-models-country-flag .${tone} {`), `colour for ${tone}`).toBe(true);
        }
        // The flag file holds geometry only: no literal colours, no raster or emoji flags.
        expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|data:image|\.png|\.webp|[\u{1F1E6}-\u{1F1FF}]/u);
    });

    it('gives every flag the same strength: only the shared flag rule sets opacity or filter', () => {
        const flagRules = css.match(/[^{}]*\.ert-ai-local-models-country-flag[^{]*\{[^}]*\}/g) ?? [];
        expect(flagRules.length).toBeGreaterThan(0);
        for (const rule of flagRules) {
            const selector = rule.slice(0, rule.indexOf('{'));
            if (/\.ert-flag-|data-country/.test(selector)) expect(rule).not.toMatch(/opacity|filter|mask/);
            expect(rule).not.toMatch(/url\(|gradient\(/);
        }
    });
});
