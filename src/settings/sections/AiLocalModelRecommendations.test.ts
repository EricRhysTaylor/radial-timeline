/**
 * Settings → AI → Local LLM → Recommended models: the Developer country tiles, Select all and
 * Select none, the copy pills and the tested label. Runs the real panel against the bundled model
 * list; only Obsidian's widgets are faked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../tests/mocks/obsidian', async (original) => {
    const dom = await import('../../../tests/mocks/fakeDom');
    return { ...await original<typeof import('../../../tests/mocks/obsidian')>(), Setting: dom.FakeSetting, Notice: dom.FakeNotice };
});
// The header's chevron label needs a real document; the panel's other parts don't.
vi.mock('../../utils/domTooltip', () => ({ withAccessibleLabel: <T>(el: T): T => el }));

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Component } from 'obsidian';
import { FakeElement, notices, resetFakeDom } from '../../../tests/mocks/fakeDom';
import { listDeveloperCountries, UNKNOWN_COUNTRY } from '../../ai/localLlm/localModelList';
import { COUNTRY_SHAPES } from '../../ai/localLlm/countryShapes';
import type { LocalLlmSettings } from '../../ai/types';
import { createLocalModelRecommendations } from './AiLocalModelRecommendations';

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
    const tiles = () => container.find('ert-ai-local-models-country');
    const tile = (code: string) => tiles().find(el => el.attributes['data-country'] === code)!;
    const tool = (which: 'all' | 'none') => container.querySelector(`[data-country-tool="${which}"]`)!;
    const status = () => container.find('ert-ai-local-models-country-tools')[0].children[0].text;
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    return { container, settings, saves, tiles, tile, tool, status, settle };
}

describe('Developer country tiles', () => {
    beforeEach(() => resetFakeDom());
    afterEach(() => vi.unstubAllGlobals());

    it('draws one tile per country, each with its map, name and model count, all shown at first', () => {
        const h = harness();
        expect(h.tiles().map(el => el.attributes['data-country'])).toEqual(['CN', 'FR', 'US', UNKNOWN_COUNTRY]);
        expect(h.tiles().map(el => el.content)).toEqual([
            'China 8 models', 'France 1 model', 'United States 7 models', 'Not recorded Models not in this list'
        ]);
        for (const el of h.tiles()) {
            expect(el.tag).toBe('button');
            expect(el.attributes['aria-pressed']).toBe('true');
            expect(el.classList.contains('is-shown')).toBe(true);
            expect(el.find('ert-ai-local-models-country-flag')).toHaveLength(1);
            const path = el.find('ert-ai-local-models-country-map')[0].children[0];
            expect(path.tag).toBe('path');
            expect(path.attributes.d.length).toBeGreaterThan(20);
        }
        expect(h.tile('FR').find('ert-ai-local-models-country-map')[0].children[0].attributes.d).toBe(COUNTRY_SHAPES.FR);
        expect(h.tile(UNKNOWN_COUNTRY).classList.contains('is-unmapped')).toBe(true);
        expect(h.status()).toBe('All countries');
        expect(h.tool('all').disabled).toBe(true);
        expect(h.tool('none').disabled).toBe(false);
    });

    it('hides a country when its tile is clicked, and shows it again on a second click', async () => {
        const h = harness();
        h.tile('FR').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual(['FR']);
        expect(h.tile('FR').attributes['aria-pressed']).toBe('false');
        expect(h.tile('FR').classList.contains('is-shown')).toBe(false);
        expect(h.tile('CN').attributes['aria-pressed']).toBe('true');
        expect(h.status()).toBe('3 of 4 shown');
        expect(FakeElement.focused).toBe(h.tile('FR'));
        h.tile('FR').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual([]);
        expect(h.tile('FR').attributes['aria-pressed']).toBe('true');
    });

    it('turns a country back on when the second click lands before the redraw', async () => {
        const h = harness();
        const france = h.tile('FR');
        france.click();
        france.click();
        await h.settle();
        expect(h.saves).toEqual([['FR'], []]);
        expect(h.tile('FR').attributes['aria-pressed']).toBe('true');
    });

    it('Select none hides every country and Select all shows them again', async () => {
        const h = harness();
        h.tool('none').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual(['CN', 'FR', 'US', UNKNOWN_COUNTRY].sort());
        expect(h.tiles().every(el => el.attributes['aria-pressed'] === 'false')).toBe(true);
        expect(h.status()).toBe('0 of 4 shown');
        expect(h.tool('none').disabled).toBe(true);
        expect(FakeElement.focused).toBe(h.tool('all'));
        expect(h.container.content).toContain('No recommended models match your country filter for 64 GB of memory.');
        h.tool('all').click();
        await h.settle();
        expect(h.saves.at(-1)).toEqual([]);
        expect(h.tiles().every(el => el.attributes['aria-pressed'] === 'true')).toBe(true);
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

    it('shows when we last tested a model we tested', async () => {
        const h = harness();
        // At 64 GB the tested Qwen3-Next is the fourth pick; hiding US models brings it into the three shown.
        h.tile('US').click();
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

    it('has a map and a flag for every country in the bundled model list', () => {
        for (const { code } of listDeveloperCountries()) {
            expect(COUNTRY_SHAPES[code], `map for ${code}`).toBeTruthy();
            const flagRule = `.ert-ai-local-models-country[data-country="${code}"] .ert-ai-local-models-country-flag {`;
            expect(css.includes(flagRule), `flag for ${code}`).toBe(true);
        }
    });

    it('gives every flag the same strength: no country rule sets its own opacity or filter', () => {
        const rules = css.match(/\[data-country="[A-Z]{2}"\][^{]*\{[^}]*\}/g) ?? [];
        expect(rules.length).toBeGreaterThan(0);
        for (const rule of rules) expect(rule).not.toMatch(/opacity|filter|mask/);
    });
});
