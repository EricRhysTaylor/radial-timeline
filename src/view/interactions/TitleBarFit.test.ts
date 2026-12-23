import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../../tests/helpers/cssCascade';
import { fitTitleBar, TITLE_BAR_FIT_STEPS } from './TitleBarFit';

const PADDING = 12;

/**
 * A header whose row is `widthAt(steps)` wide, laid out from the left
 * padding edge. Stands in for the browser: each applied step narrows the row,
 * exactly as the CSS classes do.
 */
function makeHeader(headerWidth: number, widthAt: (steps: number) => number, extraChildren: FakeChild[] = []) {
    const classes = new Set<string>();
    const stepsApplied = () => TITLE_BAR_FIT_STEPS.filter(step => classes.has(step)).length;
    const row: FakeChild = {
        position: 'static',
        rect: () => {
            const width = widthAt(stepsApplied());
            return { left: PADDING, right: PADDING + width, width };
        },
    };
    const state = { width: headerWidth };
    const header = {
        classList: {
            add: (c: string) => { classes.add(c); },
            remove: (c: string) => { classes.delete(c); },
        },
        children: [row, ...extraChildren].map(child => ({ child, getBoundingClientRect: child.rect })),
        getBoundingClientRect: () => ({ left: 0, right: state.width, width: state.width }),
        ownerDocument: {
            defaultView: {
                getComputedStyle: (el: { child?: FakeChild }) => ({
                    paddingLeft: `${PADDING}px`,
                    paddingRight: `${PADDING}px`,
                    position: el.child?.position ?? 'static',
                }),
            },
        },
    };
    return {
        header: header as unknown as HTMLElement,
        applied: () => TITLE_BAR_FIT_STEPS.filter(step => classes.has(step)),
        resize: (width: number) => { state.width = width; },
    };
}

interface FakeChild {
    position: string;
    rect: () => { left: number; right: number; width: number };
}

// Row widths: full, then after each of the seven steps.
const ROW = [1100, 1030, 950, 900, 850, 700, 600, 480];
const rowAt = (steps: number) => ROW[steps];

describe('fitTitleBar', () => {
    it('keeps the full layout when the row fits', () => {
        const { header, applied } = makeHeader(1200, rowAt);
        fitTitleBar(header);
        expect(applied()).toEqual([]);
    });

    it('stops at the first step that fits, keeping the steps before it', () => {
        // 960 − 2×12 padding = 936 of room: 950 is too wide, 900 fits.
        const { header, applied } = makeHeader(960, rowAt);
        fitTitleBar(header);
        expect(applied()).toEqual(TITLE_BAR_FIT_STEPS.slice(0, 3));
    });

    it('gives the icons back when the pane widens again', () => {
        const { header, applied, resize } = makeHeader(800, rowAt);
        fitTitleBar(header);
        // 776 of room: the five one-row steps are enough.
        expect(applied()).toEqual(TITLE_BAR_FIT_STEPS.slice(0, 5));
        resize(1200);
        fitTitleBar(header);
        expect(applied()).toEqual([]);
    });

    it('applies every step when even the last one does not fit', () => {
        const { header, applied } = makeHeader(500, rowAt);
        fitTitleBar(header);
        expect(applied()).toEqual([...TITLE_BAR_FIT_STEPS]);
    });

    it('leaves a hidden header in the full layout', () => {
        const { header, applied } = makeHeader(0, rowAt);
        fitTitleBar(header);
        expect(applied()).toEqual([]);
    });

    it('ignores popovers hanging past the edge', () => {
        const popover: FakeChild = {
            position: 'absolute',
            rect: () => ({ left: 900, right: 1500, width: 600 }),
        };
        const { header, applied } = makeHeader(1200, rowAt, [popover]);
        fitTitleBar(header);
        expect(applied()).toEqual([]);
    });
});

describe('title bar controls and legend', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/timeline.css'), 'utf8');
    const ruleBlock = (selector: string): string => {
        const start = css.indexOf(`${selector} {`);
        expect(start, selector).toBeGreaterThanOrEqual(0);
        return css.slice(start, css.indexOf('}', start));
    };

    const header = cascadeNode('div', 'view-header', 'ert-timeline-header');
    it.each([
        ['ert-timeline-subplot-key__trigger', '15px'],
        ['ert-scene-details-toggle', '15px'],
        ['ert-timeline-desk-lamps', '16px'],
    ])('keeps the hit area, spacing and icon size for %s', (name, size) => {
        const button = { ...cascadeNode('button', name, 'clickable-icon'), attributes: {} };
        const chain = [header, cascadeNode('div', 'view-header-left'), button];
        expect(cascade(chain, ['width', 'height', 'margin-inline-end', 'border-radius']).won).toEqual({
            width: '24px', height: '24px', 'margin-inline-end': 'var(--size-4-2)', 'border-radius': 'var(--radius-m)',
        });
        expect(cascade([...chain, cascadeNode('svg')], ['width', 'height']).won).toEqual({ width: size, height: size });
    });

    it.each([['mode-nav', '24px'], ['subnav', '18px']])('keeps the %s buttons compact and centered', (group, height) => {
        const button = cascadeNode('button', 'ert-timeline-' + group + '__btn');
        expect(cascade([header, button], ['height', 'align-items', 'border-radius', 'box-shadow']).won).toEqual({
            height, 'align-items': 'center', 'border-radius': 'var(--radius-s)', 'box-shadow': 'none',
        });
    });

    it('takes a second row, with nothing pushed off it, once no single row fits', () => {
        expect(TITLE_BAR_FIT_STEPS.slice(5)).toEqual(['ert-timeline-header--rows', 'ert-timeline-header--tight']);
        const bar = (...steps: string[]) => cascadeNode('div', 'view-header', 'ert-timeline-header', ...steps);
        const rows = bar(...TITLE_BAR_FIT_STEPS.slice(0, 6));
        const tight = bar(...TITLE_BAR_FIT_STEPS);
        const name = [cascadeNode('button', 'ert-timeline-mode-nav__btn'), cascadeNode('span', 'ert-timeline-mode-nav__label')];
        expect(cascade([rows, ...name], ['display']).won.display).not.toBe('none');
        expect(cascade([tight, ...name], ['display']).won.display).toBe('none');
        // The header sits in a flex column that would otherwise squeeze the second row.
        expect(cascade([rows], ['flex-wrap', 'height', 'flex-shrink']).won).toEqual({ 'flex-wrap': 'wrap', height: 'auto', 'flex-shrink': '0' });
        const nav = cascadeNode('div', 'ert-timeline-mode-nav');
        expect(cascade([rows, nav], ['order', 'flex', 'min-width']).won).toEqual({ order: '1', flex: '1 0 100%', 'min-width': 'max-content' });
        expect(cascade([tight, nav], ['flex-wrap', 'min-width']).won).toEqual({ 'flex-wrap': 'wrap', 'min-width': '0' });
        // Never narrower than its controls: it wraps instead of spilling over the left cluster.
        for (const step of [rows, tight]) {
            const tools = cascadeNode('div', 'ert-timeline-tools');
            const book = cascadeNode('div', 'ert-timeline-book');
            expect(cascade([step, tools], ['min-width']).won['min-width']).toBe('max-content');
            expect(cascade([step, tools, book], ['min-width']).won['min-width']).toBe('max-content');
            expect(cascade([step, tools, cascadeNode('div', 'ert-timeline-search')], ['flex']).won.flex).toBe('none');
        }
        const oneRow = bar(...TITLE_BAR_FIT_STEPS.slice(0, 5));
        expect(cascade([oneRow], ['flex-wrap', 'height']).won).toEqual({});
        expect(cascade([oneRow, cascadeNode('div', 'ert-timeline-tools')], ['min-width']).won['min-width']).toBe('max-content');
    });

    it('hides inactive labels but keeps the selected name at the narrowest step', () => {
        const narrow = cascadeNode('div', 'view-header', 'ert-timeline-header', ...TITLE_BAR_FIT_STEPS);
        const label = (...classes: string[]) => cascade([
            narrow, cascadeNode('button', 'ert-timeline-mode-nav__btn', ...classes),
            cascadeNode('span', 'ert-timeline-mode-nav__label'),
        ], ['display']).won.display;
        expect(label()).toBe('none');
        expect(label('is-active')).not.toBe('none');
    });

    it('keeps the shared legend compact, with distinct paired and reference symbols', () => {
        const key = cascadeNode('div', 'ert-timeline-legend', 'ert-timeline-legend--compact');
        const row = cascadeNode('div', 'ert-timeline-legend__row');
        const icon = cascadeNode('span', 'ert-timeline-legend__icon');
        const svg = cascadeNode('svg');
        const dimensions = (...chain: typeof icon[]) => cascade([key, row, ...chain], ['width', 'height']).won;
        expect(cascade([key], ['--ert-iconBtn-size']).won['--ert-iconBtn-size']).toBe('28px');
        expect(cascade([key, row], ['min-height', 'align-items']).won).toEqual({ 'min-height': '22px', 'align-items': 'center' });
        expect(dimensions(icon, svg)).toEqual({ width: '15px', height: '15px' });
        expect(dimensions(cascadeNode('span', ...icon.classes, 'ert-timeline-legend__icon--paired'), cascadeNode('span'), svg))
            .toEqual({ width: '12px', height: '12px' });
        expect(dimensions(icon, cascadeNode('svg', 'ert-timeline-legend__reference')))
            .toEqual({ width: 'var(--ert-iconBtn-size)', height: '12px' });
    });

    it('preserves spacing after Mailbox when Desk Lamps is hidden', () => {
        const fallback = ruleBlock(
            '.ert-timeline-desk-lamps[hidden] + .ert-timeline-subplot-key__trigger,\n.ert-timeline-desk-lamps[hidden] + .ert-timeline-subplot-key__trigger[hidden] + .ert-scene-details-toggle'
        );
        expect(fallback).toContain('margin-inline-start: var(--size-4-2)');
    });
});
