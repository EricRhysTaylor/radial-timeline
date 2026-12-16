/**
 * A dialog's top bar: the title bar (`ert-modal-header`), the onboarding top
 * bar or the manuscript workspace, created in `parent`, which is marked
 * `ert-has-modal-bar`. On an Instrument Panel dialog's content that mark gives
 * the content its 20px inset, so the bar can run edge to edge. A class, not
 * `:has()`: Obsidian's plugin scanner flags `:has()` for re-checking the
 * selector on every DOM change. Every such bar is made here, so the mark can't
 * be forgotten.
 */
export const MODAL_BAR_MARK = 'ert-has-modal-bar';

export function createModalBar(parent: HTMLElement, cls: string): HTMLElement {
    parent.addClass(MODAL_BAR_MARK);
    return parent.createDiv({ cls });
}
