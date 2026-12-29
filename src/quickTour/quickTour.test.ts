/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { describe, expect, it, vi } from 'vitest';
import type { ItemView, Menu } from 'obsidian';
import { QuickTour } from './QuickTour';
import { enclosingBox, intersection, placeCard, type Box } from './tourLayout';
import { inquirySteps, timelineSteps, type TourStep } from './tourSteps';

const shown = vi.hoisted(() => [] as unknown[]);
vi.mock('../../tests/mocks/obsidian', async original => ({
    ...await original<typeof import('obsidian')>(),
    setIcon: () => undefined,
    Notice: class { constructor(message: unknown) { shown.push(message); } },
}));
vi.mock('../utils/domTooltip', () => ({ setAccessibleLabel: () => undefined }));
vi.mock('../i18n', () => ({ t: (key: string) => key.split('.').pop() }));

function pane(...hidden: string[]) {
    const element = {
        getBoundingClientRect: () => ({ width: 16, height: 24 }),
        ownerDocument: { defaultView: { getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }) } }
    };
    return { querySelectorAll: (s: string) => s.includes('data-runtime-view') || hidden.some(token => s.includes(token)) ? [] : [element], ...element } as unknown as HTMLElement;
}

describe('Quick Tour', () => {
    it('activates the chosen background tab before starting the pane menu tour', () => {
        const leaf = {};
        const calls: string[] = [];
        const workspace = {
            getActiveViewOfType: () => null,
            setActiveLeaf: (target: unknown) => {
                expect(target).toBe(leaf);
                calls.push('activate');
            }
        };
        const view = { leaf, app: { workspace } } as unknown as ItemView;
        const tour = new QuickTour(view, 'inquiry', () => []);
        vi.spyOn(tour, 'start').mockImplementation(() => { calls.push('start'); });
        const item = {
            setTitle: () => item,
            setIcon: () => item,
            setSection: () => item,
            onClick: (action: () => void) => action()
        };
        tour.addMenu({ addItem: (add: (button: typeof item) => void) => add(item) } as unknown as Menu);
        expect(calls).toEqual(['activate', 'start']);
    });

    it('cancels pending work in its original window after a move or detachment', () => {
        for (const next of [null, { clearTimeout: vi.fn(), cancelAnimationFrame: vi.fn() }]) {
            const win = {
                setTimeout: () => 7, requestAnimationFrame: () => 8,
                clearTimeout: vi.fn(), cancelAnimationFrame: vi.fn()
            };
            const doc = { defaultView: win as object | null };
            const view = {
                containerEl: { ownerDocument: doc },
                app: { workspace: { getActiveViewOfType: () => view, on: vi.fn() } },
                registerEvent: vi.fn()
            } as unknown as ItemView;
            const tour = new QuickTour(view, 'timeline', () => []);
            tour.mount();
            tour.start();
            doc.defaultView = next;
            tour.close();
            expect(win.clearTimeout).toHaveBeenCalledWith(7);
            expect(win.cancelAnimationFrame).toHaveBeenCalledWith(8);
            if (next) expect(next.clearTimeout).not.toHaveBeenCalled();
        }
    });

    it('waits for an open dialog, an unfinished timeline and a move to another window before inviting, then stops', () => {
        const timers: (() => void)[] = [];
        let changed = () => undefined as void;
        class Observer { constructor(run: () => void) { changed = run; } observe() {} disconnect() {} }
        const window = () => ({ setTimeout: (run: () => void) => timers.push(run), clearTimeout: vi.fn(), MutationObserver: Observer });
        const doc = { defaultView: window(), querySelector: () => dialog };
        let dialog: object | null = {};
        let steps: TourStep[] = [];
        const saved = vi.fn();
        const app = { workspace: { getActiveViewOfType: () => view, on: vi.fn() }, loadLocalStorage: () => null, saveLocalStorage: saved };
        const view = { containerEl: { ownerDocument: doc }, app, registerEvent: vi.fn() } as unknown as ItemView;
        const tour = new QuickTour(view, 'timeline', () => steps);
        const invite = vi.spyOn(tour as unknown as { invite(): void }, 'invite').mockImplementation(() => undefined);
        const wait = () => { expect(timers).toHaveLength(1); timers.shift()!(); };
        tour.mount();
        wait(); // The release notes are open.
        dialog = null;
        wait(); // The timeline is not drawn yet.
        steps = [{}, {}, {}] as TourStep[];
        changed();
        doc.defaultView = window();
        wait(); // The pane moved to a pop-out window.
        expect(invite).not.toHaveBeenCalled();
        wait();
        expect(invite).toHaveBeenCalledOnce();
        expect(timers).toHaveLength(0);
    });

    it('leaves an empty timeline alone until its content changes', () => {
        const timers: (() => void)[] = [];
        const watching = new Set<() => void>();
        class Observer {
            constructor(private changed: () => void) {}
            observe() { watching.add(this.changed); }
            disconnect() { watching.delete(this.changed); }
        }
        const win = { setTimeout: (run: () => void) => timers.push(run), clearTimeout: vi.fn(), MutationObserver: Observer };
        const doc = { defaultView: win, querySelector: () => null };
        const app = { workspace: { getActiveViewOfType: () => view, on: vi.fn() }, loadLocalStorage: () => null, saveLocalStorage: vi.fn() };
        const view = { containerEl: { ownerDocument: doc }, app, registerEvent: vi.fn() } as unknown as ItemView;
        let steps = [{}] as TourStep[];
        const tour = new QuickTour(view, 'timeline', () => steps);
        const invite = vi.spyOn(tour as unknown as { invite(): void }, 'invite').mockImplementation(() => undefined);
        tour.mount();
        timers.shift()!();
        expect(timers).toHaveLength(0);
        steps = [{}, {}, {}] as TourStep[];
        for (const changed of [...watching]) changed();
        expect(watching.size).toBe(0);
        timers.shift()!();
        expect(invite).toHaveBeenCalledOnce();
        expect(timers).toHaveLength(0);
        tour.mount();
        steps = [];
        timers.shift()!();
        expect(watching.size).toBe(1);
        tour.close();
        expect(watching.size).toBe(0);
    });

    it('builds the invitation in the main window, the only kind of content a notice accepts from a pop-out pane', () => {
        const button = () => ({ createEl: button, createDiv: button, setAttribute: vi.fn() });
        const main = button();
        const popOut = button();
        vi.stubGlobal('window', { createFragment: () => main });
        const doc = { win: { createFragment: () => popOut } };
        const view = { containerEl: { ownerDocument: doc } } as unknown as ItemView;
        shown.length = 0;
        (new QuickTour(view, 'timeline', () => []) as unknown as { invite(): void }).invite();
        vi.unstubAllGlobals();
        expect(shown).toEqual([main]);
    });

    it('points to visible questions when earlier slots are hidden', () => {
        const root = pane();
        const hidden = { getBoundingClientRect: () => ({ width: 0, height: 0 }) };
        const visible = { getBoundingClientRect: () => ({ width: 12, height: 12 }) };
        const lookup = root.querySelectorAll;
        Object.assign(root, { querySelectorAll: (s: string) => s === '.inq-zone-dot' ? [hidden, visible] : lookup(s) });
        expect(inquirySteps(root, false, false).find(s => s.id === 'question')?.target).toBe(visible);
    });

    it('pairs each key with its own panel and keeps the tour beside a tall key', () => {
        const root = pane('welcome');
        const lookup = root.querySelectorAll;
        const rings = {}, legend = {};
        Object.assign(root, { querySelectorAll: (s: string) => s === '.ert-timeline-subplot-key' ? [rings]
            : s === '.ert-timeline-legend' ? [legend] : lookup(s) });
        const steps = timelineSteps(root, 'narrative', false, true);
        expect(steps.find(s => s.id === 'rings')?.panel).toBe(rings);
        expect(steps.find(s => s.id === 'keys')?.panel).toBe(legend);
        expect(steps.find(s => s.id === 'drag')?.gestures?.map(g => g.label)).toEqual(['orderDrop', 'subplotDrag']);
        const area = enclosingBox({ left: 1021, top: 84, width: 24, height: 24 },
            { left: 990, top: 124, width: 330, height: 760 });
        expect(area).toEqual({ left: 990, top: 84, width: 330, height: 800 });
        const card = placeCard({ left: 10, top: 80, width: 1356, height: 942 }, area, 365, 200);
        expect(card.left + 365).toBeLessThan(area.left);
    });

    it('keeps the mode order in sync with the real keyboard mapping and explains separate keys', () => {
        const steps = timelineSteps(pane('welcome'), 'narrative', false, false);
        expect(steps.map(s => s.id)).toEqual(['modes','scene','rings','keys','drag','search','tools']);
        expect(steps[0].keys?.map(k => k.hint)).toEqual(['progressHint','narrativeHint','chronologueHint','gossamerHint']);
        expect(steps[2].body).toContain('characters');
        expect(steps[2].body).toContain('shift');
    });

    it('allows for hidden controls, Saga, and the change in Shift meaning', () => {
        const root = pane('welcome');
        const chrono = timelineSteps(root, 'chronologue', false, false);
        expect(chrono[2].body).toBe('ringHint');
        expect(chrono[3].body).toContain('chronoShift');
        expect(timelineSteps(root, 'gossamer', false, false).map(s => s.id)).not.toContain('rings');
        expect(timelineSteps(root, 'narrative', true, true)[0].keys).toBeUndefined();
        expect(timelineSteps(root, 'narrative', false, true)[1].body).toBe('sceneTouch');
        expect(timelineSteps(pane('welcome', 'scene-path'), 'narrative', false, false)[0].id).toBe('empty');
    });

    it('shows only gestures available in the current mode on tablets and desktop', () => {
        for (const touch of [true, false]) {
            const drag = (mode: string, saga = false) => timelineSteps(pane('welcome'), mode, saga, touch)
                .find(step => step.id === 'drag');
            expect(drag('narrative')?.gestures?.map(g => g.label)).toEqual(['orderDrop','subplotDrag']);
            expect(drag('chronologue')?.gestures?.map(g => g.label)).toEqual(['dateDrop','subplotDrag']);
            expect(drag('progress')?.gestures?.map(g => g.hint)).toEqual(['progressGesture']);
            expect(drag('gossamer')).toBeUndefined();
            expect(drag('narrative', true)).toBeUndefined();
        }
    });

    it('guides Inquiry without calling the engine and offers setup on an empty book', () => {
        expect(inquirySteps(pane(), false, false).map(s => s.id)).toEqual(['book','source','engine','lenses','question','findings']);
        expect(inquirySteps(pane(), true, false).map(s => s.id)).toEqual(['book','setup']);
        expect(inquirySteps(pane('inq-zone-dot'), false, true).map(s => s.id)).not.toContain('question');
    });

    it('clips anchors to the visible part of a split', () => {
        expect(intersection({ left: 48, top: 90, width: 80, height: 32 }, { left: 64, top: 40, width: 55, height: 54 }))
            .toEqual({ left: 64, top: 90, width: 55, height: 4 });
    });

    it('keeps the card and arrow inside narrow, offset and zoomed panes', () => {
        for (const width of [190, 370, 1100]) {
            for (const height of [170, 410, 780]) {
                const box = { left: 109, top: 42, width, height };
                for (const x of [0, 0.5, 1]) for (const y of [0, 0.5, 1]) {
                    const anchor: Box = { left: box.left + x * (width - 20), top: box.top + y * (height - 20), width: 20, height: 20 };
                    const w = Math.min(365, width);
                    const h = Math.min(280, height);
                    const pos = placeCard(box, anchor, w, h);
                    expect(pos.left).toBeGreaterThanOrEqual(box.left);
                    expect(pos.left + w).toBeLessThanOrEqual(box.left + width);
                    expect(pos.top).toBeGreaterThanOrEqual(box.top);
                    expect(pos.top + Math.min(pos.maxHeight, h)).toBeLessThanOrEqual(box.top + height);
                    expect(pos.tip).toBeGreaterThanOrEqual(15);
                    expect(pos.tip).toBeLessThanOrEqual((['top','bottom'].includes(pos.edge) ? w : h) - 15);
                }
            }
        }
    });
});
