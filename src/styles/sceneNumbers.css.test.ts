import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode } from '../../tests/helpers/cssCascade';

function numberPaint(...classes: string[]) {
    const svg = {
        ...cascadeNode('svg', 'radial-timeline-svg', ...(classes.includes('rt-selected') ? ['scene-hover'] : [])),
        attributes: { 'data-mode': 'narrative', 'data-shift-mode': '', 'data-runtime-view': 'false' }
    };
    const read = (tag: string, name: string) => cascade([svg, cascadeNode(tag, name, ...classes)], ['fill']).won.fill;
    return [read('rect', 'rt-number-square'), read('text', 'rt-number-text')];
}

describe.each(['A', 'B', 'C'])('Pulse grade %s number square', grade => {
    const token = 'rt-grade-' + grade;
    it('uses white for an open tab, including pending edits and hover', () => {
        for (const extra of [[], ['rt-has-edits'], ['rt-selected'], ['rt-selected', 'rt-has-edits']]) {
            expect(numberPaint(token, 'rt-scene-is-open', ...extra))
                .toEqual(['var(--interactive-accent, var(--rt-accent-fallback))', 'var(--rt-color-empty)']);
        }
    });

    it('mutes open and edited search results when another scene is selected', () => {
        for (const extra of [[], ['rt-scene-is-open'], ['rt-has-edits'], ['rt-scene-is-open', 'rt-has-edits']]) {
            expect(numberPaint(token, 'rt-search-result', 'rt-non-selected', ...extra))
                .toEqual(['var(--rt-color-empty-selected)', 'var(--rt-color-empty)']);
        }
    });

    it('keeps a selected edit bold even when it is open and highlighted by search', () => {
        const label = cascadeNode('text', 'rt-number-text', token, 'rt-selected',
            'rt-has-edits', 'rt-search-result', 'rt-scene-is-open');
        expect(cascade([cascadeNode('svg', 'radial-timeline-svg'), label], ['fill', 'font-weight']).won)
            .toEqual({ fill: 'var(--rt-legacy-black)', 'font-weight': 'bold' });
    });

    it('preserves ordinary graded squares and the search override', () => {
        expect(numberPaint(token)).toEqual(['var(--rt-grade-' + grade.toLowerCase() + '-color)', 'var(--rt-color-empty)']);
        expect(numberPaint(token, 'rt-scene-is-open', 'rt-search-result', 'rt-selected'))
            .toEqual(['var(--rt-color-search)', 'var(--rt-legacy-black)']);
    });
});

describe('Timeline number colors', () => {
    it.each([
        ['data-shift-mode', 'active'],
        ['data-shift-mode', 'alien'],
        ['data-runtime-view', 'true'],
    ])('restores hovered and locked scenes in %s=%s', (attr, value) => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg'), attributes: { [attr]: value } };
        for (const state of ['rt-shift-hover', 'rt-shift-locked']) {
            const group = { ...cascadeNode('g', 'rt-scene-group', state), attributes: { 'data-item-type': 'Scene' } };
            expect(cascade([svg, group], ['opacity', 'transition']).won)
                .toEqual({ opacity: '1', transition: 'none' });
        }
    });

    it('preserves the original accent fallback when the theme has no accent', () => {
        expect(cascade([cascadeNode('html')], ['--rt-accent-fallback']).won['--rt-accent-fallback']).toBe('#705DCF');
    });

    it.each([
        ['data-shift-mode', 'active', 'var(--text-muted)', '0.25'],
        ['data-shift-mode', 'alien', 'rgba(200, 50, 50, 0.8)', '0.7'],
        ['data-runtime-view', 'true', 'rgba(60, 140, 200, 0.9)', '0.8'],
    ])('keeps edited and graded numbers muted in %s=%s', (attr, value, fill, opacity) => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg'), attributes: { [attr]: value } };
        for (const state of ['rt-has-edits', 'rt-scene-is-open', 'rt-grade-A', 'rt-grade-B', 'rt-grade-C']) {
            const label = cascadeNode('text', 'rt-number-text', state);
            expect(cascade([svg, label], ['fill', 'opacity']).won).toEqual({ fill, opacity });
        }
    });
});

interface Wheel { matches?: boolean; classes?: string[]; attributes?: Record<string, string> }

/** A number square and its number on a wheel with a search. */
function searchPaint(wheel: Wheel, properties: string[], ...classes: string[]) {
    const svg = {
        ...cascadeNode('svg', 'radial-timeline-svg', ...(wheel.classes ?? [])),
        attributes: {
            'data-mode': 'progress', 'data-shift-mode': '', 'data-runtime-view': 'false',
            'data-search-active': wheel.matches === false ? 'false' : 'true',
            ...wheel.attributes
        }
    };
    const read = (tag: string, name: string) => {
        const result = cascade([svg, cascadeNode(tag, name, ...classes)], properties);
        expect(result.undecided).toEqual([]);
        return result.won;
    };
    return { square: read('rect', 'rt-number-square'), text: read('text', 'rt-number-text') };
}

describe('search matches stand out on the wheel (Eric, 2026-12-17)', () => {
    it('gives a matching square a pure yellow bold number on a darker gold fill, never its Pulse grade colour', () => {
        for (const grade of ['rt-grade-A', 'rt-grade-B', 'rt-grade-C', '']) {
            const { square, text } = searchPaint({}, ['fill', 'font-weight'], ...[grade, 'rt-search-result'].filter(Boolean));
            expect(square.fill).toBe('var(--rt-color-search-fill)');
            expect(text.fill).toBe('var(--rt-color-search-bright)');
            expect(text['font-weight']).toBe('var(--font-bold)');
        }
    });

    it('outlines a matching square without a filter, which would slow hover', () => {
        const { square } = searchPaint({}, ['stroke', 'filter'], 'rt-search-result');
        expect(square.stroke).toBe('var(--rt-color-search-bright)');
        expect(square.filter).toBeUndefined();
    });

    it('dims every other square and number while there are matches', () => {
        for (const grade of ['', 'rt-grade-A', 'rt-scene-is-open', 'rt-has-edits']) {
            const { square, text } = searchPaint({}, ['opacity'], ...[grade].filter(Boolean));
            expect(square.opacity).toBe('0.3');
            expect(text.opacity).toBe('0.3');
        }
        const hit = searchPaint({}, ['opacity'], 'rt-search-result');
        expect(hit.square.opacity).toBeUndefined();
        expect(hit.text.opacity).toBeUndefined();
        const none = searchPaint({ matches: false }, ['opacity', 'stroke']);
        expect(none.square.opacity).toBeUndefined();
        expect(none.text.opacity).toBeUndefined();
    });

    it('lets hover take over: every square hover lights stays lit', () => {
        // The hovered scene, its copy on another ring, and a beat's stage scenes carry no rt-non-selected.
        for (const classes of [['rt-selected'], [], ['rt-grade-B']]) {
            const lit = searchPaint({ classes: ['scene-hover'] }, ['opacity'], ...classes);
            expect(lit.square.opacity).toBeUndefined();
            expect(lit.text.opacity).toBeUndefined();
        }
        // The hovered match keeps hover's orange border.
        const hovered = searchPaint({ classes: ['scene-hover'] }, ['stroke'], 'rt-search-result', 'rt-selected');
        expect(hovered.square.stroke).toBe('var(--rt-legacy-warning)');
    });

    it("leaves Chronologue's Shift and Alt views their own number colours", () => {
        for (const mode of ['active', 'alien']) {
            const { square, text } = searchPaint({ attributes: { 'data-shift-mode': mode } }, ['fill', 'font-weight', 'opacity', 'stroke'], 'rt-search-result');
            expect(text.fill).not.toBe('var(--rt-color-search-bright)');
            expect(text['font-weight']).toBeUndefined();
            expect(square.stroke).not.toBe('var(--rt-color-search-bright)');
            expect(searchPaint({ attributes: { 'data-shift-mode': mode } }, ['opacity']).square.opacity).not.toBe('0.3');
        }
    });

    it('leaves drags, Timetable lenses and time references their own outlines and fades', () => {
        for (const wheel of [{ classes: ['rt-dragging-outer'] }, { classes: ['rt-dragging-subplot'] },
            { classes: ['ert-has-reference-selection'] }, { attributes: { 'data-timetable-overlay': 'lens' } }]) {
            expect(searchPaint(wheel, ['opacity']).square.opacity).not.toBe('0.3');
        }
        for (const wheel of [{ classes: ['rt-dragging-outer'] }, { classes: ['rt-dragging-subplot'] }]) {
            expect(searchPaint(wheel, ['stroke'], 'rt-search-result').square.stroke).not.toBe('var(--rt-color-search-bright)');
        }
    });
});
