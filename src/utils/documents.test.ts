import { describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { bindToAllDocuments, listenOn } from './documents';

// A plugin with a main window and pop-out windows that open and close.
function fakePlugin() {
    const main = { name: 'main' } as unknown as Document;
    const handlers = new Map<string, (win: { doc: Document }) => void>();
    const unloads: Array<() => void> = [];
    const plugin = {
        app: { workspace: {
            rootSplit: { doc: main },
            iterateAllLeaves: () => {},
            onLayoutReady: (callback: () => void) => callback(),
            on: (name: string, callback: (win: { doc: Document }) => void) => { handlers.set(name, callback); return {}; },
        } },
        registerEvent: () => {},
        register: (callback: () => void) => unloads.push(callback),
    } as unknown as Plugin;
    return { plugin, main, open: (doc: Document) => handlers.get('window-open')!({ doc }), close: (doc: Document) => handlers.get('window-close')!({ doc }), unload: () => unloads.forEach(callback => callback()) };
}

describe('binding to every window', () => {
    it('lets go of a pop-out window when it closes', () => {
        const { plugin, main, open, close, unload } = fakePlugin();
        const cleanups = new Map<Document, ReturnType<typeof vi.fn>>();
        bindToAllDocuments(plugin, doc => { const cleanup = vi.fn(); cleanups.set(doc, cleanup); return cleanup; });
        const popout = { name: 'popout' } as unknown as Document;
        open(popout);
        open(popout);
        expect([...cleanups.keys()]).toEqual([main, popout]);
        close(popout);
        expect(cleanups.get(popout)).toHaveBeenCalledOnce();
        expect(cleanups.get(main)).not.toHaveBeenCalled();
        unload();
        expect(cleanups.get(main)).toHaveBeenCalledOnce();
        expect(cleanups.get(popout)).toHaveBeenCalledOnce();
    });

    it('removes a listener it added', () => {
        const doc = { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as Document;
        const handler = () => {};
        listenOn(doc, 'scroll', handler, { capture: true })();
        expect(doc.removeEventListener).toHaveBeenCalledWith('scroll', handler, { capture: true });
    });
});
