import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, matchComplexAt, modalChain, specificity, splitTop } from '../../tests/helpers/cssCascade';

/**
 * Some modal cards carry a coloured stripe on their left edge: each Scene time cue (its state colour)
 * and the error list during a scene pulse or Gossamer run (red). They are also cards, and card rules in
 * later files can outrank the stripe. The cascade helper works out the winning left edge the way the
 * browser does, and fails on any card rule it cannot decide, so a new card rule can't slip past.
 */

const LEFT_EDGE = ['border-left-color', 'border-left-width', 'border-left-style'];
const leftEdge = (won: Record<string, string>) => ({ color: won['border-left-color'], width: won['border-left-width'], style: won['border-left-style'] });

/** The cards as the modals build them (SceneTimeModal, SceneAnalysisProcessingModal, GossamerProcessingModal). */
const CASES = [
    {
        name: 'Scene time cue',
        modal: [], content: ['ert-manuscript-surface', 'ert-scene-time-modal'], wrapper: ['ert-card-stack'],
        target: ['ert-glass-card', 'ert-sub-card', 'ert-stack', 'ert-time-cue', 'ert-time-conflict'],
        color: 'var(--ert-time-color)',
    },
    {
        name: 'Scene pulse analysis error list',
        modal: ['ert-modal--scene-analysis-processing'], content: ['ert-scene-analysis-modal'], wrapper: ['ert-pulse-progress-body'],
        target: ['ert-pulse-error-list', 'ert-glass-card'],
        color: 'var(--text-error)',
    },
    {
        name: 'Gossamer analysis error list',
        modal: ['ert-modal--gossamer-processing'], content: ['ert-gossamer-processing-modal'], wrapper: ['ert-pulse-progress-body'],
        target: ['ert-pulse-error-list', 'ert-glass-card'],
        color: 'var(--text-error)',
    },
];

/** Every state SceneTimeModal can give a cue (cueState in src/sceneTime/model.ts). */
const CUE_STATES = ['detected', 'manual', 'confirmed', 'uncertain', 'backward', 'excluded', 'conflict'];

describe('Modal cards keep their coloured left stripe', () => {
    for (const theme of ['theme-dark', 'theme-light'] as const) {
        for (const c of CASES) {
            it(`${c.name}, ${theme}`, () => {
                const { won, undecided } = cascade(modalChain(theme, c.modal, c.content, c.wrapper, c.target), [...LEFT_EDGE, '--ert-time-color']);
                expect(undecided, 'rules this check cannot decide').toEqual([]);
                expect(leftEdge(won)).toEqual({ color: c.color, width: '3px', style: 'solid' });
            });
        }
    }

    it('every Scene time cue state sets the stripe colour', () => {
        const undecided: string[] = [];
        const missing = CUE_STATES.filter(state => {
            const chain = modalChain('theme-dark', [], ['ert-manuscript-surface', 'ert-scene-time-modal'], ['ert-card-stack'],
                ['ert-glass-card', 'ert-sub-card', 'ert-stack', 'ert-time-cue', `ert-time-${state}`]);
            const result = cascade(chain, ['--ert-time-color']);
            undecided.push(...result.undecided);
            return !result.won['--ert-time-color'];
        });
        expect(missing).toEqual([]);
        expect(undecided, 'rules this check cannot decide').toEqual([]);
    });

    it('the cascade check sees a card edge that does win', () => {
        // A plain section card in Book designer keeps its thin card edge: proves the check finds later card rules.
        const { won } = cascade(modalChain('theme-dark', [], ['ert-manuscript-surface'], ['ert-card-stack'], ['ert-glass-card', 'ert-sub-card']), LEFT_EDGE);
        expect(won['border-left-width']).toBe('1px');
    });

    it('the selector model handles :is(), :where() and :not()', () => {
        const chain = [cascadeNode('html'), cascadeNode('body', 'a'), cascadeNode('div', 'b', 'c')];
        expect(matchComplexAt(':is(.x, .a .b) ', chain, 2)).toBe(true);
        expect(matchComplexAt('.a :where(.c):not(.z, .y)', chain, 2)).toBe(true);
        expect(matchComplexAt('.a > .b:not(.c)', chain, 2)).toBe(false);
        expect(matchComplexAt('.b[data-x]', chain, 2)).toBe(null);
        expect(specificity(':is(.a .b, #x) .c')).toEqual([1, 1, 0]);
        expect(specificity(':where(.a .b) .c')).toEqual([0, 1, 0]);
        expect(splitTop(':is(.a, .b) .c, .d', ',')).toEqual([':is(.a, .b) .c', '.d']);
    });
});
