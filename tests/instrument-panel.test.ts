import { describe, expect, it } from 'vitest';
import { cascade, cascadeNode, modalChain } from './helpers/cssCascade';

for (const theme of ['theme-light', 'theme-dark'] as const) {
    describe(`Instrument Panel in ${theme}`, () => {
        it('keeps the title and context in one 48px bar on forms and workbenches', () => {
            for (const body of [[], ['ert-scene-analysis-modal'], ['ert-timeline-audit-modal'], ['ert-modal-container--zoned']]) {
                const bar = modalChain(theme, [], body, ['ert-modal-header']);
                expect(cascade(bar, ['position', 'top', 'min-height', 'flex-direction']).won).toMatchObject({
                    position: 'sticky', top: '0', 'min-height': '48px', 'flex-direction': 'row',
                });
                const title = [...bar, cascadeNode('div', 'ert-modal-title')];
                expect(cascade(title, ['font-size', 'order']).won).toMatchObject({ 'font-size': '16px', order: '-1' });
            }
        });

        it('centers both Obsidian close controls, including below the bug report grip', () => {
            for (const name of ['modal-header-button', 'modal-close-button']) {
                for (const grip of [true, false]) {
                    const shell = modalChain(theme, grip ? ['ert-bug-report-shell'] : [], []).slice(0, -1);
                    const close = [...shell, cascadeNode('div', name)];
                    expect(cascade(close, ['top', 'translate']).won).toMatchObject({
                        top: grip ? '48px' : '24px', translate: '0 -50%',
                    });
                }
            }
        });

        it('pins outer actions while leaving inner controls in the scrolling content', () => {
            for (const name of ['ert-modal-actions', 'ert-scene-when__footer', 'ert-timeline-audit-footer', 'ert-gossamer-footer']) {
                const actions = modalChain(theme, [], [], [name]);
                expect(cascade(actions, ['position', 'bottom']).won).toMatchObject({ position: 'sticky', bottom: '0' });
            }
            const inner = modalChain(theme, [], [], ['ert-panel'], ['ert-modal-actions']);
            expect(cascade(inner, ['position']).won.position).not.toBe('sticky');
        });
    });
}
