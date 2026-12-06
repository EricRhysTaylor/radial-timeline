import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';

const bookRingColors = vi.fn(async () => new Map());
vi.mock('../timetable/canvasBookCards', () => ({ bookRingColors: () => bookRingColors() }));
vi.mock('../timetable/timetableModel', () => ({ buildTableRow: () => ({ subplots: ['Main Plot'] }) }));

const { SceneTimeService } = await import('./SceneTimeService');

type Handler = (...args: unknown[]) => void;

/** A service with its vault and metadata events captured, so a test can fire them as Obsidian would. */
function fixture(files: string[] = ['Book/1 Arrival.md']) {
    const handlers = new Map<string, Handler>();
    const on = (source: string) => (name: string, handler: Handler) => { handlers.set(`${source}:${name}`, handler); return {}; };
    const plugin = {
        settings: { books: [{ id: 'book-1', title: 'The Moth Atlas', sourceFolder: 'Book' }] },
        app: {
            vault: { adapter: {}, on: on('vault'), getMarkdownFiles: () => files.map(path => note(path)) },
            metadataCache: { on: on('metadata'), getFileCache: () => ({ frontmatter: { Class: 'Scene', Subplot: 'Main Plot' } }) },
            workspace: { on: on('workspace'), iterateAllLeaves: () => {} }
        }
    } as unknown as RadialTimelinePlugin;
    const note = (path: string) => Object.assign(Object.create(TFile.prototype), { path, basename: path.split('/').pop()!.replace(/\.md$/, '') }) as TFile;
    const service = new SceneTimeService(plugin);
    service.load();
    const fire = (event: string, ...args: unknown[]) => handlers.get(event)!(...args);
    return { service, note, fire };
}

describe('Scene time ring colors follow the book', () => {
    beforeEach(() => bookRingColors.mockClear());

    it('reads the colors once while nothing changes', async () => {
        const f = fixture();
        const scene = f.note('Book/1 Arrival.md');
        await f.service.sceneColor(scene);
        await f.service.sceneColor(scene);
        expect(bookRingColors).toHaveBeenCalledTimes(1);
    });

    it('reads them again after a scene note is deleted', async () => {
        const f = fixture();
        const scene = f.note('Book/1 Arrival.md');
        await f.service.sceneColor(scene);
        f.fire('vault:delete', f.note('Book/2 The Ferry.md'));
        await f.service.sceneColor(scene);
        expect(bookRingColors).toHaveBeenCalledTimes(2);
    });

    it('reads them again after a scene note moves into or out of the book folder', async () => {
        const f = fixture();
        const scene = f.note('Book/1 Arrival.md');
        await f.service.sceneColor(scene);
        f.fire('vault:rename', f.note('Archive/2 The Ferry.md'), 'Book/2 The Ferry.md');
        await f.service.sceneColor(scene);
        expect(bookRingColors).toHaveBeenCalledTimes(2);
    });

    it('treats a new note at a deleted note\'s path as new', async () => {
        const f = fixture();
        const scene = f.note('Book/1 Arrival.md');
        const frontmatter = { Class: 'Scene', Subplot: 'Main Plot' };
        f.fire('metadata:changed', f.note('Book/2 The Ferry.md'), '', { frontmatter });
        f.fire('vault:delete', f.note('Book/2 The Ferry.md'));
        await f.service.sceneColor(scene);
        expect(bookRingColors).toHaveBeenCalledTimes(1);
        // A scene note made again at the same path, with the same properties, adds a scene to the book.
        f.fire('metadata:changed', f.note('Book/2 The Ferry.md'), '', { frontmatter });
        await f.service.sceneColor(scene);
        expect(bookRingColors).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['deleted', (f: ReturnType<typeof fixture>) => f.fire('vault:delete', f.note('Book/2 The Ferry.md'))],
        ['moved', (f: ReturnType<typeof fixture>) => f.fire('vault:rename', f.note('Archive/2 The Ferry.md'), 'Book/2 The Ferry.md')],
    ])('tells every open strip to redraw when another scene note is %s', (_, change) => {
        vi.useFakeTimers();
        try {
            const f = fixture();
            const heard = vi.fn();
            f.service.subscribe(heard);
            change(f);
            vi.advanceTimersByTime(200);
            // null means every note: a strip open on Book/1 Arrival.md reads its color again without a keystroke.
            expect(heard).toHaveBeenCalledWith(null);
        } finally {
            vi.useRealTimers();
        }
    });

    it('tells every open strip to redraw when another scene\'s Subplot changes', async () => {
        vi.useFakeTimers();
        try {
            // A strip open on Arrival has read the book's colors; The Ferry has not been saved this session.
            const f = fixture(['Book/1 Arrival.md', 'Book/2 The Ferry.md']);
            const ferry = f.note('Book/2 The Ferry.md');
            await f.service.sceneColor(f.note('Book/1 Arrival.md'));
            const heard = vi.fn();
            f.service.subscribe(heard);
            f.fire('metadata:changed', ferry, '', { frontmatter: { Class: 'Scene', Subplot: 'The Smugglers' } });
            vi.advanceTimersByTime(200);
            // null means every note: a strip open on Book/1 Arrival.md takes the book's new colors without a keystroke.
            expect(heard).toHaveBeenCalledWith(null);
        } finally {
            vi.useRealTimers();
        }
    });

    it('redraws only the saved note\'s strip when an autosave changes only prose', async () => {
        vi.useFakeTimers();
        try {
            const f = fixture(['Book/1 Arrival.md', 'Book/2 The Ferry.md']);
            const ferry = f.note('Book/2 The Ferry.md');
            await f.service.sceneColor(f.note('Book/1 Arrival.md'));
            const heard = vi.fn();
            f.service.subscribe(heard);
            // The same properties the color read saw: only the text changed.
            f.fire('metadata:changed', ferry, '', { frontmatter: { Class: 'Scene', Subplot: 'Main Plot' } });
            vi.advanceTimersByTime(200);
            expect(heard).toHaveBeenCalledTimes(1);
            expect([...(heard.mock.calls[0][0] as Set<string>)]).toEqual(['Book/2 The Ferry.md']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the colors through a save that changes only prose', async () => {
        const f = fixture();
        const scene = f.note('Book/1 Arrival.md');
        const frontmatter = { Class: 'Scene', Subplot: 'Main Plot' };
        f.fire('metadata:changed', scene, '', { frontmatter });
        await f.service.sceneColor(scene);
        f.fire('metadata:changed', scene, '', { frontmatter });
        await f.service.sceneColor(scene);
        expect(bookRingColors).toHaveBeenCalledTimes(1);
    });
});
