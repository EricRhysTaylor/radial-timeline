import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import type { TimelineItem } from '../../types';
import type { PlanetaryProfile } from '../../types';
import type { ZoneProblem } from '../../utils/sceneClock';
import { readNoteTiming } from '../../utils/sceneTiming';
import { FLOATING_ZONE } from '../../utils/timeZones';
import { createMarsPlanetaryProfile } from '../../utils/planetaryMars';
import type { PlacementResult } from '../../modals/ChronologuePlacementModal';
import { ChronologueDragController, wasRecentlyHandledByChronologueDrag } from './ChronologueDragController';
import { beside } from './dragGeometry';
import { formatUpdateWhen } from '../../timelineRepair/frontmatterWriter';
import { formatWorldWhen, parseWorldWhen, worldClockMoment, worldWhenAt } from '../../utils/worldClock';

const pending = vi.hoisted(() => ({
    resolvers: [] as Array<(result: PlacementResult | null) => void>,
    writes: vi.fn(),
    notices: [] as string[],
    /** What the placement dialog says as it ends. */
    finished: [] as string[],
    links: [] as NoticeLink[],
    sceneTimeOpened: [] as string[],
    /** The Planet time window, with the Link panel it was asked for. */
    planetaryOpened: [] as unknown[],
    /** Settings → Planetary time. */
    settingsOpened: 0,
    hidden: 0,
}));

/** A link in a notice, as the author sees and clicks it. */
interface NoticeLink {
    text: string;
    href: string;
    click?: (event: { preventDefault(): void }) => void;
}

/** A stand-in for Obsidian's notice fragment: its lines of text, then its links. */
function noticeFragment() {
    const lines: string[] = [];
    const link = (_tag: string, { text, href }: { text: string; href: string }) => {
        const made: NoticeLink & { onClickEvent(fn: NoticeLink['click']): void } = { text, href, onClickEvent(fn) { made.click = fn; } };
        pending.links.push(made);
        return made;
    };
    return { lines, createDiv: ({ text }: { text?: string } = {}) => { if (text) lines.push(text); return { createEl: link }; } };
}

vi.mock('../../../tests/mocks/obsidian.ts', async importOriginal => ({
    ...await importOriginal<typeof import('obsidian')>(),
    Notice: class {
        constructor(message: string | { lines: string[] }) { pending.notices.push(typeof message === 'string' ? message : message.lines.join(' ')); }
        hide() { pending.hidden++; }
    },
}));
vi.mock('../../utils/noticeFragment', () => ({ noticeFragment }));
vi.mock('../../sceneTime/SceneWhenModal', () => ({
    openSceneWhen: (_plugin: unknown, file: TFile) => { pending.sceneTimeOpened.push(file.path); },
}));
vi.mock('../../utils/openPlanetaryTime', () => ({
    openPlanetaryTime: (_plugin: unknown, link?: unknown) => { pending.planetaryOpened.push(link); },
    openPlanetaryTimeSettings: () => { pending.settingsOpened++; },
}));

vi.mock('../../modals/ChronologuePlacementModal', () => ({
    ChronologuePlacementModal: class {
        waitForPlacement(): Promise<PlacementResult | null> {
            return new Promise(resolve => pending.resolvers.push(resolve));
        }
        updateProgress(): void {}
        finishWithDismiss(message: string): Promise<void> { pending.finished.push(message); return Promise.resolve(); }
    },
}));
vi.mock('../../timelineRepair/frontmatterWriter', async importOriginal => ({
    ...await importOriginal<typeof import('../../timelineRepair/frontmatterWriter')>(),
    writeFrontmatterUpdates: pending.writes,
}));
vi.mock('../../utils/sleep', () => ({ sleep: () => Promise.resolve() }));

interface DragHarness {
    sourceGroup: SVGGElement | null;
    sourcePath: string | null;
    view: { sceneData: TimelineItem[] };
    currentTarget: { group: SVGGElement; path: string; startAngle: number } | null;
    committing: boolean;
    onPointerUp(event: PointerEvent): Promise<void>;
    onPointerMove(event: PointerEvent): void;
    findDropTarget(event: PointerEvent): DragHarness['currentTarget'];
}

function element(): SVGGElement {
    return {
        classList: { add: vi.fn(), remove: vi.fn() },
        style: { setProperty: vi.fn(), removeProperty: vi.fn() },
    } as unknown as SVGGElement;
}

function harness(): DragHarness {
    const sceneData = ['A', 'B', 'C'].map((name, index) => ({
        path: `${name}.md`, title: name, itemType: 'Scene',
        when: new Date(2026, 0, index + 1, 9), Duration: '1 hour',
        rawFrontmatter: { When: `2026-01-0${index + 1} 09:00` },
    } as TimelineItem));
    const controller = Object.assign(Object.create(ChronologueDragController.prototype), {
        view: {
            chronologueState: { shift: false, alien: false },
            sceneData,
            plugin: { settings: { planetaryProfiles: [MARS_WORLD, ELLAR_WORLD] }, app: { vault: { getAbstractFileByPath: (path: string) => new TFile(path), getFileByPath: (path: string) => new TFile(path) } } },
        },
        options: { onRefresh: vi.fn() },
        overlays: { clear: vi.fn(), showTick: vi.fn(), showArc: vi.fn() },
        outline: { show: vi.fn(), clear: vi.fn() }, label: { show: vi.fn(), hide: vi.fn() },
        svg: element(),
        dragging: true,
        sourceGroup: element(), sourcePath: 'A.md', sourceStartAngle: 0,
        currentTarget: { group: element(), path: 'C.md', startAngle: 1 },
        holdTimer: null, committing: false,
    }) as DragHarness;
    return controller;
}

/** Low Town, a Place note on Ellar, a world with no link to Earth: a scene there has no Earth clock, with or without a When. */
const ELLAR: ZoneProblem = { problem: 'unlinked-world', text: 'Ellar / Low Town', source: 'place', placeName: 'Low Town', world: 'Ellar', worldZone: 'Low Town' };
const ELLAR_LINE = 'Can’t be placed: Ellar has no link to Earth. Link it in Planet time.';

function onMars(scene: TimelineItem, whenText?: string): void {
    scene.when = undefined;
    scene.timeZoneProblem = ELLAR;
    scene.rawFrontmatter = whenText ? { When: whenText } : {};
}

/** Mars set up in Planetary time: Tharsis Gate 30 minutes behind the main clock. */
const MARS_WORLD: PlanetaryProfile = { ...createMarsPlanetaryProfile(), zones: [{ name: 'Tharsis Gate', offsetMinutes: -30 }] };

/** Ellar in Planetary time with Linked to Earth turned off. */
const ELLAR_WORLD: PlanetaryProfile = { ...createMarsPlanetaryProfile(), id: 'ellar', label: 'Ellar', linkedToEarth: false, zones: [{ name: 'Low Town', offsetMinutes: 0 }] };

/** Read a scene at the Place note Tharsis Gate the way the timeline loads it, in a book with no Home time zone. */
function atTharsisGate(scene: TimelineItem, whenText: string): void {
    const timing = readNoteTiming({ When: whenText, Place: '[[Tharsis Gate]]' },
        [{ name: 'Tharsis Gate', path: 'Places/Tharsis Gate.md', zoneText: 'Mars / Tharsis Gate' }],
        { text: undefined, zone: FLOATING_ZONE, worlds: [MARS_WORLD] });
    Object.assign(scene, {
        when: timing.when, moment: timing.clock?.moment, clock: timing.clock, readsOn: timing.readsOn,
        timeZoneProblem: timing.problem, rawFrontmatter: { When: whenText, Place: '[[Tharsis Gate]]' },
    });
}

beforeEach(() => {
    pending.notices.length = 0;
    pending.links.length = 0;
    pending.sceneTimeOpened.length = 0;
    pending.hidden = 0;
    pending.planetaryOpened.length = 0;
    pending.settingsOpened = 0;
    pending.resolvers.length = 0;
    pending.writes.mockReset().mockResolvedValue({ success: 1, failed: 0, errors: [], conflicts: [] });
});

describe('Chronologue placement owns the pointer while confirmation is open', () => {
    it.each([false, true])('does not reopen or duplicate writes when a dialog click releases (place=%s)', async place => {
        const drag = harness();
        const event = { clientX: 10, clientY: 10 } as PointerEvent;
        const first = drag.onPointerUp(event);
        expect(pending.resolvers).toHaveLength(1);

        const dialogClick = drag.onPointerUp(event);
        const dialogCount = pending.resolvers.length;
        pending.resolvers.forEach(resolve => resolve(place ? {
            when: new Date(2026, 0, 2, 12), storedWhen: '2026-01-02 12:00', keepFollowers: false,
        } : null));
        await Promise.all([first, dialogClick]);

        expect(dialogCount).toBe(1);
        expect(pending.writes).toHaveBeenCalledTimes(place ? 1 : 0);
        expect(drag.committing).toBe(false);
        expect(drag.sourcePath).toBeNull();
    });

    it('only writes over the dragged date shown when the review opened', async () => {
        const drag = harness();
        const place = drag.onPointerUp({} as PointerEvent);
        drag.view.sceneData[0].rawFrontmatter!.When = '2026-01-04 09:00';
        pending.resolvers[0]({
            when: new Date(2026, 0, 2, 12), storedWhen: '2026-01-02 12:00', keepFollowers: false,
        });
        await place;
        expect(pending.writes.mock.calls[0][1]).toMatchObject([{ expectedWhenRaw: '2026-01-01 09:00' }]);
    });

    it('does not move the dragged scene if a follower gained a date during review', async () => {
        const drag = harness();
        drag.view.sceneData[1].when = undefined;
        drag.view.sceneData[1].rawFrontmatter = {};
        drag.view.sceneData.push({
            ...drag.view.sceneData[2], path: 'D.md', title: 'D', when: new Date(2026, 0, 4, 9),
        });
        drag.currentTarget!.path = 'D.md';
        const place = drag.onPointerUp({} as PointerEvent);
        expect(pending.resolvers).toHaveLength(1);
        pending.writes.mockResolvedValueOnce({
            success: 0, failed: 0, errors: [], conflicts: [new TFile('B.md')],
        });
        pending.resolvers[0]({
            when: new Date(2026, 0, 2, 12), storedWhen: '2026-01-02 12:00', keepFollowers: true,
        });
        await place;
        expect(pending.writes).toHaveBeenCalledTimes(1);
        expect(pending.writes.mock.calls[0][1]).toMatchObject([{ expectedWhenRaw: null }, { expectedWhenRaw: '2026-01-01 09:00' }]);
    });

    it('says the dragged scene was not moved when an undated scene cannot keep its place', async () => {
        const drag = harness();
        drag.view.sceneData[1].when = undefined;
        drag.view.sceneData[1].rawFrontmatter = {};
        drag.view.sceneData.push({
            ...drag.view.sceneData[2], path: 'D.md', title: 'D', when: new Date(2026, 0, 4, 9),
        });
        drag.currentTarget!.path = 'D.md';
        const { vault } = (drag.view as unknown as { plugin: { app: { vault: { getAbstractFileByPath(path: string): TFile | null } } } }).plugin.app; // SAFE: the harness's own vault
        // B's note is gone, so its date can't be written.
        vault.getAbstractFileByPath = path => path === 'B.md' ? null : new TFile(path);
        pending.writes.mockClear();
        pending.finished.length = 0;
        const place = drag.onPointerUp({} as PointerEvent);
        pending.resolvers[0]({ when: new Date(2026, 0, 2, 12), storedWhen: '2026-01-02 12:00', keepFollowers: true });
        await place;
        expect(pending.writes).not.toHaveBeenCalled();
        expect(pending.finished).toHaveLength(1);
        expect(pending.finished[0]).toMatch(/“?B”?.* A was not moved\.$/);
    });

    it('keeps the drop target while the pointer moves into the dialog', async () => {
        const drag = harness();
        const originalTarget = drag.currentTarget;
        const first = drag.onPointerUp({} as PointerEvent);
        const findTarget = vi.spyOn(drag, 'findDropTarget').mockReturnValue(null);
        drag.onPointerMove({ clientX: 10, clientY: 10 } as PointerEvent);
        const targetWhileChoosing = drag.currentTarget;
        pending.resolvers.forEach(resolve => resolve(null));
        await first;

        expect(findTarget).not.toHaveBeenCalled();
        expect(targetWhileChoosing).toBe(originalTarget);
    });
});

describe('a Chronologue timeline in a popout window follows each press there', () => {
    // A popout window of its own (Obsidian's `el.win`): the main window never hears its pointer.
    let popout: EventTarget;
    const pointer = (type: string, x = 0, y = 0): Event => Object.assign(new Event(type), { clientX: x, clientY: y, button: 0 });

    function press(setup?: (scenes: TimelineItem[], drag: object) => void) {
        popout = new EventTarget();
        const drag = harness() as DragHarness & { dragging: boolean; startDrag(evt: Event, group: SVGGElement): void };
        setup?.(drag.view.sceneData, drag);
        const view = (drag as unknown as { view: { chronologueState: object; plugin: { settings: {}, app: object } } }).view;
        view.chronologueState = { shift: false, alien: false };
        Object.assign(view.plugin.app, { metadataCache: { getFileCache: () => null } });
        Object.assign(drag, { dragging: false, sourceGroup: null, sourcePath: null, currentTarget: null });
        Object.assign((drag as unknown as { overlays: object }).overlays, { hideIndicator: vi.fn() });
        const { svg } = drag as unknown as { svg: { ownerDocument?: object } };
        svg.ownerDocument ??= { elementFromPoint: () => null };
        const group = Object.assign(element(), {
            win: popout,
            ownerDocument: { documentElement: {} },
            getAttribute: (name: string) => (name === 'data-path' ? 'A.md' : name === 'data-start-angle' ? '0' : null),
            querySelector: () => null,
        }) as unknown as SVGGElement;
        drag.startDrag(pointer('pointerdown'), group);
        return drag;
    }

    beforeEach(() => {
        vi.useFakeTimers();
        // The stage colour reads the theme's CSS, which a test has none of.
        vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('a plain click ends in that window and never leaves the timeline in drag mode', () => {
        const drag = press();
        popout.dispatchEvent(pointer('pointerup'));
        vi.advanceTimersByTime(1000);
        expect(drag.dragging).toBe(false);
        expect(drag.sourceGroup).toBeNull();
    });

    it('a drag onto another scene opens the placement dialog, once', async () => {
        const drag = press();
        const target = { group: element(), path: 'C.md', startAngle: 1 };
        vi.spyOn(drag, 'findDropTarget').mockReturnValue(target);
        popout.dispatchEvent(pointer('pointermove', 30, 0));
        expect(drag.dragging).toBe(true);
        popout.dispatchEvent(pointer('pointerup', 30, 0));
        expect(pending.resolvers).toHaveLength(1);
        // A click in the dialog is no longer part of the press.
        popout.dispatchEvent(pointer('pointerup', 30, 0));
        expect(pending.resolvers).toHaveLength(1);
        pending.resolvers[0](null);
        await vi.runAllTimersAsync();
        expect(drag.sourcePath).toBeNull();
        expect(pending.writes).not.toHaveBeenCalled();
    });

    /** Drag from the outer ring (4) with the timeline answering what is under the pointer. */
    function dragOver(subplotDrag = true) {
        const cell = (kind: string, ring: number | null) => ({
            closest: (selector: string) => (ring !== null && selector.includes(`.${kind}[data-ring]`) ? { getAttribute: () => String(ring) } : null),
        });
        const under = { now: null as ReturnType<typeof cell> | null };
        const outline = { show: vi.fn(), clear: vi.fn() };
        const label = { show: vi.fn(), hide: vi.fn() };
        const drag = press((_scenes, controller) => Object.assign(controller, {
            outerRing: 4, outline, label,
            svg: Object.assign(element(), {
                ownerDocument: { elementFromPoint: () => under.now },
                contains: () => true,
                querySelector: () => (subplotDrag ? {} : null),
            }),
        }));
        vi.spyOn(drag, 'findDropTarget').mockReturnValue(null);
        const moveOver = (kind: string, ring: number | null) => {
            under.now = cell(kind, ring);
            [outline.show, outline.clear, label.show, label.hide].forEach(fn => fn.mockClear());
            popout.dispatchEvent(pointer('pointermove', 30, 40));
        };
        return { drag, outline, label, moveOver };
    }

    it.each(['rt-scene-group', 'rt-void-cell'])('over an inner ring (%s) it says where to drop and outlines the outer ring', kind => {
        const { outline, label, moveOver } = dragOver();
        moveOver(kind, 2);
        expect(outline.show).toHaveBeenCalledWith(4, expect.any(String));
        expect(label.show).toHaveBeenCalledWith(
            'Drop on the outer ring to change its date',
            'To change its subplot, drag it from its subplot ring',
            { x: 30, y: 40 },
        );
    });

    it.each([['back on the outer ring', 'rt-scene-group', 4], ['off the rings', 'rt-scene-group', null]])('takes the sign away %s', (_label, kind, ring) => {
        const { outline, label, moveOver } = dragOver();
        moveOver('rt-scene-group', 2);
        moveOver(kind, ring);
        expect(label.show).not.toHaveBeenCalled();
        expect(label.hide).toHaveBeenCalled();
        expect(outline.clear).toHaveBeenCalled();
    });

    it('leaves out the subplot line where scenes can’t be dragged between subplot rings', () => {
        const { label, moveOver } = dragOver(false);
        moveOver('rt-scene-group', 2);
        expect(label.show).toHaveBeenCalledWith('Drop on the outer ring to change its date', '', { x: 30, y: 40 });
    });

    it('letting go over an inner ring clears the sign and changes nothing', async () => {
        const { drag, outline, label, moveOver } = dragOver();
        moveOver('rt-scene-group', 2);
        popout.dispatchEvent(pointer('pointerup', 30, 40));
        await vi.runAllTimersAsync();
        expect(label.hide).toHaveBeenCalled();
        expect(outline.clear).toHaveBeenCalled();
        expect(drag.sourcePath).toBeNull();
        expect(pending.resolvers).toHaveLength(0);
        expect(pending.writes).not.toHaveBeenCalled();
    });

    it.each([['moving', 'move'], ['holding', 'hold']])('refuses a scene on a world with no link to Earth as the drag starts, by %s', (_label, how) => {
        const drag = press(scenes => onMars(scenes[0], '2025-12-11 08:00'));
        const findTarget = vi.spyOn(drag, 'findDropTarget');
        if (how === 'move') popout.dispatchEvent(pointer('pointermove', 30, 0));
        else vi.advanceTimersByTime(600);
        expect(drag.dragging).toBe(false);
        expect(pending.notices).toEqual([`“A” can’t be dragged. ${ELLAR_LINE}`]);

        // Moving on neither starts a drag nor says it again.
        popout.dispatchEvent(pointer('pointermove', 60, 0));
        popout.dispatchEvent(pointer('pointermove', 90, 0));
        expect(drag.dragging).toBe(false);
        expect(findTarget).not.toHaveBeenCalled();
        expect(pending.notices).toHaveLength(1);

        // The release opens no dialog and no note.
        popout.dispatchEvent(pointer('pointerup', 90, 0));
        expect(wasRecentlyHandledByChronologueDrag()).toBe(true);
        expect(pending.resolvers).toHaveLength(0);
        expect(drag.sourcePath).toBeNull();
        // The next press starts afresh.
        expect((drag as unknown as { refusedPress: boolean }).refusedPress).toBe(false);
    });

    it('a refused press whose release was lost does not refuse the next press', () => {
        const drag = press((_scenes, controller) => Object.assign(controller, { refusedPress: true }));
        vi.spyOn(drag, 'findDropTarget').mockReturnValue(null);
        popout.dispatchEvent(pointer('pointermove', 30, 0));
        expect(drag.dragging).toBe(true);
    });

    it('a plain click on a scene on Mars still opens it, with nothing said', () => {
        const drag = press(scenes => onMars(scenes[0]));
        popout.dispatchEvent(pointer('pointerup'));
        expect(pending.notices).toHaveLength(0);
        expect(drag.dragging).toBe(false);
    });
});

describe('the drag label stays inside the window', () => {
    it.each([
        ['after the pointer when it fits', 100, 300, 1000, 116],
        ['before the pointer when the window ends first', 900, 300, 1000, 584],
        ['against the window’s start when neither side fits', 200, 300, 400, 0],
        ['from the window’s start when it is wider than the window', 200, 500, 400, 0],
    ])('%s', (_label, pointer, size, room, start) => {
        expect(beside(pointer, size, room)).toBe(start);
    });
});

describe('Timetable Chronologue placement', () => {
    it('opens the existing confirmation and cancellation performs no writes', async () => {
        const drag = harness();
        Object.assign(drag, { dragging: false });
        Object.assign((drag as unknown as { view: object }).view, { chronologueState: { shift: false, alien: false } });
        const place = (drag as unknown as ChronologueDragController).placeFromTimetable('A.md', 'C.md');
        expect(pending.resolvers).toHaveLength(1);
        pending.resolvers[0](null);
        expect(await place).toBe(true);
        expect(pending.writes).not.toHaveBeenCalled();
    });

    it('uses the existing date write after confirmation', async () => {
        const drag = harness();
        Object.assign(drag, { dragging: false });
        Object.assign((drag as unknown as { view: object }).view, { chronologueState: { shift: false, alien: false } });
        const place = (drag as unknown as ChronologueDragController).placeFromTimetable('A.md', 'C.md');
        expect(pending.resolvers).toHaveLength(1);
        pending.resolvers[0]({ when: new Date(2026, 0, 2, 12), storedWhen: '2026-01-02 12:00', keepFollowers: false });
        expect(await place).toBe(true);
        expect(pending.writes).toHaveBeenCalledTimes(1);
    });

    function timetable(setup: (scenes: TimelineItem[]) => void): ChronologueDragController {
        const drag = harness();
        Object.assign(drag, { dragging: false });
        Object.assign((drag as unknown as { view: object }).view, { chronologueState: { shift: false, alien: false } });
        setup(drag.view.sceneData);
        return drag as unknown as ChronologueDragController;
    }

    // Eric, 2026-12-14: "if we know the time on mars equivalent on Earth, we can move scenes."
    it('moves a scene on Mars between two Earth scenes, and writes an Earth date', async () => {
        const drag = timetable(scenes => atTharsisGate(scenes[2], '2026-01-03 09:00'));
        const scene = drag.view.sceneData[2];
        expect(scene.timeZoneProblem).toBeUndefined();
        expect(scene.clock?.world).toMatchObject({ world: 'Mars', zone: 'Tharsis Gate', offsetMinutes: -30 });
        const place = drag.placeFromTimetable('C.md', 'B.md');
        await vi.waitFor(() => expect(pending.resolvers).toHaveLength(1));
        expect(pending.notices).toHaveLength(0);
        pending.resolvers[0]({ when: new Date(2026, 0, 1, 21), storedWhen: '2026-01-01 21:00', keepFollowers: false });
        expect(await place).toBe(true);
        expect(pending.writes).toHaveBeenCalledTimes(1);
        const [update] = pending.writes.mock.calls[0][1];
        // The Earth clock it is read on: a book with no Home time zone writes the time as shown.
        expect(formatUpdateWhen(update)).toBe('2026-01-01 21:00');
        expect(update).toMatchObject({ expectedWhenRaw: '2026-01-03 09:00' });
        expect(update.timeZone).toBeUndefined();
    });

    // Eric, 2026-12-14: "We determine the conversoin back and forth between the planets and relative time zones."
    it('moves a scene whose When is on the Mars calendar, and writes the new time on that calendar', async () => {
        const tharsis = { offsetMinutes: -30 };
        const marsWhen = (utc: number) => formatWorldWhen(worldWhenAt(utc, tharsis, MARS_WORLD)!, MARS_WORLD);
        const written = marsWhen(Date.UTC(2026, 0, 3, 9));
        expect(written).toMatch(/^Sol Year \d+, \S+ \d+, \d{2}:\d{2}$/);
        const drag = timetable(scenes => atTharsisGate(scenes[2], written));
        const scene = drag.view.sceneData[2];
        // Read on the Tharsis Gate clock: the same moment as 9:00 on Earth.
        expect(scene.moment).toBe(Date.UTC(2026, 0, 3, 9));
        expect(scene.clock?.worldWhen).toMatchObject({ hasTime: true });
        const place = drag.placeFromTimetable('C.md', 'B.md');
        await vi.waitFor(() => expect(pending.resolvers).toHaveLength(1));
        pending.resolvers[0]({ when: new Date(2026, 0, 1, 21), storedWhen: '2026-01-01 21:00', keepFollowers: false });
        expect(await place).toBe(true);
        const [update] = pending.writes.mock.calls[0][1];
        expect(formatUpdateWhen(update)).toBe(marsWhen(Date.UTC(2026, 0, 1, 21)));
        // It reads back as the moment it was dropped at.
        expect(worldClockMoment(parseWorldWhen(formatUpdateWhen(update), MARS_WORLD)!, tharsis, MARS_WORLD)).toBe(Date.UTC(2026, 0, 1, 21));
        expect(update).toMatchObject({ expectedWhenRaw: written });
        expect(update.timeZone).toBeUndefined();
    });

    it.each([['with', '2025-12-11 08:00'], ['without', undefined]])('refuses a scene on a world with no link to Earth %s a When, and writes nothing', async (_label, whenText) => {
        const drag = timetable(scenes => onMars(scenes[0], whenText));
        expect(await drag.placeFromTimetable('A.md', 'C.md')).toBe(true);
        expect(pending.notices).toEqual([`“A” can’t be dragged. ${ELLAR_LINE}`]);
        expect(pending.resolvers).toHaveLength(0);
        expect(pending.writes).not.toHaveBeenCalled();
    });

    it.each([['with', '2025-12-11 08:00'], ['without', undefined]])('says why a scene can’t go next to a scene on a world with no link to Earth %s a When', async (_label, whenText) => {
        const drag = timetable(scenes => onMars(scenes[1], whenText));
        expect(await drag.placeFromTimetable('C.md', 'B.md')).toBe(true);
        expect(pending.notices).toEqual([`A scene can’t be placed next to “B”. ${ELLAR_LINE}`]);
        expect(pending.resolvers).toHaveLength(0);
    });

    it('says a neighbour’s When can’t be read, rather than asking for one', async () => {
        const drag = timetable(scenes => { scenes[1].when = undefined; scenes[1].rawFrontmatter = { When: 'the night before' }; });
        await drag.placeFromTimetable('C.md', 'B.md');
        expect(pending.notices).toEqual(['A scene can’t be placed next to “B”. Invalid When · shown in narrative order; check the date format.']);
    });

    it('links a world with no link to Earth in the Planet time window, with the scene picked', async () => {
        const drag = timetable(scenes => onMars(scenes[0], '2025-12-11 08:00'));
        await drag.placeFromTimetable('A.md', 'C.md');
        expect(pending.links.map(link => [link.text, link.href])).toEqual([
            ['Link Ellar in Planet time', '#'],
            ['Read about scenes on other worlds', 'https://docs.radialtimeline.com/Chronologue-Mode/#scenes-on-other-worlds'],
        ]);
        const preventDefault = vi.fn();
        pending.links[0].click?.({ preventDefault });
        expect(preventDefault).toHaveBeenCalled();
        expect(pending.planetaryOpened).toEqual([{ profileId: 'ellar', scenePath: 'A.md' }]);
        expect(pending.settingsOpened).toBe(0);
        expect(pending.hidden).toBe(1);
    });

    // The Planet time window can't add a world or a zone: Settings → Planetary time can.
    it.each([
        ['a world not in Planetary time', { problem: 'unknown-world', text: 'Pluto / Base', source: 'scene', world: 'Pluto', worldZone: 'Base' }, 'Can’t be placed: Pluto is not in Planetary time. Add it there.'],
        ['a zone Mars doesn’t have', { problem: 'unknown-world-zone', text: 'Mars / Olympus', source: 'scene', world: 'Mars', worldZone: 'Olympus' }, 'Can’t be placed: Mars has no time zone named Olympus. Add it in Planetary time.'],
    ] as Array<[string, ZoneProblem, string]>)('sends %s to Settings → Planetary time, where it can be added', async (_label, problem, line) => {
        const drag = timetable(scenes => { onMars(scenes[0]); scenes[0].timeZoneProblem = problem; });
        await drag.placeFromTimetable('A.md', 'C.md');
        expect(pending.notices).toEqual([`“A” can’t be dragged. ${line}`]);
        const planetary = pending.links.find(link => link.text === 'Open Planetary time');
        expect(planetary).toBeDefined();
        planetary?.click?.({ preventDefault: vi.fn() });
        expect(pending.settingsOpened).toBe(1);
        expect(pending.planetaryOpened).toEqual([]);
    });

    it('says in one line when a world is not in Planetary time', async () => {
        const drag = timetable(scenes => {
            onMars(scenes[0]);
            scenes[0].timeZoneProblem = { problem: 'unknown-world', text: 'Mars / Jezero Base', source: 'home', world: 'Mars', worldZone: 'Jezero Base' };
        });
        await drag.placeFromTimetable('A.md', 'C.md');
        expect(pending.notices).toEqual(['“A” can’t be dragged. Can’t be placed: Mars is not in Planetary time. Add it there.']);
    });

    it('links a When it can’t read to Scene time and the docs on When dates', async () => {
        const drag = timetable(scenes => { scenes[1].when = undefined; scenes[1].rawFrontmatter = { When: 'the night before' }; });
        await drag.placeFromTimetable('C.md', 'B.md');
        expect(pending.links.map(link => [link.text, link.href])).toEqual([
            ['Open Scene time', '#'],
            ['Read about When dates', 'https://docs.radialtimeline.com/Chronologue-Mode/#core-workflow'],
        ]);
    });

    it('names the scene on an unlinked world when a drop on the first scene fails at both ends of the ring', async () => {
        // Ring order: A and B on Ellar, then C. Dropping C on A means before A or after B.
        const drag = timetable(scenes => { onMars(scenes[0]); onMars(scenes[1]); });
        expect(await drag.placeFromTimetable('C.md', 'A.md')).toBe(true);
        expect(pending.notices).toEqual([`A scene can’t be placed next to “A”. ${ELLAR_LINE}`]);
        expect(pending.resolvers).toHaveLength(0);
    });

    it('stays quiet when a scene on Mars is dropped where it already is', async () => {
        const drag = timetable(scenes => {
            scenes.push({ ...scenes[2], path: 'D.md', title: 'D', when: new Date(2026, 0, 4, 9), rawFrontmatter: { When: '2026-01-04 09:00' } });
            onMars(scenes[2]);
        });
        expect(await drag.placeFromTimetable('C.md', 'D.md')).toBe(true);
        expect(pending.notices).toEqual([]);
        expect(pending.resolvers).toHaveLength(0);
    });

    it('rejects missing scenes and active Chronologue submodes', async () => {
        const drag = harness();
        Object.assign(drag, { dragging: false });
        const view = (drag as unknown as { view: { chronologueState: { shift: boolean; alien: boolean } } }).view;
        view.chronologueState = { shift: false, alien: false };
        const controller = drag as unknown as ChronologueDragController;
        expect(await controller.placeFromTimetable('missing.md', 'C.md')).toBe(false);
        view.chronologueState.shift = true;
        expect(await controller.placeFromTimetable('A.md', 'C.md')).toBe(false);
        expect(pending.resolvers).toHaveLength(0);
        expect(pending.writes).not.toHaveBeenCalled();
    });
});
