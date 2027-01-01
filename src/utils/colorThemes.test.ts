/*
 * The themes that ship keep neighboring colors apart, for color-blind readers too, and the author's own sets survive
 * a load, another computer and a version that knows more.
 */
import { describe, expect, it } from 'vitest';
import { mergeSettings } from '../settings/settingsMerge';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { RadialTimelineSettings } from '../types/settings';
import { STATUS_HEX } from './constants';
import {
    colorChoices, COLOR_THEMES, COLOR_THEME_IDS, freeColorSetName, normalizeSavedColorSets, removeColorSet, renameColorSet,
    saveColorSet, savedColorSets, stageColorList, wornColors,
} from './colorThemes';

type Rgb = [number, number, number];
const linear = (hex: string): Rgb => [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}) as Rgb;
/** Full color vision, and the two common kinds of red-green color blindness (Machado 2009). */
const EYES = {
    full: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
const oklab = (hex: string, eye: keyof typeof EYES): Rgb => {
    const rgb = linear(hex);
    const [r, g, b] = EYES[eye].map(row => Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
/** How far apart two colors look: 0 is the same, and below 8 they are hard to tell apart. */
const apart = (a: string, b: string, eye: keyof typeof EYES): number => {
    const [x, y] = [oklab(a, eye), oklab(b, eye)];
    return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const pairs = (colors: readonly string[]) => colors.flatMap((a, i) => colors.slice(i + 1).map(b => [a, b] as const));
const neighbors = (colors: readonly string[]) => colors.slice(1).map((b, i) => [colors[i], b] as const);

describe('the themes that ship', () => {
    it.each(COLOR_THEME_IDS)('%s has 4 stage colors and 16 ring colors, none twice', (id) => {
        const { stages, rings } = COLOR_THEMES[id];
        expect([stages.length, rings.length]).toEqual([4, 16]);
        for (const color of [...stages, ...rings]) expect(color).toMatch(/^#[0-9a-f]{6}$/i);
        expect(new Set(rings.map(color => color.toLowerCase())).size).toBe(16);
    });

    it.each(COLOR_THEME_IDS.filter(id => id !== 'standard'))('%s keeps its stages and neighboring rings easy to tell apart', (id) => {
        const { stages, rings } = COLOR_THEMES[id];
        for (const [a, b] of [...pairs(stages), ...neighbors(rings)]) {
            expect(apart(a, b, 'full'), `${a} and ${b}`).toBeGreaterThan(15);
            expect(Math.min(apart(a, b, 'protan'), apart(a, b, 'deutan')), `${a} and ${b}, color-blind`).toBeGreaterThan(8);
        }
        for (const [a, b] of pairs(rings)) expect(apart(a, b, 'full'), `${a} and ${b}`).toBeGreaterThan(6);
        for (const stage of stages) for (const status of [STATUS_HEX.Working, STATUS_HEX.Todo, STATUS_HEX.Due]) {
            expect(apart(stage, status, 'full'), `${stage} and ${status}`).toBeGreaterThan(12);
        }
    });

    it('calls a new vault’s colors Standard', () => {
        expect(wornColors({}, 'stages', stageColorList(DEFAULT_SETTINGS.publishStageColors))).toEqual({ theme: 'standard' });
        expect(wornColors({}, 'rings', DEFAULT_SETTINGS.subplotColors.map(color => color.toLowerCase()))).toEqual({ theme: 'standard' });
    });
});

const mine = (last: string): string[] => [...COLOR_THEMES.standard.rings.slice(0, 15), last];

describe('the author’s own sets', () => {
    it('keeps, renames and removes a set', () => {
        const settings: Pick<RadialTimelineSettings, 'savedColorSets'> = {};
        const noir = saveColorSet(settings, 'rings', ' Noir ', mine('#111111'));
        expect(savedColorSets(settings, 'stages')).toEqual([]);
        expect(wornColors(settings, 'rings', mine('#111111'))).toEqual({ set: { ...noir, name: 'Noir' } });
        expect(freeColorSetName(settings, 'rings', 'NOIR')).toBe('NOIR 2');
        renameColorSet(settings, 'rings', noir.id, 'Dusk');
        expect(savedColorSets(settings, 'rings')[0].name).toBe('Dusk');
        removeColorSet(settings, 'rings', noir.id);
        expect(savedColorSets(settings, 'rings')).toEqual([]);
    });

    it('replaces an unsafe color on load, and drops what is not a set', () => {
        const loaded = normalizeSavedColorSets({
            schemaVersion: 1, stages: 'no',
            rings: [{ id: 'a', name: 'Noir', colors: ['red" onload="x', '#123456'] }, { id: 'a', name: 'Twice', colors: [] }, { id: 'b', name: ' ' , colors: [] }, null],
        });
        expect(loaded).toEqual({ schemaVersion: 1, stages: [], rings: [{ id: 'a', name: 'Noir', colors: [COLOR_THEMES.standard.rings[0], '#123456', ...COLOR_THEMES.standard.rings.slice(2)] }] });
        expect(normalizeSavedColorSets(undefined)).toBeUndefined();
    });

    it('leaves the sets of a newer version as they are', () => {
        const newer = { schemaVersion: 2, sets: ['something else'] };
        const settings = { savedColorSets: normalizeSavedColorSets(newer) };
        expect(settings.savedColorSets).toEqual(newer);
        expect(savedColorSets(settings, 'rings')).toEqual([]);
        expect(() => saveColorSet(settings, 'rings', 'Noir', mine('#111111'))).toThrow();
        expect(settings.savedColorSets).toEqual(newer);
    });

    it('leaves every other set as it was, also one that another computer gave the same name', () => {
        const rings = ['a', 'b', 'c'].map(id => ({ id, name: 'Noir', colors: mine('#111111') }));
        const settings: Pick<RadialTimelineSettings, 'savedColorSets'> = { savedColorSets: { schemaVersion: 1, stages: [], rings } };
        const ocean = saveColorSet(settings, 'rings', 'Ocean', mine('#222222'));
        renameColorSet(settings, 'rings', 'b', 'Dusk');
        removeColorSet(settings, 'rings', 'c');
        expect(savedColorSets(settings, 'rings')).toEqual([rings[0], { ...rings[1], name: 'Dusk' }, ocean]);
    });

    it('keeps the sets saved on two computers, and a removal on one of them', () => {
        const file = (names: string[]) => ({ savedColorSets: { schemaVersion: 1, stages: [], rings: names.map(name => ({ id: name, name, colors: mine('#111111') })) } });
        const names = (was: Record<string, unknown>, ours: Record<string, unknown>, theirs: Record<string, unknown>) => {
            const merged = mergeSettings({ here: was, there: was, thereToo: was }, ours, theirs);
            return savedColorSets(merged as Pick<RadialTimelineSettings, 'savedColorSets'>, 'rings').map(set => set.name).sort();
        };
        expect(names({}, file(['Noir']), file(['Dusk']))).toEqual(['Dusk', 'Noir']);
        expect(names(file(['Noir']), file([]), file(['Noir', 'Dusk']))).toEqual(['Dusk']);
        expect(names(file(['Noir']), file(['Noir', 'Dusk']), file([]))).toEqual(['Dusk']);
    });
});

describe('the sets an author can pick', () => {
    const own = COLOR_THEMES.standard.rings.map((color, i) => i === 0 ? '#123456' : color);
    const other = COLOR_THEMES.standard.rings.map((color, i) => i === 1 ? '#654321' : color);
    const names = (choices: ReturnType<typeof colorChoices>['choices']) => choices.map(choice => choice.name);
    const themes = ['Standard', 'Illuminated', 'Jazz Age', 'Print Shop', 'Wildflower'];

    it('has every theme, then the author’s own sets, and knows which one is in use', () => {
        const settings: Pick<RadialTimelineSettings, 'savedColorSets'> = {};
        const harbor = saveColorSet(settings, 'rings', 'Harbor', own);
        const twin = saveColorSet(settings, 'rings', 'Twin', own);
        saveColorSet(settings, 'stages', 'Not for rings', COLOR_THEMES.jazzAge.stages);
        const { choices, inUse } = colorChoices(settings, 'rings', own, twin.id);
        expect(names(choices)).toEqual([...themes, '★ Harbor', '★ Twin']);
        expect(inUse).toMatchObject({ setId: twin.id, colors: own });
        expect(colorChoices(settings, 'rings', own).inUse.setId).toBe(harbor.id);
        expect(colorChoices(settings, 'rings', COLOR_THEMES.jazzAge.rings).inUse).toEqual({ key: 'theme:jazzAge', name: 'Jazz Age', colors: COLOR_THEMES.jazzAge.rings });
    });

    it('offers colors that are in no set while they are in use, and the ones an import began with after another is picked', () => {
        expect(names(colorChoices({}, 'rings', own).choices)).toEqual([...themes, 'Custom']);
        expect(names(colorChoices({}, 'rings', COLOR_THEMES.jazzAge.rings).choices)).toEqual(themes);
        const { choices, inUse } = colorChoices({}, 'rings', COLOR_THEMES.jazzAge.rings, undefined, own);
        expect([names(choices), inUse.name, choices[5].colors]).toEqual([[...themes, 'Custom'], 'Jazz Age', own]);
        expect(colorChoices({}, 'rings', other, undefined, own).inUse.colors).toEqual(other);
    });
});
