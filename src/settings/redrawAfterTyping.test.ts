import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../../tests/mocks/fakeDom';
import { ERT_DATA } from '../ui/classes';
import { redrawAfterTyping } from './redrawAfterTyping';

function panelWith(field: { type?: string; draft?: boolean } = {}) {
    const panel = new FakeElement('div');
    const input = panel.createEl('input', { type: field.type ?? 'text', attr: field.draft ? { [ERT_DATA.DRAFT]: 'true' } : {} });
    Object.assign(panel, { isConnected: true });
    Object.assign(input, { type: field.type ?? 'text' });
    return { panel, input, el: panel as unknown as HTMLElement }; // SAFE: the fake holds what redrawAfterTyping reads
}

function leave(panel: FakeElement, to: FakeElement | null): void {
    FakeElement.focused = to;
    panel.dispatch('focusout');
    vi.advanceTimersByTime(400);
}

describe('redrawAfterTyping', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis); });
    afterEach(() => { FakeElement.focused = null; vi.useRealTimers(); vi.unstubAllGlobals(); });

    it('draws at once when nobody types in the panel', () => {
        const { el } = panelWith();
        const redraw = vi.fn();
        redrawAfterTyping([el], redraw);
        expect(redraw).toHaveBeenCalledOnce();
    });

    it('waits while the author types, through every field of the panel, then draws once', () => {
        const { panel, input, el } = panelWith();
        const second = panel.createEl('input', { type: 'text' });
        Object.assign(second, { type: 'text' });
        input.focus();
        const older = vi.fn();
        const redraw = vi.fn();
        redrawAfterTyping([el], older);
        redrawAfterTyping([el], redraw);
        leave(panel, second);
        expect(redraw).not.toHaveBeenCalled();
        leave(panel, null);
        leave(panel, null);
        expect(redraw).toHaveBeenCalledOnce();
        expect(older).not.toHaveBeenCalled();
    });

    it('does not wait for a checkbox', () => {
        const { input, el } = panelWith({ type: 'checkbox' });
        input.focus();
        const redraw = vi.fn();
        redrawAfterTyping([el], redraw);
        expect(redraw).toHaveBeenCalledOnce();
    });

    it('keeps text that a button beside the field still has to save', () => {
        const { panel, input, el } = panelWith({ draft: true });
        input.value = 'New beat';
        const redraw = vi.fn();
        redrawAfterTyping([el], redraw);
        leave(panel, null);
        expect(redraw).not.toHaveBeenCalled();
        input.value = '';
        leave(panel, null);
        expect(redraw).toHaveBeenCalledOnce();
    });

    it('drops the redraw of a panel that is gone', () => {
        const { panel, input, el } = panelWith();
        input.focus();
        const redraw = vi.fn();
        redrawAfterTyping([el], redraw);
        Object.assign(panel, { isConnected: false });
        leave(panel, null);
        expect(redraw).not.toHaveBeenCalled();
    });
});
