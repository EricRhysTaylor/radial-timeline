import { describe, expect, it } from 'vitest';
import { formatRecovery, parseRecovery, restoreRecoveryData } from '../../settings/recoveryFormat';
import type { TimelineItem } from '../../types';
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
    it('paints every status as before while nothing is chosen', () => {
        for (const settings of [{}, { workingPatternId: 'wiggle', statusPatterns: {}, statusColors: {} }]) {
            const looks = statusLooks(settings);
            expect([scene('Todo'), scene('Working'), scene('Complete'), overdue].map(item => fill(item, looks)))
                .toEqual(['url(#plaidTodoHouse)', 'url(#plaidWorkingHouse)', '#DA7847', 'var(--rt-color-due, #d05e5e)']);
            const svg = renderDefs(STAGES, 1, false, looks);
            expect(tile(svg, 'plaidWorkingHouse')).toContain('fill="#DA7847" fill-opacity="0.4"');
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
            // In the stage color it could not be seen.
            expect(tile(patterned, `plaidCompleted${stage}`)).toContain('<g fill="#000000"');
        }
        const own = statusLooks({ statusPatterns: { Completed: 'signal' }, statusColors: { Completed: '#FFFFFF' } });
        expect(tile(renderDefs(STAGES, 1, false, own), 'plaidCompletedPress')).toMatch(/fill="#FFFFFF"[^]*<g fill="#6FB971"/i);
        expect(fill(scene('Complete'), statusLooks({ statusColors: { Completed: '#010203' } }))).toBe('#010203');
    });

    it('draws a pattern lighter or darker where its stage color would vanish into the color under it', () => {
        const due = tile(renderDefs(STAGES, 1, false, statusLooks({ statusPatterns: { Due: 'signal' } })), 'plaidDueHouse');
        expect(due).toContain('<g fill="#000000"');
        const dark = tile(renderDefs({ Zero: '#101010' }, 1, false, statusLooks({ statusColors: { Working: '#151515' } })), 'plaidWorkingZero');
        expect(dark).toContain('<g fill="#ffffff"');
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
