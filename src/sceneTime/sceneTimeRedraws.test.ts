import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';

/**
 * Scene time strips redraw only where a note's time changed (Eric, 2026-12-01: "i don't like excessive
 * redraws that slow things down"). These count scans of a note, paragraph-kind passes and strip draws.
 */
const counts = { scans: 0, kinds: 0, strips: 0 };

vi.mock('./model', async importOriginal => {
    const real = await importOriginal<typeof import('./model')>();
    return { ...real, scanSceneTime: (source: string) => { counts.scans++; return real.scanSceneTime(source); } };
});
vi.mock('./timeStrip', async importOriginal => {
    const real = await importOriginal<typeof import('./timeStrip')>();
    return {
        ...real,
        lineKinds: (source: string, lines: ReadonlySet<number>) => { counts.kinds++; return real.lineKinds(source, lines); },
        drawRenderedStrip: () => { counts.strips++; },
        followReading: () => ({ update: () => {}, release: () => {} }),
    };
});
vi.mock('../utils/domTooltip', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), setTooltip: () => {} }));

import { SceneTimeService, SNAPSHOT_CACHE_SIZE } from './SceneTimeService';
import { renderReadingTime } from './readingRuler';
import { WritingStudioView } from '../writingStudio/WritingStudioView';

/** A scene of 100 paragraphs, a blank line between each; some name a time. */
function note(name: string): string {
    return Array.from({ length: 100 }, (_, i) => i % 7 === 0
        ? `Two hours later, ${name} reaches paragraph ${i}.`
        : `"Quiet," she said in ${name}, paragraph ${i}.`).join('\n\n');
}

function book(size: number) {
    const frontmatter = new Map<string, Record<string, unknown>>();
    const files = Array.from({ length: size }, (_, i) => Object.assign(Object.create(TFile.prototype), { path: `Book/${i}.md` }) as TFile);
    const saved = new Map(files.map((file, i) => [file.path, note(`scene ${i}`)]));
    const plugin = {
        settings: {},
        app: {
            vault: {
                adapter: { exists: async () => false },
                cachedRead: async (file: TFile) => saved.get(file.path)!,
                getAbstractFileByPath: (path: string) => files.find(file => file.path === path) ?? null,
            },
            metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: { Class: 'Scene', ...frontmatter.get(file.path) } }) },
            workspace: { iterateAllLeaves: () => {} },
        },
    } as unknown as RadialTimelinePlugin;
    const service = new SceneTimeService(plugin);
    return { plugin, service, files, saved, setWhen: (file: TFile, When: string) => frontmatter.set(file.path, { When }) };
}

/** Reading view of a note, one rendered section per paragraph, as Obsidian calls the post-processor. */
async function readingView(service: SceneTimeService, file: TFile): Promise<void> {
    const scroller = { getBoundingClientRect: () => ({ top: 0 }), removeClass: () => {}, addClass: () => {} };
    for (let i = 0; i < 100; i++) {
        const rail = { empty: () => {}, hidden: false, className: '', addEventListener: () => {}, remove: () => {} };
        const el = { addClass: () => {}, removeClass: () => {}, toggleClass: () => {}, createDiv: () => rail, closest: () => scroller, ownerDocument: { defaultView: null } };
        const ctx = {
            sourcePath: file.path,
            getSectionInfo: () => ({ lineStart: i * 2, lineEnd: i * 2, text: '' }),
            addChild: (child: { load: () => void }) => child.load(),
        };
        await renderReadingTime(service, el as unknown as HTMLElement, ctx as never); // SAFE: only sourcePath, getSectionInfo and addChild are read.
    }
}

interface StudioEntry { source: string | null; stamp: string | null }
interface StudioInternals {
    sceneTimeChanged(change: ReadonlySet<string> | null): void;
    drawTimeStrip(file: TFile, entry: StudioEntry): void;
}

/** Writing Studio with every scene of the book rendered; its strip drawing is counted, not drawn. */
function writingStudio(b: ReturnType<typeof book>) {
    const view = Object.create(WritingStudioView.prototype) as StudioInternals;
    const drawn: string[] = [];
    const rendered = new Map<number, StudioEntry>(b.files.map((file, index) => [index, { source: b.saved.get(file.path)!, stamp: null }]));
    const details = vi.fn();
    Object.assign(view, {
        book: { scenes: b.files.map((file, index) => ({ index, path: file.path })) },
        plugin: { ...b.plugin, sceneTime: b.service },
        app: b.plugin.app,
        rendered,
        proseTimers: new Map<string, number>(),
        current: 0,
        renderDetails: details,
        redrawTimeStrips: () => { for (const [index, entry] of rendered) view.drawTimeStrip(b.files[index], entry); },
        drawTimeStrip: (file: TFile, entry: StudioEntry) => {
            entry.stamp = b.service.stamp(file);
            b.service.snapshot(file, entry.source!);
            drawn.push(file.path);
        },
    });
    b.service.subscribe(change => view.sceneTimeChanged(change));
    return { view, drawn, details, rendered };
}

describe('Scene time strips redraw only where time changed', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        counts.scans = 0; counts.kinds = 0; counts.strips = 0;
    });
    afterEach(() => vi.useRealTimers());
    const settle = (): void => { vi.advanceTimersByTime(200); };
    const reset = (): void => { counts.scans = 0; counts.kinds = 0; counts.strips = 0; };

    it.each([false, true])('holds the current paragraph when a prior marker appears and leaves (native anchoring %s)', native => {
        const b = book(3);
        const viewport = { scrollTop: 500 };
        let markerHeight = 0;
        const setHeight = (height: number) => {
            if (native) viewport.scrollTop += height - markerHeight;
            markerHeight = height;
        };
        const top = () => 520 + markerHeight - viewport.scrollTop;
        const visibleScenes = new Set<number>();
        const above = { source: 'Landing.', revision: 0, prose: {
            querySelectorAll: () => markerHeight ? [{ remove: () => setHeight(0) }] : [],
        } };
        const current = { section: { isConnected: true, getBoundingClientRect: () => ({ top: top() }) }, revision: 1 };
        const view = Object.assign(Object.create(WritingStudioView.prototype), {
            current: 2, mode: 'time', book: { scenes: b.files }, visibleScenes,
            mainEl: viewport, app: b.plugin.app, marginRevision: 1,
            rendered: new Map<number, unknown>([[0, above], [2, current]]),
            drawTimeStrip: () => { above.revision = 1; setHeight(64); },
        }) as { updateWindow(): void };
        visibleScenes.add(0);
        view.updateWindow();
        expect([markerHeight, top(), viewport.scrollTop]).toEqual([64, 20, 564]);
        visibleScenes.delete(0);
        view.updateWindow();
        expect([markerHeight, top(), viewport.scrollTop]).toEqual([0, 20, 500]);
    });

    it('reads a 100-paragraph note once for all of its Reading view sections', async () => {
        const b = book(2);
        await readingView(b.service, b.files[0]);
        expect(counts).toEqual({ scans: 1, kinds: 1, strips: 100 });

        // Another note changed, or this one without a change to its time: nothing is redrawn or read.
        reset();
        b.service.scheduleRefresh(b.files[1].path);
        settle();
        b.service.scheduleRefresh(b.files[0].path);
        settle();
        expect(counts).toEqual({ scans: 0, kinds: 0, strips: 0 });

        // Its When changed: each section redraws, from one read of the note.
        b.setWhen(b.files[0], '2085-04-21T17:00:00');
        b.service.scheduleRefresh(b.files[0].path);
        settle();
        expect(counts).toEqual({ scans: 1, kinds: 1, strips: 100 });

        // A setting changed: every section redraws, and the note is not read again.
        reset();
        b.service.scheduleRefreshAll();
        settle();
        expect(counts).toEqual({ scans: 0, kinds: 0, strips: 100 });
    });

    it('in Writing Studio, a change to scene A redraws A only, and a keystroke in A redraws nothing', () => {
        const b = book(60);
        const studio = writingStudio(b);
        studio.view.sceneTimeChanged(null);
        expect(studio.drawn).toHaveLength(60);
        studio.details.mockClear();

        // Typing in A's note: the studio shows A as last saved, so nothing changes there.
        studio.drawn.length = 0;
        reset();
        const live = `${b.saved.get(b.files[0].path)!}x`;
        b.service.snapshot(b.files[0], live);
        b.service.paragraphKinds(b.files[0], live);
        b.service.scheduleRefresh(b.files[0].path);
        settle();
        expect(studio.drawn).toEqual([]);
        expect(counts.scans).toBe(1); // the editor's own read of what was typed
        expect(studio.details).not.toHaveBeenCalled();

        // A's When changed: A redraws, and the details card follows A, the scene being read.
        b.setWhen(b.files[0], '2085-04-21T17:00:00');
        b.service.scheduleRefresh(b.files[0].path);
        settle();
        expect(studio.drawn).toEqual([b.files[0].path]);
        expect(studio.details).toHaveBeenCalledTimes(1);

        // Scene B's When changed: B redraws, A does not, and the details card stays.
        studio.drawn.length = 0;
        b.setWhen(b.files[1], '2085-04-22T09:00:00');
        b.service.scheduleRefresh(b.files[1].path);
        settle();
        expect(studio.drawn).toEqual([b.files[1].path]);
        expect(studio.details).toHaveBeenCalledTimes(1);
    });

    it('one keystroke reads the note typed in once, with Writing Studio and Reading view open', async () => {
        const b = book(60);
        const studio = writingStudio(b);
        studio.view.sceneTimeChanged(null);
        await readingView(b.service, b.files[1]);
        let live = b.saved.get(b.files[0].path)!;
        let editorSnapshot = b.service.snapshot(b.files[0], live);
        // The note editor's own notice handling (editorRuler.ts): redraw only when its snapshot changed.
        let editorRedraws = 0;
        b.service.subscribe(change => {
            if (change !== null && (!change.has(b.files[0].path) || b.service.snapshot(b.files[0], live) === editorSnapshot)) return;
            editorRedraws++;
        });
        reset();
        studio.drawn.length = 0;
        live = `${live}x`;
        editorSnapshot = b.service.snapshot(b.files[0], live);
        b.service.paragraphKinds(b.files[0], live);
        b.service.scheduleRefresh(b.files[0].path);
        settle();
        expect({ ...counts, studio: studio.drawn.length, editor: editorRedraws }).toEqual({ scans: 1, kinds: 1, strips: 0, studio: 0, editor: 0 });
    });

    it('keeps every scene of a long book, dropping the least recently used first', () => {
        const b = book(SNAPSHOT_CACHE_SIZE + 1);
        const read = (index: number): void => { b.service.snapshot(b.files[index], b.saved.get(b.files[index].path)!); };
        for (let i = 0; i < SNAPSHOT_CACHE_SIZE; i++) read(i);
        for (let i = 0; i < SNAPSHOT_CACHE_SIZE; i++) read(i);
        expect(counts.scans).toBe(SNAPSHOT_CACHE_SIZE);
        // Scene 0 was read last of all; one more scene drops scene 1, not scene 0.
        read(0);
        read(SNAPSHOT_CACHE_SIZE);
        reset();
        read(0);
        expect(counts.scans).toBe(0);
        read(1);
        expect(counts.scans).toBe(1);
    });
});
