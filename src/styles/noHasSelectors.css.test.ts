/**
 * Obsidian's plugin scanner warns on :has() ("can cause significant performance
 * issues due to broad selector invalidation"). These rules once used it; the code
 * that draws each element now stamps a class instead (see the TS tests beside
 * each dialog for the classes following state). This file checks two things:
 * no :has() is left in these style files, and each class still wins the same
 * properties the :has() rule set, so the look is unchanged.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, modalChain, type CascadeNode } from '../../tests/helpers/cssCascade';

const FILES = ['pulse.css', 'scene-when.css', 'markers.css', 'rt-ui.css'];

const settingsRoot = (): CascadeNode[] => [
    cascadeNode('html'),
    cascadeNode('body', 'theme-dark'),
    cascadeNode('div', 'ert-ui', 'ert-scope--settings', 'ert-settings-root'),
    cascadeNode('div', 'ert-settings-panel'),
];

describe('No :has() in the restyled files', () => {
    it.each(FILES)('%s has no :has() selector', file => {
        const css = readFileSync(resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).not.toMatch(/:has\(/);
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
