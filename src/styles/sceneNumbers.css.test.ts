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
            const group = { ...cascadeNode('g', 'rt-scene-group', state), attributes: { 'data-item-type': 'Scene', 'data-ert-detail': 'overview' } };
            expect(cascade([svg, group], ['opacity', 'transition']).won)
                .toEqual({ opacity: '1', transition: 'none' });
        }
    });

    it('preserves the original accent fallback when the theme has no accent', () => {
        expect(cascade([cascadeNode('html')], ['--rt-accent-fallback']).won['--rt-accent-fallback']).toBe('#705DCF');
    });

    it.each([
        ['data-shift-mode', 'active', 'var(--text-muted)', '0.25'],
        ['data-shift-mode', 'alien', 'var(--rt-color-alt-label)', '0.7'],
        ['data-runtime-view', 'true', 'rgba(60, 140, 200, 0.9)', '0.8'],
    ])('keeps edited and graded numbers muted in %s=%s', (attr, value, fill, opacity) => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg'), attributes: { [attr]: value } };
        if (attr === 'data-shift-mode' && value === 'alien') {
            expect(cascade([cascadeNode('html')], ['--rt-color-alt-label']).won['--rt-color-alt-label']).toBe('rgba(200, 50, 50, 0.8)');
        }
        const tinted = value !== 'active';
        if (tinted) {
            expect(cascade([svg], ['--ert-scene-title-fill', '--ert-scene-title-opacity']).won)
                .toEqual({ '--ert-scene-title-fill': fill, '--ert-scene-title-opacity': opacity });
        }
        for (const state of ['rt-has-edits', 'rt-scene-is-open', 'rt-grade-A', 'rt-grade-B', 'rt-grade-C']) {
            const label = cascadeNode('text', 'rt-number-text', state);
            expect(cascade([svg, label], ['fill', 'opacity']).won).toEqual(tinted
                ? { fill: 'var(--ert-scene-title-fill)', opacity: 'var(--ert-scene-title-opacity)' }
                : { fill, opacity });
        }
    });
});

describe('SVG indicators and scene overlays', () => {
    const container = cascadeNode('div', 'radial-timeline-container');
    const wheel = (attributes: Record<string, string> = {}) => ({
        ...cascadeNode('svg', 'radial-timeline-svg'), attributes,
    });

    it.each(['compact', 'overview'])('keeps Pulse colors and semibold digits on %s badges', density => {
        const parents = [container, wheel({ 'data-ert-density': density }), cascadeNode('g', 'ert-quiet-number')];
        for (const grade of ['A', 'B', 'C', '']) {
            const classes = grade ? ['rt-grade-' + grade] : [];
            const rect = { ...cascadeNode('rect', 'rt-number-square', ...classes), attributes: {} };
            const text = { ...cascadeNode('text', 'rt-number-text', ...classes), attributes: {} };
            expect(cascade([...parents, rect], ['fill']).won.fill)
                .toBe(grade ? `var(--rt-grade-${grade.toLowerCase()}-color)` : 'var(--rt-color-empty)');
            expect(cascade([...parents, text], ['fill', 'font-weight']).won)
                .toEqual({ fill: grade ? 'var(--rt-color-empty)' : 'var(--rt-legacy-black)', 'font-weight': '600' });
        }
    });

    it('keeps the Pulse grade on the numeral when the square shows an edit or missing date', () => {
        expect(numberPaint('rt-grade-B', 'rt-has-edits'))
            .toEqual(['var(--rt-color-muted-gray)', 'var(--rt-grade-b-color)']);
        expect(numberPaint('rt-grade-C', 'rt-missing-when'))
            .toEqual(['var(--rt-color-due)', 'var(--rt-grade-c-color)']);
    });

    it('keeps muted search labels white in comparison modes', () => {
        for (const attributes of [{ 'data-shift-mode': 'active' }, { 'data-shift-mode': 'alien' }, { 'data-runtime-view': 'true' }]) {
            const text = cascadeNode('text', 'rt-number-text', 'rt-search-result', 'rt-non-selected');
            expect(cascade([wheel(attributes), text], ['fill']).won.fill).toBe('var(--rt-color-empty)');
        }
    });

    it('mutes unselected scenes and sequence gaps together without fading the selected path', () => {
        const svg = wheel({ 'data-subplot-alignment': 'sequence' });
        svg.classes.push('rt-global-fade');
        const path = cascadeNode('path', 'rt-scene-path');
        const gap = cascadeNode('path', 'rt-void-cell');
        const paint = (node: typeof path) => cascade([container, svg, node], ['fill', 'stroke']).won;
        expect(paint(path).fill).toBe('var(--rt-color-empty-selected)');
        expect(paint(gap).fill).toBe('var(--rt-color-empty-recessed)');
        svg.classes.push('scene-hover');
        expect(paint(path)).toEqual({ fill: 'var(--background-secondary)', stroke: 'var(--background-modifier-border)' });
        expect(paint(gap)).toEqual(paint(path));
        expect(paint(cascadeNode('path', 'rt-scene-path', 'rt-selected')).fill).toBeUndefined();
    });

    it('lets a linked spotlight emphasize the selected beat while Runtime hides beat labels', () => {
        const svg = wheel();
        svg.classes.push('ert-scene-spotlight');
        const title = cascadeNode('text', 'rt-storybeat-title');
        const style = () => cascade([container, svg, title], ['fill', 'display']).won;
        expect(style().fill).toBe('var(--text-faint)');
        title.classes.push('rt-selected');
        expect(style().fill).toBe('var(--rt-color-empty)');
        svg.attributes['data-runtime-view'] = 'true';
        expect(style().display).toBe('none');
    });

    it.each([
        ['data-shift-mode', 'active', 'var(--interactive-accent)'],
        ['data-shift-mode', 'alien', 'var(--text-error)'],
        ['data-runtime-view', 'true', 'rgb(80, 160, 255)'],
    ])('uses the %s=%s palette for hovered and locked paths', (attr, value, highlight) => {
        const svg = wheel({ [attr]: value });
        expect(cascade([svg], ['--rt-comparison-highlight']).won['--rt-comparison-highlight']).toBe(highlight);
        for (const state of ['rt-shift-hover', 'rt-shift-locked']) {
            const group = { ...cascadeNode('g', 'rt-scene-group', state), attributes: { 'data-item-type': 'Scene', 'data-ert-detail': 'overview' } };
            const path = cascadeNode('path', 'rt-scene-path');
            if (state === 'rt-shift-locked') path.classes.push(state);
            expect(cascade([container, svg, group, path], ['fill', 'stroke', 'stroke-width']).won)
                .toEqual({ fill: 'var(--rt-comparison-highlight)', stroke: 'var(--rt-comparison-highlight)', 'stroke-width': '2px' });
        }
    });

    it('clears the overview number rail and its offset together for references and Timetable', () => {
        for (const state of ['rest', 'reference', 'lens', 'coloring']) {
            const svg = wheel({ 'data-ert-density': 'overview', 'data-mode': 'chronologue', 'data-search-active': 'false' });
            if (state === 'reference') svg.classes.push('ert-has-reference-selection');
            if (state === 'lens' || state === 'coloring') svg.attributes['data-timetable-overlay'] = state;
            const rail = cascadeNode('path', 'ert-density-rail');
            const badge = { ...cascadeNode('g', 'ert-quiet-number'), attributes: { 'data-outer-ring': 'true' } };
            expect(cascade([container, svg, rail], ['display']).won.display === 'none').toBe(state !== 'rest');
            expect(Boolean(cascade([container, svg, badge], ['translate']).won.translate)).toBe(state === 'rest');
        }
    });

    it('distinguishes both time reference endpoints on an overview wheel', () => {
        const svg = wheel({ 'data-mode': 'chronologue' });
        svg.classes.push('ert-has-reference-selection');
        for (const [endpoint, stroke, width] of [['source', 'var(--text-normal)', '2.5px'], ['destination', 'var(--text-muted)', '1.5px']]) {
            const group = { ...cascadeNode('g', 'rt-scene-group', `ert-reference-${endpoint}-scene`),
                attributes: { 'data-item-type': 'Scene', 'data-ert-detail': 'overview' } };
            const path = cascadeNode('path', 'rt-scene-path');
            expect(cascade([container, svg, group, path], ['stroke', 'stroke-width']).won)
                .toEqual({ stroke, 'stroke-width': width });
        }
    });

    it('keeps the drop outline on the path and the selection stroke on the badge', () => {
        const svg = wheel({ 'data-mode': 'narrative' });
        const target = cascadeNode('path', 'rt-scene-path', 'rt-drop-target');
        const badge = cascadeNode('rect', 'rt-number-square', 'rt-selected');
        expect(cascade([svg, target], ['stroke-width']).won['stroke-width']).toBe('3px');
        expect(cascade([svg, badge], ['stroke-width', 'pointer-events']).won)
            .toEqual({ 'stroke-width': '6px', 'pointer-events': 'none' });
    });

    it('dims only the marked Timetable roles and keeps their distinct opacity levels', () => {
        const role = (name: string) => ({ ...cascadeNode('g'), attributes: { 'data-timetable-recede': name } });
        for (const overlay of ['coloring', 'lens']) {
            const root = [container, wheel({ 'data-timetable-overlay': overlay })];
            for (const name of ['scene', 'title', 'void']) {
                expect(cascade([...root, role(name)], ['opacity']).won.opacity).toBe('0.15');
            }
            for (const name of ['number', 'line']) {
                expect(cascade([...root, role(name)], ['opacity']).won.opacity).toBe('0.25');
            }
            expect(cascade([...root, role('scene'), role('cell')], ['fill']).won.fill).toBe('var(--interactive-normal)');
            expect(cascade([...root, role('square')], ['fill', 'stroke']).won)
                .toEqual({ fill: 'var(--interactive-normal)', stroke: 'none' });
            expect(cascade([...root, role('label')], ['opacity']).won.opacity).toBe('0');
            expect(cascade([...root, cascadeNode('g', 'rt-scene-group')], ['opacity']).won.opacity).toBeUndefined();
        }
    });

    it.each(['coloring', 'lens'])('keeps receded dense badges and missing dates quiet under %s', overlay => {
        const svg = wheel({ 'data-mode': 'chronologue', 'data-ert-density': 'overview', 'data-timetable-overlay': overlay });
        const badge = [container, svg, cascadeNode('g', 'ert-quiet-number')];
        const square = { ...cascadeNode('rect', 'rt-number-square'), attributes: { 'data-timetable-recede': 'square' } };
        const number = { ...cascadeNode('text', 'rt-number-text'), attributes: { 'data-timetable-recede': 'number' } };
        expect(cascade([...badge, square], ['fill', 'stroke']).won)
            .toEqual({ fill: 'var(--interactive-normal)', stroke: 'none' });
        expect(cascade([...badge, number], ['fill']).won.fill).toBe('var(--text-muted)');
        const group = { ...cascadeNode('g', 'rt-scene-group'), attributes: { 'data-ert-detail': 'overview', 'data-timetable-recede': 'scene' } };
        const cell = { ...cascadeNode('path', 'rt-scene-path', 'ert-undated-slice'), attributes: { 'data-timetable-recede': 'cell' } };
        expect(cascade([container, svg, group, cell], ['fill']).won.fill).toBe('var(--interactive-normal)');
    });

    it('matches the Shift title to the neutral or accent surface', () => {
        const svg = wheel({ 'data-mode': 'chronologue', 'data-shift-mode': 'active' });
        const title = cascadeNode('use', 'rt-scene-title-use', 'rt-shift-active');
        const ink = '--ert-scene-title-fill';
        expect(cascade([svg], [ink]).won[ink]).toBe('var(--text-normal)');
        expect(cascade([svg, title], [ink, '--ert-scene-title-lit']).won).toEqual({ [ink]: 'var(--ert-scene-title-lit, var(--text-on-accent))' });
    });

    it('keeps a lit title in the ink chosen for its Timetable color, which Shift leaves on the cell', () => {
        const svg = wheel({ 'data-mode': 'chronologue', 'data-shift-mode': 'active', 'data-timetable-overlay': 'coloring' });
        const title = cascadeNode('use', 'rt-scene-title-use', 'rt-shift-active', 'ert-colored-by');
        expect(cascade([svg, title], ['--ert-scene-title-fill', '--ert-scene-title-lit']).won)
            .toEqual({ '--ert-scene-title-fill': 'var(--ert-scene-title-lit, var(--text-on-accent))', '--ert-scene-title-lit': 'currentColor' });
    });

    it('uses neutral text on receded cells and title copies while preserving Gossamer', () => {
        const ink = '--ert-scene-title-fill';
        for (const mode of ['progress', 'chronologue', 'narrative', 'gossamer']) {
            const svg = wheel({ 'data-mode': mode, 'data-timetable-overlay': 'lens' });
            for (const role of ['scene', 'title']) {
                const element = { ...cascadeNode(role === 'title' ? 'use' : 'g'), attributes: { 'data-timetable-recede': role } };
                expect(cascade([svg, element], [ink]).won[ink]).toBe(mode === 'gossamer' ? undefined : 'var(--text-normal)');
            }
        }
    });

    it('lets pointer events through query marks and hides them in Chronologue Shift', () => {
        const shift = wheel({ 'data-mode': 'chronologue', 'data-shift-mode': 'active' });
        const icon = cascadeNode('svg', 'rt-query-icon', 'rt-query-mark');
        const dot = cascadeNode('circle', 'rt-query-dot', 'rt-query-mark');
        for (const mark of [icon, dot]) {
            expect(cascade([shift, mark], ['pointer-events', 'display']).won).toEqual({ 'pointer-events': 'none', display: 'none' });
        }
        expect(cascade([wheel(), dot], ['fill', 'stroke']).won)
            .toEqual({ fill: 'var(--rt-color-empty)', stroke: 'var(--rt-legacy-black)' });
        expect(cascade([wheel(), icon, cascadeNode('path')], ['fill']).won.fill).toBe('var(--rt-color-empty)');
    });

    it('distinguishes dominant and hidden subplots and hides the flags in Progress', () => {
        const flag = (state: string) => cascadeNode('g', 'rt-subplot-dominance-flag', state);
        const paint = (state: string) => cascade([wheel(), flag(state), cascadeNode('path')], ['fill']).won.fill;
        expect(paint('is-shown')).toBe('color-mix(in srgb, var(--flag-color), var(--rt-legacy-black) 25%)');
        expect(paint('is-hidden')).toBe('var(--rt-color-empty-selected)');
        expect(cascade([wheel({ 'data-mode': 'progress' }), flag('is-shown')], ['display']).won.display).toBe('none');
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

describe('a crowded wheel', () => {
    const display = (shift: string | null, ...classes: string[]) => {
        const svg = { ...cascadeNode('svg', 'radial-timeline-svg'), attributes: shift ? { 'data-shift-mode': shift } : {} };
        return ['rect', 'text'].map(tag => {
            const won = cascade([cascadeNode('div', 'radial-timeline-container'), svg,
                cascadeNode(tag, tag === 'rect' ? 'rt-number-square' : 'rt-number-text', 'ert-number-thinned', ...classes)],
                ['display', '--ert-thinned-number-display']).won;
            return won.display === 'var(--ert-thinned-number-display, none)' ? won['--ert-thinned-number-display'] ?? 'none' : 'shown';
        });
    };

    it('shows a hidden number for an open, found, pointed-at or Shift-picked scene only', () => {
        expect(display(null)).toEqual(['none', 'none']);
        expect(display(null, 'rt-non-selected')).toEqual(['none', 'none']);
        for (const state of ['rt-scene-is-open', 'rt-search-result', 'rt-selected']) {
            expect(display(null, state)).toEqual(['shown', 'shown']);
        }
        for (const shift of ['active', 'alien']) {
            expect(display(shift)).toEqual(['none', 'none']);
            expect(display(shift, 'rt-shift-active')).toEqual(['inline', 'inline']);
        }
    });

    it('fades the marks a Timetable lens leaves out, and keeps the ones it lights', () => {
        const opacity = (attributes: Record<string, string>) => cascade([
            { ...cascadeNode('svg', 'radial-timeline-svg'), attributes: { 'data-timetable-overlay': 'lens' } },
            { ...cascadeNode('rect', 'ert-scene-mark'), attributes }], ['opacity']).won.opacity;
        expect(opacity({ 'data-timetable-recede': 'mark' })).toBe('0.25');
        expect(opacity({})).toBeUndefined();
    });

    it.each(['A', 'B', 'C'])('gives a mark its number square\'s colour for grade %s', grade => {
        const fill = (...classes: string[]) => cascade([cascadeNode('svg', 'radial-timeline-svg'),
            { ...cascadeNode('rect', 'ert-scene-mark', ...classes), attributes: { 'data-grade': grade } }], ['fill']).won.fill;
        expect(fill()).toBe(`var(--rt-grade-${grade.toLowerCase()}-color)`);
        expect(fill('ert-mark-missing-when')).toBe('var(--rt-color-due)');
        expect(fill('ert-mark-missing-when', 'ert-mark-has-edits')).toBe('var(--rt-color-muted-gray)');
    });
});
