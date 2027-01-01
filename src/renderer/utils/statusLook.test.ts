import { describe, expect, it } from 'vitest';
import { formatRecovery, parseRecovery, restoreRecoveryData } from '../../settings/recoveryFormat';
import type { TimelineItem } from '../../types';
import { colorDifference, hexToRgb } from '../../utils/colour';
import { STATUS_HEX } from '../../utils/constants';
import { renderDefs } from '../components/Defs';
import type { HeroPattern } from '../components/HeroPatterns';
import { getFillForScene } from './SceneFill';
import { createSceneTitleInk } from './sceneTitleInk';
import { NO_PATTERN_ID, readStatusTile, SHIPPED_STATUS_LOOKS, statusLooks } from './statusLook';

const STAGES = { Zero: '#9E70CF', Author: '#5E85CF', House: '#DA7847', Press: '#6FB971' };
const dots: HeroPattern = { id: 'custom-dots', name: 'Dots', tileW: 20, tileH: 20, fillOpacity: 0.5, shapes: [{ tag: 'circle', attrs: { cx: '3', cy: '3', r: '3' } }] };
const scene = (status: string, extra: Partial<TimelineItem> = {}): TimelineItem =>
    ({ title: '1 Hartfield', path: 'Emma/1.md', subplot: 'Main Plot', status, 'Publish Stage': 'House', ...extra }) as TimelineItem;
const fill = (item: TimelineItem, looks = SHIPPED_STATUS_LOOKS, portable = false): string =>
    getFillForScene(item, STAGES, undefined, undefined, undefined, portable, false, looks);
const overdue = scene('Working', { due: '2001-01-01' });
const tile = (svg: string, id: string): string | undefined => svg.match(new RegExp(`<pattern id="${id}"[^]*?</pattern>`))?.[0];

describe('status looks', () => {
    it('patterns only Working while nothing is chosen', () => {
        for (const settings of [{}, { workingPatternId: 'wiggle', statusPatterns: {}, statusColors: {} }]) {
            const looks = statusLooks(settings);
            expect([scene('Todo'), scene('Working'), scene('Complete'), overdue].map(item => fill(item, looks)))
                .toEqual(['url(#plaidTodoHouse)', 'url(#plaidWorkingHouse)', '#DA7847', 'var(--rt-color-due, #d05e5e)']);
            const svg = renderDefs(STAGES, 1, false, looks);
            expect(tile(svg, 'plaidWorkingHouse')).toContain('<g fill="#000000"');
            expect(tile(svg, 'plaidTodoHouse')).not.toContain('<g');
            expect(svg).not.toMatch(/plaid(Completed|Due)/);
        }
    });

    it('defines a tile for every fill that points at one, in the wheel and in a report picture', () => {
        const every = statusLooks({ statusPatterns: { Todo: 'signal', Completed: 'polka-dots', Due: dots.id }, workingPatternId: NO_PATTERN_ID, customWorkingPatterns: [dots] });
        const colored = statusLooks({ statusColors: { Todo: '#112233', Working: '#223344', Completed: '#334455', Due: '#445566' } });
        for (const looks of [SHIPPED_STATUS_LOOKS, every, colored]) for (const portable of [false, true]) {
            const svg = renderDefs(STAGES, 0.5, portable, looks);
            for (const item of [scene('Todo'), scene('Working'), scene('Complete'), overdue, scene('Someday')]) {
                const paint = fill(item, looks, portable);
                const id = /^url\(#(.+)\)$/.exec(paint)?.[1];
                if (id) expect(tile(svg, id)).toBeDefined();
                if (portable) expect(paint + svg).not.toContain('var(--rt-color');
            }
        }
        expect(tile(renderDefs(STAGES, 1, true, every), 'plaidDueHouse')).toContain('<circle');
        expect(tile(renderDefs(STAGES, 1, true, every), 'plaidWorkingHouse')).not.toContain('<g');
    });

    it('lays a pattern on Complete over the stage color, or over the author’s own color', () => {
        const patterned = renderDefs(STAGES, 1, false, statusLooks({ statusPatterns: { Completed: 'signal' } }));
        for (const [stage, hex] of Object.entries(STAGES)) {
            expect(tile(patterned, `plaidCompleted${stage}`)).toMatch(new RegExp(`<rect [^>]*fill="${hex}"`));
            expect(tile(patterned, `plaidCompleted${stage}`)).toContain('<g fill="#000000"');
        }
        const own = statusLooks({ statusPatterns: { Completed: 'signal' }, statusColors: { Completed: '#FFFFFF' } });
        expect(tile(renderDefs(STAGES, 1, false, own), 'plaidCompletedPress')).toMatch(/fill="#FFFFFF"[^]*<g fill="#000000"/i);
        expect(fill(scene('Complete'), statusLooks({ statusColors: { Completed: '#010203' } }))).toBe('#010203');
    });

    it('draws a status the same in every stage, whatever its pattern and color', () => {
        const patterns = { Todo: 'signal', Completed: 'signal', Due: 'endless-clouds' };
        const colors = { Todo: '#101010', Working: '#5E85CF', Completed: '#DA7847', Due: '#6FB971' };
        for (const [looks, statuses] of [
            [statusLooks({ statusPatterns: patterns }), ['Todo', 'Working', 'Due']],
            [statusLooks({ statusPatterns: patterns, statusColors: colors }), ['Todo', 'Working', 'Due', 'Completed']],
        ] as const) for (const portable of [false, true]) {
            const svg = renderDefs(STAGES, 1, portable, looks);
            for (const status of statuses) {
                const drawn = Object.keys(STAGES).map(stage => tile(svg, `plaid${status}${stage}`)?.replace(/id="[^"]*"/, ''));
                expect(drawn[0], status).toContain('<g fill=');
                expect(new Set(drawn).size, status).toBe(1);
            }
        }
    });

    it('draws a pattern darker than a light color and lighter than a dark one', () => {
        const due = tile(renderDefs(STAGES, 1, false, statusLooks({ statusPatterns: { Due: 'signal' } })), 'plaidDueHouse');
        expect(due).toContain('<g fill="#000000"');
        const dark = tile(renderDefs(STAGES, 1, false, statusLooks({ statusColors: { Working: '#151515' } })), 'plaidWorkingZero');
        expect(dark).toContain('<g fill="#ffffff"');
    });

    /** How far a tile's pattern stands out from the color under it. */
    const seen = (svg: string, id: string, base: string): number => {
        const [, ink, opacity] = /<g fill="(#\w{6})" fill-opacity="([\d.]+)"/.exec(tile(svg, id) ?? '') ?? [];
        const [under, over] = [base, ink].map(hex => hexToRgb(hex) ?? { r: 0, g: 0, b: 0 });
        const mix = (from: number, to: number): number => from + (to - from) * Number(opacity);
        return colorDifference(under, { r: mix(under.r, over.r), g: mix(under.g, over.g), b: mix(under.b, over.b) });
    };

    it('makes every pattern stand out clearly, on every status and stage color', () => {
        const stages = { Zero: '#9E70CF', Author: '#5E85CF', House: '#F2863C', Press: '#6FB971' };
        const svg = renderDefs(stages, 1, false, statusLooks({ statusPatterns: { Todo: 'signal', Completed: 'signal', Due: 'endless-clouds' } }));
        for (const [stage, hex] of Object.entries(stages)) {
            for (const [status, base] of [['Todo', STATUS_HEX.Todo], ['Working', STATUS_HEX.Working], ['Completed', hex], ['Due', STATUS_HEX.Due]]) {
                const step = seen(svg, `plaid${status}${stage}`, base);
                expect(step, `${status} ${stage}`).toBeGreaterThan(11.9);
                expect(step, `${status} ${stage}`).toBeLessThan(21);
            }
        }
    });

    it('keeps an author’s fainter pattern fainter, and a solid one stronger', () => {
        const at = (fillOpacity: number): string => renderDefs(STAGES, 1, false, statusLooks({ statusPatterns: { Due: dots.id }, customWorkingPatterns: [{ ...dots, fillOpacity }] }));
        expect(seen(at(0.1), 'plaidDueZero', STATUS_HEX.Due)).toBeLessThan(4);
        expect(seen(at(1), 'plaidDueZero', STATUS_HEX.Due)).toBeGreaterThan(seen(at(0.4), 'plaidDueZero', STATUS_HEX.Due) * 2);
    });

    it('leaves subplot colors alone where completed scenes wear them', () => {
        const looks = statusLooks({ statusPatterns: { Completed: 'signal' }, statusColors: { Completed: '#010203' } });
        expect(getFillForScene(scene('Complete'), STAGES, () => '#abcdef', true, false, false, false, looks)).toBe('#abcdef');
    });

    it('drops a stored color that is not one, and a pattern that was removed', () => {
        const looks = statusLooks({ statusColors: { Due: '#fff" onload="x', Todo: 5 as unknown as string }, statusPatterns: { Due: 'custom-gone' }, workingPatternId: 'custom-gone' });
        expect([looks.Due, looks.Todo.color]).toEqual([{ pattern: null, color: null }, null]);
        expect(looks.Working.pattern?.id).toBe('wiggle');
        expect(statusLooks({ statusColors: null as unknown as undefined, statusPatterns: null as unknown as undefined }).Due.color).toBeNull();
    });

    it('inks a title for the color under its own status, on every pattern', () => {
        const looks = statusLooks({ statusPatterns: { Completed: 'signal' }, statusColors: { Working: '#101010', Todo: '#101010', Due: '#101010' } });
        const ink = createSceneTitleInk(undefined, 'progress', { looks, stageColors: { ...STAGES, Author: '#0a0a40' } });
        expect(['url(#plaidWorkingZero)', 'url(#plaidTodoZero)', '#101010', 'url(#plaidCompletedAuthor)'].map(ink)).toEqual(Array(4).fill('var(--ert-color-white)'));
        expect(ink('url(#plaidCompletedPress)')).toBe('var(--ert-color-near-black)');
    });

    it('comes back with a settings copy', () => {
        const chosen = { statusPatterns: { Todo: 'signal' }, statusColors: { Due: '#101010' } };
        const copy = parseRecovery(formatRecovery({ books: [], ...chosen }));
        expect(restoreRecoveryData(copy, { books: [], statusPatterns: { Due: 'signal' }, statusColors: {} })).toMatchObject(chosen);
    });

    it('reads a tile whichever drawing it belongs to, and nothing else', () => {
        expect(readStatusTile('url(#tt-plaidDuePress)')).toEqual({ status: 'Due', stage: 'Press' });
        expect(readStatusTile('url(#apr-x1-plaidCompletedZero)')).toEqual({ status: 'Completed', stage: 'Zero' });
        for (const paint of ['#d05e5e', 'url(#icon-circle)', `var(--rt-color-due, ${STATUS_HEX.Due})`]) expect(readStatusTile(paint)).toBeNull();
    });
});
