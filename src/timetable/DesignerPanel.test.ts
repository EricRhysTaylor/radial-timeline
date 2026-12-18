/*
 * Book Designer panel: a refresh that waits for the author to stop typing,
 * and pickers whose notes a refresh has since rebuilt.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../tests/mocks/obsidian.ts', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    const classes = ['BasesView', 'ButtonComponent', 'ColorComponent', 'DataAdapter', 'ExtraButtonComponent', 'Keymap', 'MarkdownRenderChild', 'MetadataCache', 'SliderComponent', 'TextAreaComponent', 'TextComponent', 'ToggleComponent', 'WorkspaceLeaf'];
    const functions = ['addIcon', 'arrayBufferToBase64', 'debounce', 'getIcon', 'getIconIds', 'parsePropertyId', 'requireApiVersion'];
    return {
        ...Object.fromEntries(classes.map(name => [name, class {}])),
        ...Object.fromEntries(functions.map(name => [name, () => undefined])),
        editorInfoField: {},
        ...actual,
    };
});

import { DesignerPanel } from './DesignerPanel';

class FakeInput {}

describe('Book Designer refresh while typing', () => {
    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(globalThis, 'HTMLInputElement');
    });

    it('runs the skipped refresh once the input loses focus', () => {
        vi.useFakeTimers();
        Object.assign(globalThis, { HTMLInputElement: FakeInput });
        const input = Object.assign(new FakeInput(), { instanceOf: (type: unknown) => type === FakeInput });
        const doc: { activeElement: unknown } = { activeElement: input };
        const handlers: Array<{ type: string; handler: (event: { relatedTarget: unknown }) => void }> = [];
        const refresh = vi.fn(async () => undefined);
        const panel = Object.assign(Object.create(DesignerPanel.prototype) as object, {
            state: { open: true },
            host: { ownerDocument: doc, contains: () => true },
            refresh,
            registerDomEvent: (_el: unknown, type: string, handler: (event: { relatedTarget: unknown }) => void) => { handlers.push({ type, handler }); },
        }) as unknown as { schedule(): void };

        panel.schedule();
        vi.advanceTimersByTime(200);
        expect(refresh).not.toHaveBeenCalled();

        // Focus moving to one of the Designer's own buttons waits: a redraw would remove the button mid-click.
        const button = {};
        doc.activeElement = button;
        for (const { type, handler } of handlers) if (type === 'focusout') handler({ relatedTarget: button });
        vi.advanceTimersByTime(200);
        expect(refresh).not.toHaveBeenCalled();

        doc.activeElement = null;
        for (const { type, handler } of handlers) if (type === 'focusout') handler({ relatedTarget: null });
        vi.advanceTimersByTime(200);
        expect(refresh).toHaveBeenCalledTimes(1);

        // A second skipped refresh reuses the same listener.
        doc.activeElement = input;
        panel.schedule();
        vi.advanceTimersByTime(200);
        expect(handlers.filter(entry => entry.type === 'focusout')).toHaveLength(1);
    });
});

describe('Book Designer pickers after a refresh', () => {
    it('selects the current copy of a note the picker opened with', () => {
        const file = { path: 'Book/1 Opening.md' };
        const stale = { id: 'scn_abcdef12', file };
        const fresh = { id: 'scn_abcdef12', file };
        const draw = vi.fn();
        const panel = Object.assign(Object.create(DesignerPanel.prototype) as object, {
            state: {},
            notes: [fresh],
            index: { rows: new Map([['scn_abcdef12', { key: 'scn_abcdef12', note: fresh }]]) },
            draw,
        }) as unknown as { choose(note: unknown): void; state: { selected?: string } };

        panel.choose(stale);
        expect(panel.state.selected).toBe('scn_abcdef12');
        expect(draw).toHaveBeenCalledOnce();
    });
});
