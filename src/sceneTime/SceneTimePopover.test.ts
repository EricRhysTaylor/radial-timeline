import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownView, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { parseDuration } from '../utils/date';
import { amountText } from './cueForm';
import { closeCuePopover, cuePopoverPosition, liveSceneSource, openCuePopover } from './SceneTimePopover';
import { SceneTimeService } from './SceneTimeService';
import { createParagraphTick, createRenderedStrip } from './timeStrip';

// The popover's form and label are drawn by their own modules; here only its life is tested.
vi.mock('./cueForm', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), renderCueForm: vi.fn() }));
vi.mock('../utils/domTooltip', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), setAccessibleLabel: <T>(el: T) => el }));

/** Just enough of a DOM element for the popover and the strip, in Node. */
class FakeEl {
    children: FakeEl[] = [];
    parent: FakeEl | null = null;
    attrs: Record<string, string> = {};
    offsetWidth = 200;
    offsetHeight = 80;
    constructor(readonly ownerDocument: FakeDoc | null = null, readonly opts: { cls?: string; attr?: Record<string, string> } = {}) {
        Object.assign(this.attrs, opts.attr ?? {});
    }
    get isConnected(): boolean { return this.parent === null ? this.ownerDocument?.body === this : this.parent.isConnected; }
    private add(opts?: { cls?: string; attr?: Record<string, string> }): FakeEl {
        const child = new FakeEl(this.ownerDocument, opts);
        child.parent = this;
        this.children.push(child);
        return child;
    }
    createDiv(opts?: { cls?: string; attr?: Record<string, string> }): FakeEl { return this.add(opts); }
    createSpan(opts?: { cls?: string; attr?: Record<string, string> }): FakeEl { return this.add(opts); }
    createEl(_tag: string, opts?: { cls?: string; attr?: Record<string, string> }): FakeEl { return this.add(opts); }
    contains(node: unknown): boolean { return node === this || this.children.some(child => child.contains(node)); }
    remove(): void {
        if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
        this.parent = null;
    }
    addEventListener(): void {}
    setCssProps(): void {}
    toggleClass(): void {}
    style = { setProperty: () => undefined };
    querySelector(): null { return null; }
    focus(): void {}
    getBoundingClientRect() { return { left: 0, top: 0, right: 10, bottom: 10 }; }
}
class FakeDoc {
    body: FakeEl = new FakeEl(this);
    defaultView = { innerWidth: 1200, innerHeight: 800 };
    addEventListener(): void {}
    removeEventListener(): void {}
}

function scene(text = 'Two hours later, she arrives.') {
    let source = text;
    const leaves: unknown[] = [];
    const plugin = {
        settings: {},
        app: {
            vault: { adapter: { exists: async () => false }, cachedRead: async () => source, on: () => ({}) },
            metadataCache: { getFileCache: () => ({ frontmatter: { Class: 'Scene' } }), on: () => ({}) },
            workspace: { iterateAllLeaves: (fn: (leaf: unknown) => void) => leaves.forEach(fn), on: () => ({}) },
        },
    } as unknown as RadialTimelinePlugin;
    const file = Object.assign(Object.create(TFile.prototype), { path: 'Scenes/Test.md' }) as TFile;
    const service = new SceneTimeService(plugin);
    const doc = new FakeDoc();
    const view = doc.body.createDiv();
    const anchor = view.createSpan();
    const key = service.snapshot(file, source)!.cues[0].key;
    const open = (getter: () => string = () => source, at: FakeEl = anchor) =>
        openCuePopover(service, file, getter, key, at as unknown as HTMLElement);
    const popovers = () => doc.body.children.filter(child => child.opts.cls?.includes('ert-time-popover'));
    return { plugin, file, service, doc, view, anchor, open, popovers, leaves, setSource: (value: string) => { source = value; } };
}

afterEach(() => closeCuePopover());

describe('time mark popover', () => {
    const viewport = { width: 1600, height: 900 };
    const size = { width: 480, height: 160 };

    it('opens under the mark, its right edge on the mark’s right edge', () => {
        expect(cuePopoverPosition({ left: 1300, top: 500, right: 1484, bottom: 524 }, size, viewport)).toEqual({ left: 1004, top: 530 });
    });
    it('opens above the mark when there is no room below', () => {
        expect(cuePopoverPosition({ left: 1300, top: 800, right: 1484, bottom: 824 }, size, viewport)).toEqual({ left: 1004, top: 634 });
    });
    it('stays inside the window on the left', () => {
        expect(cuePopoverPosition({ left: 0, top: 100, right: 120, bottom: 124 }, size, viewport).left).toBe(8);
    });
});

describe('amount text', () => {
    it('uses the singular for one', () => {
        expect([1 / 60, 30 / 60, 1, 40, 60, 120, 90].map(amountText))
            .toEqual(['1 second', '30 seconds', '1 minute', '40 minutes', '1 hour', '2 hours', '90 minutes']);
    });
    it('uses the largest unit that fits, as the prose would', () => {
        expect([3 * 10080, 2 * 1440, 36 * 60, 1.5 * 365.25 * 1440, 2 * 30.44 * 1440].map(amountText))
            .toEqual(['3 weeks', '2 days', '36 hours', '1.5 years', '2 months']);
    });
    it('reads back to the same amount when confirmed unchanged', () => {
        for (const minutes of [1 / 60, 1, 40, 90, 3 * 10080, 1.5 * 365.25 * 1440, 2 * 30.44 * 1440]) {
            expect(parseDuration(amountText(minutes))! / 60000).toBeCloseTo(minutes, 6);
        }
    });
});

describe('a time mark\'s popover is closed with what opened it', () => {
    it('closes when Scene time unloads with the plugin', () => {
        const f = scene();
        f.service.load();
        f.open();
        expect(f.popovers()).toHaveLength(1);
        f.service.unload();
        expect(f.popovers()).toHaveLength(0);
    });

    it('a closing view closes only a popover whose mark is inside it', () => {
        const f = scene();
        const other = f.doc.body.createDiv();
        f.open();
        closeCuePopover(other as unknown as Node);
        expect(f.popovers()).toHaveLength(1);
        closeCuePopover(f.view as unknown as Node);
        expect(f.popovers()).toHaveLength(0);
    });
});

describe('a popover checks its phrase against the note as it is now', () => {
    it('reads an open editor\'s text, else the text last read', () => {
        const f = scene();
        const source = liveSceneSource(f.plugin.app, f.file, () => 'as last read');
        expect(source()).toBe('as last read');
        f.leaves.push({ view: Object.assign(Object.create(MarkdownView.prototype), { file: f.file, getViewData: () => 'as typed' }) });
        expect(source()).toBe('as typed');
    });

    it('closes once its phrase is gone from the note', () => {
        vi.useFakeTimers();
        try {
            const f = scene();
            let saved = 'Two hours later, she arrives.';
            f.open(liveSceneSource(f.plugin.app, f.file, () => saved));
            saved = 'She arrives.';
            // Another note's change leaves it open; its own note's closes it.
            f.service.scheduleRefresh('Scenes/Other.md');
            vi.runAllTimers();
            expect(f.popovers()).toHaveLength(1);
            f.service.scheduleRefresh(f.file.path);
            vi.runAllTimers();
            expect(f.popovers()).toHaveLength(0);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('the time strip beside rendered prose', () => {
    it('is never aria-hidden: its time marks are buttons a keyboard reaches', () => {
        const strip = createRenderedStrip(new FakeEl(new FakeDoc()) as unknown as HTMLElement) as unknown as FakeEl;
        expect(strip.attrs['aria-hidden']).toBeUndefined();
    });

    it('hides only its drawn ticks from a screen reader', () => {
        const tick = createParagraphTick(new FakeEl(new FakeDoc()) as unknown as HTMLElement, 'paragraph', false, 'plain') as unknown as FakeEl;
        expect(tick.attrs['aria-hidden']).toBe('true');
    });
});
