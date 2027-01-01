/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { t } from '../i18n';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import type { ColorSet, NewerSchemaRecord, RadialTimelineSettings, SavedColorSetsRecord } from '../types/settings';
import { safeCssColor } from './cssColorSafety';
import { isNewerSchemaRecord } from './ownSubplotColors';

/*
 * Color themes (Settings → Core → Publishing stage colors, Subplot ring colors).
 *
 * A theme is only a set of colors to copy in: 4 for the stages, or 16 for the
 * rings of one book. Nothing notes which one the author picked. The menu works
 * it out by comparing the colors in use with each set, so a color changed by
 * hand, on another computer or by an older version can never leave the wrong
 * name showing. Colors that match no set are the author's own.
 *
 * The author's own sets live in `savedColorSets`, stage sets and ring sets
 * apart. Two computers' lists are merged set by set, by id (settingsMerge.ts).
 */

export const SAVED_COLOR_SETS_SCHEMA_VERSION = 1;

/** Which colors a set holds: the publishing stages' or one book's subplot rings'. */
export type ColorSetKind = 'stages' | 'rings';

export const STAGES = ['Zero', 'Author', 'House', 'Press'] as const;

type StageColors = RadialTimelineSettings['publishStageColors'];

export const stageColorList = (colors: StageColors): string[] => STAGES.map(stage => colors[stage]);

export const stageColorsFrom = (colors: readonly string[]): StageColors =>
    ({ Zero: colors[0], Author: colors[1], House: colors[2], Press: colors[3] });

export const COLOR_THEME_IDS = ['standard', 'illuminated', 'jazzAge', 'printShop', 'wildflower'] as const;
export type ColorThemeId = typeof COLOR_THEME_IDS[number];

/**
 * The colors that ship. In each theme, neighboring rings differ clearly, for color-blind readers too, and no stage
 * color comes near the Working or Overdue color (colorThemes.test.ts measures both).
 */
export const COLOR_THEMES: Readonly<Record<ColorThemeId, Readonly<Record<ColorSetKind, readonly string[]>>>> = {
    standard: { stages: stageColorList(DEFAULT_SETTINGS.publishStageColors), rings: DEFAULT_SETTINGS.subplotColors },
    illuminated: {
        stages: ['#A2458F', '#4A6FD8', '#E3AC2E', '#3FB39C'],
        rings: [
            '#2B4AA8', '#E3AC2E', '#7A2E5D', '#7FC7B2', '#D6452B', '#F3E3B3', '#1F7A6C', '#F08A5D',
            '#8FB2EA', '#8C1C1C', '#C3D06A', '#4B2E83', '#EDC3B8', '#5A6B2A', '#B98ACB', '#7A4A1E',
        ],
    },
    jazzAge: {
        stages: ['#93397F', '#2E93C4', '#E8B53A', '#6CC2A6'],
        rings: [
            '#8C2F55', '#F2E2C4', '#0B7F8C', '#C96F2E', '#3A3F73', '#A5DCC4', '#E88F7A', '#1F5F78',
            '#E0B040', '#7D6BB0', '#B7CF78', '#6B1F2A', '#9CCBE0', '#2F6B4F', '#D9A3C7', '#A68A64',
        ],
    },
    printShop: {
        stages: ['#F0479F', '#1F78E6', '#FFC81E', '#2FD08F'],
        rings: [
            '#FF5FAE', '#F9EFA0', '#1F6FD6', '#FF9A2E', '#0F8F5C', '#C9A6F5', '#FFC81E', '#7A3FC4',
            '#8FE0C0', '#FF5A4A', '#8CC8FF', '#2A2F6E', '#FFC2D2', '#0F6B66', '#B5D92B', '#9C2C3E',
        ],
    },
    wildflower: {
        stages: ['#C45BB0', '#5B8DEF', '#F7B538', '#5F9E48'],
        rings: [
            '#B79AE6', '#3E7A3A', '#F7DDE8', '#5B6FD6', '#F2C14E', '#8E3B8A', '#A9D08E', '#E5553C',
            '#8CD0F2', '#7A2B2B', '#F0E99A', '#2C5E7A', '#F08FB0', '#8A6B3D', '#58B8A0', '#EE9048',
        ],
    },
};

type SetsSettings = Pick<RadialTimelineSettings, 'savedColorSets'>;

/** False when a newer Radial Timeline saved the author's sets: this build leaves them as they are. */
export const colorSetsWritable = (settings: SetsSettings): boolean =>
    !isNewerSchemaRecord(settings.savedColorSets, SAVED_COLOR_SETS_SCHEMA_VERSION);

function recordOf(settings: SetsSettings): SavedColorSetsRecord {
    const record = settings.savedColorSets;
    return record && !isNewerSchemaRecord(record, SAVED_COLOR_SETS_SCHEMA_VERSION)
        ? record
        : { schemaVersion: SAVED_COLOR_SETS_SCHEMA_VERSION, stages: [], rings: [] };
}

/** The author's own sets, in the order they were saved. */
export const savedColorSets = (settings: SetsSettings, kind: ColorSetKind): readonly ColorSet[] => recordOf(settings)[kind];

/**
 * The persisted record, checked on load: the colors are written into SVG markup. A newer version's record stays as
 * found. A set needs an id and a name, and each unsafe or missing color takes the standard one.
 */
export function normalizeSavedColorSets(raw: unknown): SavedColorSetsRecord | NewerSchemaRecord | undefined {
    if (isNewerSchemaRecord(raw, SAVED_COLOR_SETS_SCHEMA_VERSION)) return raw;
    if (!raw || typeof raw !== 'object') return undefined;
    const read = (kind: ColorSetKind): ColorSet[] => {
        const list = (raw as Record<string, unknown>)[kind]; // SAFE: checked below before use
        const seen = new Set<string>();
        return (Array.isArray(list) ? list as unknown[] : []).flatMap(item => {
            const { id, name, colors } = (item ?? {}) as Record<string, unknown>; // SAFE: each is checked before use
            if (typeof id !== 'string' || !id || seen.has(id) || typeof name !== 'string' || !name.trim() || !Array.isArray(colors)) return [];
            seen.add(id);
            return [{ id, name: name.trim(), colors: COLOR_THEMES.standard[kind].map((color, i) => safeCssColor(colors[i], color)) }];
        });
    };
    // Kept when both lists are empty: a merge with another computer tells from them that the last set was removed here.
    return { schemaVersion: SAVED_COLOR_SETS_SCHEMA_VERSION, stages: read('stages'), rings: read('rings') };
}

export const sameColors = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((color, i) => color.trim().toLowerCase() === b[i].trim().toLowerCase());

/** What the colors in use are: a theme that ships, one of the author's sets, or colors that are in neither. */
export type WornColors = { theme: ColorThemeId } | { set: ColorSet } | null;

/** `picked` is the id of the set the author last picked: it is the one in use where another has the same colors. */
export function wornColors(settings: SetsSettings, kind: ColorSetKind, colors: readonly string[], picked?: string): WornColors {
    const sets = savedColorSets(settings, kind).filter(saved => sameColors(saved.colors, colors));
    const theme = COLOR_THEME_IDS.find(id => sameColors(COLOR_THEMES[id][kind], colors));
    const set = sets.find(saved => saved.id === picked) ?? (theme ? undefined : sets[0]);
    return set ? { set } : theme ? { theme } : null;
}

/** One set of colors the author can pick. `setId` is there when it is one of their own. */
export interface ColorChoice { key: string; name: string; colors: readonly string[]; setId?: string }

/**
 * Every set the author can pick, the themes that ship first, and the one in use. Colors that are in no set are a
 * choice of their own, last: the ones in use, or `started`, the ones a new book starts with.
 */
export function colorChoices(settings: SetsSettings, kind: ColorSetKind, colors: readonly string[], picked?: string, started: readonly string[] = colors): { choices: ColorChoice[]; inUse: ColorChoice } {
    const names: Record<ColorThemeId, string> = {
        standard: t('ui.colorThemes.standard'),
        illuminated: t('ui.colorThemes.illuminated'),
        jazzAge: t('ui.colorThemes.jazzAge'),
        printShop: t('ui.colorThemes.printShop'),
        wildflower: t('ui.colorThemes.wildflower'),
    };
    const choices: ColorChoice[] = [
        ...COLOR_THEME_IDS.map(id => ({ key: `theme:${id}`, name: names[id], colors: COLOR_THEMES[id][kind] })),
        ...savedColorSets(settings, kind).map(set => ({ key: `set:${set.id}`, name: `★ ${set.name}`, colors: set.colors, setId: set.id })),
    ];
    const worn = wornColors(settings, kind, colors, picked);
    const key = worn && ('theme' in worn ? `theme:${worn.theme}` : `set:${worn.set.id}`);
    const known = choices.find(choice => choice.key === key);
    const custom: ColorChoice = { key: 'custom', name: t('ui.colorThemes.custom'), colors: known ? started : colors };
    if (!known) return { choices: [...choices, custom], inUse: custom };
    return { choices: wornColors(settings, kind, started) ? choices : [...choices, custom], inUse: known };
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The author's set of this name, whatever its capitals. */
export const colorSetNamed = (settings: SetsSettings, kind: ColorSetKind, name: string): ColorSet | undefined =>
    savedColorSets(settings, kind).find(set => sameName(set.name, name));

function writeSets(settings: SetsSettings, kind: ColorSetKind, sets: ColorSet[]): void {
    if (!colorSetsWritable(settings)) throw new Error('A newer version of Radial Timeline saved these color sets; this version leaves them as they are.');
    settings.savedColorSets = { ...recordOf(settings), [kind]: sets };
}

/** Keep these colors as a new set. The caller sees that the name is free, and saves settings. */
export function saveColorSet(settings: SetsSettings, kind: ColorSetKind, name: string, colors: readonly string[]): ColorSet {
    const set: ColorSet = { id: crypto.randomUUID(), name: name.trim(), colors: [...colors] };
    writeSets(settings, kind, [...savedColorSets(settings, kind), set]);
    return set;
}

export function renameColorSet(settings: SetsSettings, kind: ColorSetKind, id: string, name: string): void {
    writeSets(settings, kind, savedColorSets(settings, kind).map(set => set.id === id ? { ...set, name: name.trim() } : set));
}

export function removeColorSet(settings: SetsSettings, kind: ColorSetKind, id: string): void {
    writeSets(settings, kind, savedColorSets(settings, kind).filter(set => set.id !== id));
}

/** `base`, or the first of "base 2", "base 3"… that no set of the author's has. */
export function freeColorSetName(settings: SetsSettings, kind: ColorSetKind, base: string): string {
    for (let n = 1; ; n++) {
        const name = n === 1 ? base : `${base} ${n}`;
        if (!colorSetNamed(settings, kind, name)) return name;
    }
}
