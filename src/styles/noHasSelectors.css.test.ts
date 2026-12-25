// Scan every stylesheet, including nested features. Obsidian also reports
// column-gap on grids and flex rows as a multicolumn compatibility issue.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, modalChain, type CascadeNode } from '../../tests/helpers/cssCascade';

const FILES = readdirSync(__dirname, { recursive: true }).filter(file => file.endsWith('.css'));
const readCss = (file: string) => readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const settingsRoot = (): CascadeNode[] => [
    cascadeNode('html'),
    cascadeNode('body', 'theme-dark'),
    cascadeNode('div', 'ert-ui', 'ert-scope--settings', 'ert-settings-root'),
    cascadeNode('div', 'ert-settings-panel'),
];

describe('Community CSS compatibility across all plugin styles', () => {
    it.each(FILES)('%s avoids the flagged selectors and declarations', file => {
        const findings = readCss(file).split('\n').filter(line =>
            /:has\(|\b(?:column-gap|clip-path|text-decoration-color)\s*:|display:\s*contents\b|text-decoration:\s*underline\s+var\(/i.test(line));
        expect(findings).toEqual([]);
    });

    // A class-token attribute on a Canvas ancestor made Chromium restyle
    // all 37,000 wheel elements on every Obsidian pane class change.
    // Use .name for exact class tokens so unrelated changes stay cheap.
    it('uses direct class selectors for individual class tokens', () => {
        const offenders = FILES.filter(file => /\[\s*class\s*~=/i.test(readCss(file)));
        expect(offenders).toEqual([]);
    });

    it.each(FILES)('%s spells selectable text for Safari’s engine too, which an iPad uses', file => {
        const rules = readCss(file).match(/\{[^{}]*\}/g) ?? [];
        const missing = rules.filter(rule => /(?<!-)\buser-select:\s*text/.test(rule) && !/-webkit-user-select:\s*text/.test(rule));
        expect(missing).toEqual([]);
    });
});

describe('Finger-size controls on a tablet', () => {
    const page = (...state: string[]) => [cascadeNode('html'), cascadeNode('body', 'theme-dark', ...state)];
    const size = (chain: CascadeNode[]) => cascade(chain, ['width', 'height']).won;
    const dialog = (...state: string[]) => [...page(...state), cascadeNode('div', 'modal', 'ert-ui', 'ert-scope--modal')];

    it('enlarges the Date scaffold row, undo and redo buttons only there', () => {
        const row = [cascadeNode('div', 'ert-timeline-repair-scene-card'), cascadeNode('button', 'ert-iconBtn', 'ert-timeline-repair-row-btn')];
        const history = [cascadeNode('div', 'ert-timeline-repair-history-group'), cascadeNode('button', 'ert-iconBtn', 'ert-timeline-repair-history-btn')];
        for (const button of [row, history]) expect(size([...dialog('is-mobile'), ...button])).toEqual({ width: '36px', height: '36px' });
        expect(size([...dialog(), ...row])).toEqual({ width: '24px', height: '24px' });
    });

    it('enlarges the Writing Studio fold arrows and contents rows only there', () => {
        const studio = (...state: string[]) => [...page(...state), cascadeNode('div', 'ert-studio')];
        const fold = cascadeNode('button', 'clickable-icon', 'ert-studio__toc-fold');
        const link = cascadeNode('button', 'ert-studio__contents-link');
        expect(size([...studio('is-mobile'), fold])).toEqual({ width: '24px', height: '36px' });
        expect(size([...studio(), fold])).toEqual({ width: '22px', height: '22px' });
        expect(cascade([...studio('is-mobile'), link], ['min-height']).won['min-height']).toBe('36px');
        expect(cascade([...studio(), link], ['min-height']).won['min-height']).not.toBe('36px');
    });

    it('keeps the Writing Studio side column on an upright 13-inch iPad, whose pane is 1000 points or a little more', () => {
        expect(readCss('writing-studio.css')).toContain('@container ert-studio (max-width: 999px)');
    });
});

describe('Review panel and scene header', () => {
    it('marks reviewed prose with a soft accent wash and no underline', () => {
        // cssCascade does not match pseudo-elements.
        const mark = readCss('studio-review.css').match(/::highlight\(ert-studio-mark\)\s*\{([^}]*)\}/)?.[1];
        expect(mark).toContain('background-color: color-mix(in srgb, var(--text-accent) 22%, transparent);');
        expect(mark).toContain('text-decoration: none;');
    });

    it('washes a scene details line that matches the search in Obsidian’s own highlight colour', () => {
        const clock = (...state: string[]) => cascade([cascadeNode('div', 'ert-reference-line', 'ert-reference-clock', ...state)], ['background']);
        const planet = (...state: string[]) => cascade([cascadeNode('div', 'ert-reference-notice', ...state)], ['background']);
        for (const line of [clock('is-clock-match'), planet('is-match')]) {
            expect(line.won.background).toBe('var(--highlight-background, var(--text-highlight-bg))');
            expect(line.undecided).toEqual([]);
        }
        for (const line of [clock(), planet()]) expect(line.won.background).toBeUndefined();
    });

    it('reads --text-highlight-bg, which Obsidian 1.15.1 leaves unset, only behind --highlight-background', () => {
        // Whatever is left after the allowed spelling is taken out is a use of the variable on its own.
        const alone = (css: string) => css.replace(/var\(\s*--highlight-background\s*,\s*var\(\s*--text-highlight-bg\s*\)\s*\)/g, '').includes('--text-highlight-bg');
        expect(alone('a { background: var(--text-highlight-bg); }')).toBe(true);
        expect(alone('a { background: var(--text-highlight-bg, var(--highlight-background)); }')).toBe(true);
        expect(alone('a { background: var(--highlight-background, var(--text-highlight-bg)); }')).toBe(false);
        expect(FILES.filter(file => alone(readCss(file)))).toEqual([]);
    });

    it('keeps the theme’s choice of underline for character names and tints it faintly at rest', () => {
        const name = [cascadeNode('div', 'ert-reference-people'), cascadeNode('a', 'internal-link')];
        expect(cascade(name, ['color', 'text-decoration', 'text-underline-offset']).won).toMatchObject({
            color: 'inherit',
            'text-decoration': 'var(--link-decoration) var(--text-faint)',
            'text-underline-offset': '0.15em',
        });
    });

    it('paints the entire arrow including the tip with stripes for Check timing and solid red for over', () => {
        const arrow = (state: string) => cascade([
            cascadeNode('div', 'view-header'),
            cascadeNode('span', 'ert-scene-time', state),
            cascadeNode('span', 'ert-scene-time__past'),
        ], ['background', 'width', 'height', 'mask', 'transform']).won;
        const check = arrow('ert-time-over-provisional');
        const over = arrow('ert-time-over');
        expect(check).toMatchObject({ background: 'var(--ert-time-stripes)', width: '22px', height: '10px' });
        expect(check.mask).toContain('M0 0H15L22 5L15 10H0Z');
        expect(over).toMatchObject({ background: 'var(--text-error)', mask: check.mask });
    });

    it('keeps the arrow pointing the same way as the meter in both text directions', () => {
        // No selector for the arrow may name a text direction, however it is spelled.
        expect(readCss('scene-time-header.css'))
            .not.toMatch(/(?:dir|rtl|ltr)[^{}]*\.ert-scene-time__past|\.ert-scene-time__past[^{}]*(?:dir|rtl|ltr)/i);
        for (const state of ['ert-time-over-provisional', 'ert-time-over']) {
            const arrow = cascade([
                cascadeNode('div', 'view-header', 'ert-has-scene-time'),
                cascadeNode('span', 'ert-scene-time', state),
                cascadeNode('span', 'ert-scene-time__past'),
            ], ['transform']);
            expect(arrow.won.transform).toBeUndefined();
            expect(arrow.undecided).toEqual([]);
        }
    });

    it('lets the review card fill the sidebar only when it has a footer', () => {
        const review = cascadeNode('div', 'ert-studio__card', 'ert-review-with-footer');
        expect(cascade([review], ['display', 'flex-direction', 'min-height']).won)
            .toMatchObject({ display: 'flex', 'flex-direction': 'column', 'min-height': '100%' });
        expect(cascade([cascadeNode('div', 'ert-studio__card')], ['min-height']).won['min-height']).not.toBe('100%');
    });

    it('highlights a checked review row without changing the selection count', () => {
        const choices = cascadeNode('div', 'ert-review-choices');
        const row = cascadeNode('label', 'ert-review-choice-selected');
        expect(cascade([choices, row], ['background']).won.background).toBe('var(--background-modifier-hover)');
        expect(cascade([choices, cascadeNode('label')], ['background']).won.background).not.toBe('var(--background-modifier-hover)');
    });

    it('protects the total when a separate timing detail is present', () => {
        const header = [cascadeNode('div', 'view-header', 'ert-has-scene-time'), cascadeNode('span', 'ert-scene-time')];
        const total = cascadeNode('span', 'ert-scene-time__figure', 'ert-scene-time__total');
        const detail = cascadeNode('span', 'ert-scene-time__figure', 'ert-scene-time__more');
        expect(cascade([...header, total], ['flex-shrink']).won['flex-shrink']).toBe('0');
        expect(cascade([...header, detail], ['flex-shrink']).won['flex-shrink']).not.toBe('0');
    });
});

describe('Instrument Panel dialogs', () => {
    it('hide Obsidian\'s own empty title bar', () => {
        const header = [...modalChain('theme-dark', [], []).slice(0, -1), cascadeNode('div', 'modal-header')];
        expect(cascade(header, ['display']).won.display).toBe('none');
    });

    it('give content holding a top bar the 20px inset, and only that content', () => {
        const props = ['padding', 'gap', '--ert-modal-inset'];
        const barred = cascade(modalChain('theme-dark', [], ['ert-has-modal-bar']), props).won;
        expect(barred).toMatchObject({ padding: '0 var(--ert-modal-inset)', gap: 'var(--ert-gap-md)', '--ert-modal-inset': '20px' });
        expect(cascade(modalChain('theme-dark', [], []), props).won['--ert-modal-inset']).toBeUndefined();
        const zoned = cascade(modalChain('theme-dark', [], ['ert-has-modal-bar', 'ert-modal-container--zoned']), props).won;
        expect(zoned.padding).not.toBe('0 var(--ert-modal-inset)');
    });

    it('size the Book setup Home time zone control for a zone name', () => {
        const control = [...modalChain('theme-dark', ['ert-modal--book-setup'], []),
            cascadeNode('div', 'setting-item'), cascadeNode('div', 'setting-item-control', 'ert-book-setup__zone-control')];
        expect(cascade(control, ['flex']).won.flex).toBe('0 0 220px');
    });
});

describe('Pulse dialog', () => {
    const option = (...state: string[]) => [...modalChain('theme-dark', [], ['ert-scene-analysis-modal']), cascadeNode('label', 'ert-pulse-mode-option', ...state)];

    it('tints the checked mode card and rings the keyboard-focused one', () => {
        expect(cascade(option('is-checked'), ['border-left-color']).won['border-left-color']).toBe('var(--interactive-accent)');
        expect(cascade(option(), ['border-left-color']).won['border-left-color']).not.toBe('var(--interactive-accent)');
        expect(cascade(option('is-focus-visible'), ['outline']).won.outline).toBe('2px solid var(--interactive-accent)');
        expect(cascade(option(), ['outline']).won.outline).toBeUndefined();
    });

    it('lays the end-of-run tallies out from the left', () => {
        const note = (...state: string[]) => [...modalChain('theme-dark', [], []), cascadeNode('div', 'ert-pulse-ruler-note', ...state)];
        expect(cascade(note('ert-pulse-ruler-note--tally'), ['justify-content', 'gap']).won)
            .toMatchObject({ 'justify-content': 'flex-start', gap: 'var(--ert-gap-lg)' });
        expect(cascade(note(), ['justify-content']).won['justify-content']).toBe('space-between');
    });

    it('outlines a pressed tile in the text colour, over the scanning outline', () => {
        const tile = (...state: string[]) => [...modalChain('theme-dark', [], []), cascadeNode('div', 'ert-pulse-ruler-item', ...state)];
        expect(cascade(tile('ert-is-active', 'ert-is-pressed'), ['outline']).won.outline).toBe('2px solid var(--text-normal)');
        expect(cascade(tile('ert-is-active'), ['outline']).won.outline).toBe('2px solid var(--interactive-accent)');
    });
});

describe('Settings', () => {
    it('puts space above each titled sharing-details zone', () => {
        const zone = (...state: string[]) => [...settingsRoot(), cascadeNode('div', 'ert-sharing-details'), cascadeNode('div', 'ert-sharing-details__zone', ...state)];
        expect(cascade(zone('ert-sharing-details__zone--titled'), ['margin-top']).won['margin-top']).toBe('var(--ert-pad-md)');
        expect(cascade(zone(), ['margin-top']).won['margin-top']).toBeUndefined();
    });

    it('dims a Community checkbox while it is disabled', () => {
        const label = (...state: string[]) => [...settingsRoot(), cascadeNode('label', 'ert-community-checkbox', ...state)];
        expect(cascade(label('is-disabled'), ['opacity', 'cursor']).won).toMatchObject({ opacity: '0.55', cursor: 'not-allowed' });
        expect(cascade(label(), ['cursor']).won.cursor).toBe('pointer');
    });

    it('stacks an Advanced toggle row that also holds a dropdown or folder chips in a narrow panel', () => {
        const row = (...state: string[]) => [...settingsRoot(), cascadeNode('div', 'ert-adv-panel'),
            cascadeNode('div', 'setting-item', 'ert-adv-row', 'mod-toggle', ...state)];
        for (const mark of ['ert-adv-row--select', 'ert-setting--with-chips']) {
            expect(cascade(row(mark), ['grid-template-columns']).won['grid-template-columns']).toBe('minmax(0, 1fr)');
            const control = [...row(mark), cascadeNode('div', 'setting-item-control')];
            expect(cascade(control, ['justify-self']).won['justify-self']).toBe('start');
        }
        expect(cascade(row(), ['grid-template-columns']).won['grid-template-columns']).not.toBe('minmax(0, 1fr)');
    });
});

describe('Markers sidebar', () => {
    it('stops a scrolled-to card below the wheel only while the wheel shows', () => {
        const entry = (...state: string[]) => [cascadeNode('html'), cascadeNode('body', 'theme-dark'),
            cascadeNode('div', 'ert-marker-sidebar', ...state), cascadeNode('div', 'ert-marker-entry')];
        const card = entry('ert-marker-sidebar--wheel');
        const sidebar = card.slice(0, -1);
        const svg = [...sidebar, cascadeNode('div', 'ert-marker-wheel'), cascadeNode('svg', 'ert-studio-wheel-svg', 'ert-marker-wheel-svg')];
        expect(cascade(sidebar, ['--ert-marker-wheel-size']).won['--ert-marker-wheel-size']).toBe('min(240px, 30vh)');
        expect(cascade(svg, ['max-width']).won['max-width']).toBe('var(--ert-marker-wheel-size)');
        expect(cascade(card, ['scroll-margin-top']).won['scroll-margin-top'])
            .toBe('calc(var(--ert-marker-wheel-size) + var(--size-4-8))');
        expect(cascade(entry(), ['scroll-margin-top']).won['scroll-margin-top']).toBeUndefined();
    });
});
