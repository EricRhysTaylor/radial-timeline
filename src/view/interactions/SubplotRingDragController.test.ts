import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform, TFile, type App } from 'obsidian';
import type { DragConfirmChoices, DragConfirmCurrentMoveSummary } from '../../modals/DragConfirmModal';
import type { SceneUpdate } from '../../services/SceneReorderService';
import { describeSubplotMembershipChange, type SubplotMembershipChange } from '../../services/SubplotMembership';
import { t } from '../../i18n';
import { isDragInteractionActive, OuterRingDragController } from './OuterRingDragController';
import { ChronologueDragController } from './ChronologueDragController';
import { ringOutlinePath } from './dragGeometry';
import { describeSceneFile, isSubplotDragActive, SubplotRingDragController } from './SubplotRingDragController';

// What the confirm dialog showed, what was renumbered, and which membership
// edits were applied.
const confirmation = vi.hoisted(() => ({
    hold: false,
    resolvers: [] as Array<(value: boolean) => void>,
    /** The card the author taps before Begin. */
    tap: null as number | null,
    /** Runs at Begin, before the write: Sync brings another device's edit. */
    syncAtBegin: null as (() => void) | null,
}));
const shown: DragConfirmCurrentMoveSummary[] = [];
const accents: Array<string | undefined> = [];
const offered: Array<DragConfirmChoices | undefined> = [];
const renumbered: SceneUpdate[][] = [];
const memberships: Array<{ path: string; change: SubplotMembershipChange }> = [];

vi.mock('../../modals/DragConfirmModal', () => ({
    DragConfirmModal: class {
        constructor(_app: unknown, summary: DragConfirmCurrentMoveSummary, _recent: unknown, _onHistory: unknown, accent?: string, _item?: string, choices?: DragConfirmChoices) {
            shown.push(summary);
            accents.push(accent);
            offered.push(choices);
            if (confirmation.tap !== null) choices?.onChoose(confirmation.tap);
        }
        waitForBegin(): Promise<boolean> {
            return confirmation.hold
                ? new Promise(resolve => confirmation.resolvers.push(resolve))
                : Promise.resolve(true);
        }
        updateProgress(): void {}
        close(): void {}
        finishWithDismiss(): Promise<void> { return Promise.resolve(); }
    },
}));

vi.mock('../../services/SceneReorderService', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../services/SceneReorderService')>()),
    applySceneNumberUpdates: vi.fn((_app: unknown, updates: SceneUpdate[]) => {
        renumbered.push(updates);
        return Promise.resolve();
    }),
}));

vi.mock('../../services/SubplotMembership', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../services/SubplotMembership')>();
    return {
        ...real,
        applySubplotMembershipChange: vi.fn(async (app: App, file: TFile, change: SubplotMembershipChange, options: { expected?: string[] }) => {
            const sync = confirmation.syncAtBegin;
            confirmation.syncAtBegin = null;
            sync?.();
            if (JSON.stringify(real.readSubplotMemberships(app, file)) !== JSON.stringify(options.expected)) throw new real.SubplotsChangedError(real.readSubplotMemberships(app, file));
            memberships.push({ path: file.path, change });
            return [];
        }),
    };
});

vi.mock('../../utils/sleep', () => ({ sleep: () => Promise.resolve() }));

// Just enough SVG: class and [attr="value"] selectors, #id, closest, and
// creating, inserting and removing the drag outline.
const fakeDocument = { createElementNS: (_ns: string, _tag: string): FakeEl => new FakeEl([]) };
// The window the timeline is in (Obsidian's `el.win`). The popout tests give it
// a window of its own, which the main window's listeners never hear.
let timelineWindow = new EventTarget();

class FakeEl {
    readonly ownerDocument = fakeDocument;
    get win(): EventTarget { return timelineWindow; }
    readonly classList = {
        add: (...names: string[]): void => { names.forEach((name) => { if (!this.classes.includes(name)) this.classes.push(name); }); },
        remove: (...names: string[]): void => { names.forEach((name) => { const at = this.classes.indexOf(name); if (at >= 0) this.classes.splice(at, 1); }); },
        contains: (name: string): boolean => this.classes.includes(name),
    };
    readonly styles: Record<string, string> = {};
    readonly style = {
        setProperty: (name: string, value: string): void => { this.styles[name] = value; },
        removeProperty: (name: string): void => { delete this.styles[name]; },
    };
    setCssProps(props: Record<string, string>): void { Object.assign(this.styles, props); }
    setCssStyles(styles: Record<string, string>): void { Object.assign(this.styles, styles); }
    readonly children: FakeEl[] = [];
    parent: FakeEl | null = null;

    constructor(readonly classes: string[], readonly attrs: Record<string, string> = {}, readonly id = '') {}

    append(...kids: FakeEl[]): this {
        kids.forEach((kid) => { kid.parent = this; this.children.push(kid); });
        return this;
    }
    appendChild(kid: FakeEl): FakeEl { this.append(kid); return kid; }
    before(el: FakeEl): void {
        const siblings = this.parent!.children;
        el.parent = this.parent;
        siblings.splice(siblings.indexOf(this), 0, el);
    }
    remove(): void {
        if (!this.parent) return;
        this.parent.children.splice(this.parent.children.indexOf(this), 1);
        this.parent = null;
    }
    setAttribute(name: string, value: string): void { this.attrs[name] = value; }
    removeAttribute(name: string): void { delete this.attrs[name]; }
    getAttribute(name: string): string | null { return this.attrs[name] ?? null; }
    private descendants(): FakeEl[] { return this.children.flatMap((child) => [child, ...child.descendants()]); }
    private matches(selector: string): boolean {
        return selector.split(',').some((part) => {
            const one = part.trim();
            if (one.startsWith('#')) return this.id === one.slice(1).replace(/\\/g, '');
            const classes = [...one.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
            const attrs = [...one.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map((m) => [m[1], m[2]] as const);
            return classes.every((c) => this.classes.includes(c))
                && attrs.every(([k, v]) => (v === undefined ? k in this.attrs : this.attrs[k] === v));
        });
    }
    querySelectorAll(selector: string): FakeEl[] { return this.descendants().filter((el) => el.matches(selector)); }
    querySelector(selector: string): FakeEl | null { return this.querySelectorAll(selector)[0] ?? null; }
    closest(selector: string): FakeEl | null {
        for (let el: FakeEl | null = this; el; el = el.parent) if (el.matches(selector)) return el;
        return null;
    }
}

const OUTER = 3;
const SHIPWRECK_RING = 2;
const KEEPERS_RING = 1;
const SHIPWRECK = 'The Shipwreck';
const KEEPERS = "The Keeper's Letters";

// The Lighthouse, Book 2 around Act 2 (act index 1), outer ring in manuscript order.
const SCENES: Array<[string, number, 'Scene' | 'Beat', string]> = [
    ['10 Scene', 0, 'Scene', 'Main Plot'],
    ['10.01 Debate', 0, 'Beat', ''],
    ['11 Scene', 1, 'Scene', SHIPWRECK],
    ['12 Scene', 1, 'Scene', KEEPERS],
    ['13 Scene', 1, 'Scene', ''],
    ['14 Scene', 1, 'Scene', SHIPWRECK],
    ['14.01 Fun and Games', 1, 'Beat', ''],
    ['15 Scene', 1, 'Scene', KEEPERS],
    ['21 Scene', 2, 'Scene', KEEPERS],
];

const path = (basename: string): string => `Book/${basename}.md`;
const angleOf = (basename: string): number => SCENES.findIndex(([name]) => name === basename) * 0.1;
// Each ring is 40 wide with a 10 gap; each subplot paints in colour slot ring + 4.
const innerROf = (ring: number): number => 100 + ring * 50;
const outerROf = (ring: number): number => innerROf(ring) + 40;
const slotOf = (ring: number): string => `slot-${ring + 4}`;

function radii(ring: number): Record<string, string> {
    return { 'data-inner-r': String(innerROf(ring)), 'data-outer-r': String(outerROf(ring)) };
}

function sceneGroup(basename: string, act: number, ring: number, itemType: 'Scene' | 'Beat' = 'Scene'): FakeEl {
    return new FakeEl(['rt-scene-group'], {
        'data-item-type': itemType,
        'data-act': String(act),
        'data-ring': String(ring),
        'data-start-angle': String(angleOf(basename)),
        'data-path': encodeURIComponent(path(basename)),
        ...radii(ring),
    }).append(new FakeEl(['rt-scene-path'], {}, `r${ring}-${basename}`));
}

function buildTimeline(): { svg: FakeEl; groups: Map<string, FakeEl> } {
    const svg = new FakeEl(['radial-timeline-svg']);
    const groups = new Map<string, FakeEl>();
    for (const [basename, act, itemType] of SCENES) {
        const group = sceneGroup(basename, act, OUTER, itemType);
        groups.set(`${OUTER}:${basename}`, group);
        svg.append(group);
    }
    for (const [basename, act, ring] of [['14 Scene', 1, SHIPWRECK_RING], ['21 Scene', 2, KEEPERS_RING]] as const) {
        const group = sceneGroup(basename, act, ring);
        groups.set(`${ring}:${basename}`, group);
        svg.append(group);
    }
    // The outer ring's label names Main Plot (masterSubplotOrder[0]) in every
    // mode; only Progress mode shows Main Plot there.
    const label = (ring: number, name: string): FakeEl =>
        new FakeEl(['rt-subplot-ring-label-text'], { 'data-ring': String(ring), 'data-subplot-name': name, 'data-subplot-color': slotOf(ring) });
    svg.append(
        new FakeEl(['rt-void-cell'], { 'data-ring': String(KEEPERS_RING), ...radii(KEEPERS_RING) }),
        label(OUTER, 'Main Plot'),
        label(SHIPWRECK_RING, SHIPWRECK),
        label(KEEPERS_RING, KEEPERS),
        new FakeEl(['rt-number-squares']),
    );
    return { svg, groups };
}

function makePlugin(subplotsByPath: Record<string, string | string[]>) {
    const files = new Map(SCENES.map(([basename]) => [path(basename), new TFile(path(basename))]));
    return {
        app: {
            vault: { getAbstractFileByPath: (p: string) => files.get(p) ?? null },
            metadataCache: {
                getFileCache: (file: TFile) => {
                    const subplot = subplotsByPath[file.path];
                    return { frontmatter: subplot ? { Subplot: subplot } : {} };
                },
            },
        },
        settings: { enableManuscriptRippleRename: false, books: [] },
        saveSettings: () => Promise.resolve(),
        getSceneData: () => Promise.resolve([]),
    };
}

const renderScope = { register: (): void => {}, registerDomEvent: (): void => {} };
const lighthouseSubplots = Object.fromEntries(SCENES.filter(([, , type]) => type === 'Scene').map(([b, , , s]) => [path(b), s]));

type SubplotInternals = {
    sourceGroup: FakeEl | null;
    sourcePath: string | null;
    sourceRing: number;
    sourceSubplot: string | null;
    dragging: boolean;
    shiftHeld: boolean;
    target: { ring: number; element: FakeEl } | null;
    membershipOf(ring: number): string | null;
    beginDrag(): void;
    updateFeedback(): void;
    reset(): void;
    finishDrop(shift: boolean): Promise<void>;
    byTouch: boolean;
    previewDetail(change: SubplotMembershipChange, after: string[], before: string[]): string;
    onPointerUp(event: PointerEvent): Promise<void>;
};

function subplotDrag(mode: string, subplots: Record<string, string | string[]> = lighthouseSubplots) {
    const { svg, groups } = buildTimeline();
    // The scenes the rings were drawn from: one item per scene and subplot.
    const sceneData = Object.entries(subplots).flatMap(([scenePath, names]) =>
        (Array.isArray(names) ? names : [names]).map(subplot => ({ itemType: 'Scene', path: scenePath, subplot })));
    const controller = new SubplotRingDragController({ plugin: makePlugin(subplots), renderScope, sceneData } as never, svg as never, { mode, onRefresh: () => {} });
    const internals = controller as unknown as SubplotInternals;
    // What startDrag records for a grab on `ring`, then the drag begins.
    const grab = (basename: string, fromRing: number): FakeEl => {
        const group = groups.get(`${fromRing}:${basename}`)!;
        internals.sourceGroup = group;
        internals.sourcePath = path(basename);
        internals.sourceRing = fromRing;
        internals.sourceSubplot = internals.membershipOf(fromRing);
        internals.beginDrag();
        return group;
    };
    const pointAt = (toRing: number): void => {
        internals.target = { ring: toRing, element: new FakeEl(['rt-void-cell'], { 'data-ring': String(toRing) }) };
    };
    // The pointer over `toRing`, Shift held or not.
    const hover = (basename: string, fromRing: number, toRing: number, shift: boolean): FakeEl => {
        const group = grab(basename, fromRing);
        internals.shiftHeld = shift;
        pointAt(toRing);
        internals.updateFeedback();
        return group;
    };
    const drag = async (basename: string, fromRing: number, toRing: number, shift: boolean): Promise<void> => {
        grab(basename, fromRing);
        pointAt(toRing);
        await internals.finishDrop(shift);
    };
    const outlines = (): FakeEl[] => svg.querySelectorAll('.rt-membership-ring-outline');
    return { internals, svg, drag, hover, outlines };
}

beforeEach(() => {
    confirmation.hold = false;
    confirmation.resolvers.length = 0;
    shown.length = 0;
    accents.length = 0;
    offered.length = 0;
    confirmation.tap = null;
    confirmation.syncAtBegin = null;
    renumbered.length = 0;
    memberships.length = 0;
});

describe('subplot ring drag — the membership contract', () => {
    it('a drag moves the grabbed subplot and renames, reorders and re-acts nothing', async () => {
        const { drag } = subplotDrag('narrative');
        await drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);

        expect(memberships).toEqual([{ path: path('14 Scene'), change: { kind: 'move', from: SHIPWRECK, to: KEEPERS } }]);
        expect(renumbered).toHaveLength(0);
        expect(shown[0]).toMatchObject({
            actionSummary: `${t('ui.subplotRingDragController.sceneNumber', { number: '14' })}: ${describeSubplotMembershipChange({ kind: 'move', from: SHIPWRECK, to: KEEPERS })}`,
            showRenameImpact: false,
            contextLabel: t('ui.subplotRingDragController.contextLabel'),
            contextChange: `${SHIPWRECK} → ${KEEPERS}`,
            badge: t('ui.subplotRingDragController.badgeMove'),
            title: t('ui.subplotRingDragController.confirmTitle'),
        });
    });

    it('Shift at the drop adds the destination and keeps the grabbed subplot', async () => {
        const { drag } = subplotDrag('narrative');
        await drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);

        expect(memberships[0].change).toEqual({ kind: 'add', to: KEEPERS });
        expect(shown[0]).toMatchObject({ contextChange: `${SHIPWRECK} → ${SHIPWRECK}, ${KEEPERS}`, badge: t('ui.subplotRingDragController.badgeAdd') });
    });

    it('Shift onto a subplot the scene already has asks nothing and changes nothing', async () => {
        const { drag } = subplotDrag('narrative', { ...lighthouseSubplots, [path('14 Scene')]: [SHIPWRECK, KEEPERS] });
        await drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(shown).toHaveLength(0);
        expect(memberships).toHaveLength(0);
    });

    it('a drag onto a subplot the scene already has drops only the grabbed one', async () => {
        const { drag } = subplotDrag('narrative', { ...lighthouseSubplots, [path('14 Scene')]: [SHIPWRECK, KEEPERS] });
        await drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown[0].contextChange).toBe(`${SHIPWRECK}, ${KEEPERS} → ${KEEPERS}`);
    });

    it('warns before Begin when the drag takes the last scene out of a subplot', async () => {
        // Scene 14 is The Shipwreck's only scene here.
        const { drag } = subplotDrag('narrative', { ...lighthouseSubplots, [path('11 Scene')]: KEEPERS });
        await drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown[0].warning).toBe(t('ui.subplotMembership.lastSceneWarning', { subplot: SHIPWRECK }));
    });

    it('gives no warning while another scene stays in the subplot, or when Shift keeps the scene in it', async () => {
        const stays = subplotDrag('narrative');
        await stays.drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown[0].warning).toBeUndefined();

        const added = subplotDrag('narrative', { ...lighthouseSubplots, [path('11 Scene')]: KEEPERS });
        await added.drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(shown[1].warning).toBeUndefined();
    });
});

describe('subplot ring drag — the Move and Add cards', () => {
    const MOVE = 0;
    const ADD = 1;

    it('asks again, on the card already chosen, when the scene got another subplot while the window was open', async () => {
        const subplots: Record<string, string | string[]> = { ...lighthouseSubplots };
        confirmation.tap = ADD;
        confirmation.syncAtBegin = () => { subplots[path('14 Scene')] = [SHIPWRECK, 'The Storm']; confirmation.tap = null; };
        await subplotDrag('narrative', subplots).drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown).toHaveLength(2);
        expect(offered[1]?.chosen).toBe(ADD);
        expect(shown[1].contextChange).toBe(`${SHIPWRECK}, The Storm → ${SHIPWRECK}, The Storm, ${KEEPERS}`);
        expect(memberships).toEqual([{ path: path('14 Scene'), change: { kind: 'add', to: KEEPERS } }]);
    });

    it('does not silently switch Add to Move if Sync already added the scene', async () => {
        const subplots: Record<string, string | string[]> = { ...lighthouseSubplots };
        confirmation.tap = ADD;
        confirmation.syncAtBegin = () => { subplots[path('14 Scene')] = [SHIPWRECK, KEEPERS]; confirmation.tap = null; };
        await subplotDrag('narrative', subplots).drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown).toHaveLength(1);
        expect(memberships).toEqual([]);
    });

    it('opens on Move, and names what each card does', async () => {
        await subplotDrag('narrative').drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(offered[0]?.chosen).toBe(MOVE);
        expect(offered[0]?.options.map(({ title, detail }) => [title, detail])).toEqual([
            ['Move', `Leaves ${SHIPWRECK} for ${KEEPERS}`],
            ['Add', `Joins ${KEEPERS} and stays in ${SHIPWRECK}`],
        ]);
        expect(offered[0]?.options.map(option => option.move.contextChange)).toEqual([
            `${SHIPWRECK} → ${KEEPERS}`,
            `${SHIPWRECK} → ${SHIPWRECK}, ${KEEPERS}`,
        ]);
    });

    it('a drop without Shift adds the subplot when the author taps Add', async () => {
        confirmation.tap = ADD;
        await subplotDrag('narrative').drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(memberships.map(entry => entry.change)).toEqual([{ kind: 'add', to: KEEPERS }]);
    });

    it('Shift opens on Add, and tapping Move moves the scene', async () => {
        confirmation.tap = MOVE;
        await subplotDrag('narrative').drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(offered[0]?.chosen).toBe(ADD);
        expect(memberships.map(entry => entry.change)).toEqual([{ kind: 'move', from: SHIPWRECK, to: KEEPERS }]);
    });

    it('shows no cards for a scene already in both subplots: adding would do nothing', async () => {
        await subplotDrag('narrative', { ...lighthouseSubplots, [path('14 Scene')]: [SHIPWRECK, KEEPERS] }).drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown).toHaveLength(1);
        expect(offered[0]).toBeUndefined();
    });

    it('warns about the last scene on the Move card only', async () => {
        await subplotDrag('narrative', { ...lighthouseSubplots, [path('11 Scene')]: KEEPERS }).drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(offered[0]?.options.map(option => Boolean(option.move.warning))).toEqual([true, false]);
    });

    it('the label under a finger never asks for Shift', () => {
        const { internals } = subplotDrag('narrative');
        const change = { kind: 'move', from: SHIPWRECK, to: KEEPERS } as const;
        expect(internals.previewDetail(change, [KEEPERS], [SHIPWRECK])).toContain('hold Shift');
        internals.byTouch = true;
        expect(internals.previewDetail(change, [KEEPERS], [SHIPWRECK])).toBe('Let go to choose Move or Add');
    });

    it('the label offers no Add for a scene already in the destination', () => {
        const { internals } = subplotDrag('narrative');
        const change = { kind: 'move', from: SHIPWRECK, to: KEEPERS } as const;
        for (const byTouch of [false, true]) {
            internals.byTouch = byTouch;
            expect(internals.previewDetail(change, [KEEPERS], [SHIPWRECK, KEEPERS])).toBe(`Subplots: ${KEEPERS}`);
        }
    });
});

describe('subplot ring drag — what the author sees', () => {
    it('a move outlines the whole destination ring, under the number squares, in its colour', () => {
        const { svg, hover, outlines } = subplotDrag('narrative');
        hover('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);

        expect(outlines()).toHaveLength(1);
        const [outline] = outlines();
        expect(outline.styles['--rt-membership-color']).toBe(slotOf(KEEPERS_RING));
        const expected = ringOutlinePath(innerROf(KEEPERS_RING), outerROf(KEEPERS_RING));
        expect(outline.children.map((child) => child.getAttribute('d'))).toEqual([expected, expected]);
        const order = svg.children;
        expect(order.indexOf(outline)).toBeLessThan(order.indexOf(svg.querySelector('.rt-number-squares')!));
    });

    it('the grabbed scene wears its own colour, then the destination\'s on a move', () => {
        const { internals, hover } = subplotDrag('narrative');
        const group = hover('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(group.styles['--rt-membership-color']).toBe(slotOf(KEEPERS_RING));

        internals.target = null;
        internals.updateFeedback();
        expect(group.styles['--rt-membership-color']).toBe(slotOf(SHIPWRECK_RING));
    });

    it('with Shift (add) the scene stays where it is, so it keeps its own colour', () => {
        const { hover, outlines } = subplotDrag('narrative');
        const group = hover('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(group.styles['--rt-membership-color']).toBe(slotOf(SHIPWRECK_RING));
        expect(outlines()).toHaveLength(1);
    });

    it('a drop that would change nothing outlines nothing', () => {
        const { hover, outlines } = subplotDrag('narrative', { ...lighthouseSubplots, [path('14 Scene')]: [SHIPWRECK, KEEPERS] });
        const group = hover('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(outlines()).toHaveLength(0);
        expect(group.styles['--rt-membership-color']).toBe(slotOf(SHIPWRECK_RING));
    });

    it('ending the drag clears the outline and the colour', () => {
        const { internals, hover, outlines } = subplotDrag('narrative');
        const group = hover('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        internals.reset();
        expect(outlines()).toHaveLength(0);
        expect(group.styles['--rt-membership-color']).toBeUndefined();
    });

    it('the confirmation wears the destination\'s colour, for a move and an add', async () => {
        await subplotDrag('narrative').drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        await subplotDrag('narrative').drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, true);
        expect(accents).toEqual([slotOf(KEEPERS_RING), slotOf(KEEPERS_RING)]);
    });
});

describe('which rings are subplots', () => {
    it('in Narrative and Chronologue the outer ring lists every scene and is no subplot', () => {
        for (const mode of ['narrative', 'chronologue']) {
            const { internals } = subplotDrag(mode);
            expect(internals.membershipOf(OUTER), mode).toBeNull();
            expect(internals.membershipOf(SHIPWRECK_RING), mode).toBe(SHIPWRECK);
        }
    });

    it('in Progress the outer ring is Main Plot: dragging from it moves Main Plot', async () => {
        const { internals, drag } = subplotDrag('progress');
        expect(internals.membershipOf(OUTER)).toBe('Main Plot');
        await drag('10 Scene', OUTER, SHIPWRECK_RING, false);
        expect(memberships[0].change).toEqual({ kind: 'move', from: 'Main Plot', to: SHIPWRECK });
        expect(shown[0].contextChange).toBe(`Main Plot → ${SHIPWRECK}`);
    });

    it('a scene with no Subplot field is in Main Plot: a drag drops Main Plot, Shift keeps it', async () => {
        const moved = subplotDrag('progress');
        await moved.drag('13 Scene', OUTER, SHIPWRECK_RING, false);
        expect(shown[0].contextChange).toBe(`Main Plot → ${SHIPWRECK}`);

        const added = subplotDrag('progress');
        await added.drag('13 Scene', OUTER, SHIPWRECK_RING, true);
        expect(shown[1].contextChange).toBe(`Main Plot → Main Plot, ${SHIPWRECK}`);
    });
});

describe('describeSceneFile', () => {
    it('names a scene the way the timeline does', () => {
        expect(describeSceneFile('14 Scene')).toBe(t('ui.subplotRingDragController.sceneNumber', { number: '14' }));
        expect(describeSceneFile('3 The Wreck')).toBe(t('ui.subplotRingDragController.sceneNumberLabel', { number: '3', label: 'The Wreck' }));
        expect(describeSceneFile('Untitled')).toBe('Untitled');
    });
});

type OuterTarget =
    | { type: 'scene'; group: FakeEl; sceneId: string; act: number; ring: number }
    | { type: 'void'; element: FakeEl; act: number; ring: number; startAngle: number; endAngle: number; isOuterRing: boolean };

type OuterInternals = {
    sourceSceneId: string | null;
    sourcePath: string | null;
    sourceSceneGroup: FakeEl | null;
    sourceItemType: 'Scene' | 'Beat';
    currentTarget: OuterTarget | null;
    finishDrag(): Promise<void>;
    isValidTarget(target: OuterTarget): boolean;
};

describe('a scene grabbed from All Scenes', () => {
    it.each(['narrative', 'chronologue'])('offers move and add from one membership in %s', async mode => {
        await subplotDrag(mode).drag('14 Scene', OUTER, KEEPERS_RING, false);
        expect(offered[0]?.chosen).toBe(0);
        expect(offered[0]?.options.map(o => o.title)).toEqual(['Move', 'Add']);
        expect(memberships[0].change).toEqual({ kind: 'move', from: SHIPWRECK, to: KEEPERS });
        expect(renumbered).toHaveLength(0);
    });

    it.each([0, 1, 2])('defaults to Add and permits replacing only the selected membership (%i)', async index => {
        confirmation.tap = index;
        const plots = [SHIPWRECK, 'Main Plot'];
        await subplotDrag('narrative', { ...lighthouseSubplots, [path('14 Scene')]: plots })
            .drag('14 Scene', OUTER, KEEPERS_RING, false);
        expect(offered[0]?.chosen).toBe(0);
        expect(offered[0]?.options.map(o => o.title)).toEqual(['Add', ...plots.map(p => 'Replace ' + p)]);
        expect(memberships[0].change).toEqual(index ? { kind: 'move', from: plots[index - 1], to: KEEPERS }
            : { kind: 'add', to: KEEPERS });
        expect(renumbered).toHaveLength(0);
    });

    it('does nothing when All Scenes lands on an existing subplot', async () => {
        await subplotDrag('chronologue', { ...lighthouseSubplots, [path('14 Scene')]: [SHIPWRECK, KEEPERS] })
            .drag('14 Scene', OUTER, KEEPERS_RING, false);
        expect(shown).toHaveLength(0);
        expect(memberships).toHaveLength(0);
    });

    it('understands implicit Main Plot and Shift without changing book order', async () => {
        await subplotDrag('narrative').drag('13 Scene', OUTER, KEEPERS_RING, true);
        expect(offered[0]?.chosen).toBe(1);
        expect(memberships[0].change).toEqual({ kind: 'add', to: KEEPERS });
        expect(renumbered).toHaveLength(0);
    });
});

describe('only an outer destination may reorder', () => {
    function outer(plugin = makePlugin(lighthouseSubplots)) {
        const { svg, groups } = buildTimeline();
        const controller = new OuterRingDragController({ plugin, renderScope } as never, svg as never, { onRefresh: () => {}, mode: 'narrative' });
        const internals = controller as unknown as OuterInternals;
        const grab = (basename: string): void => {
            const group = groups.get(`${OUTER}:${basename}`)!;
            internals.sourceSceneGroup = group;
            internals.sourceSceneId = group.querySelector('.rt-scene-path')!.id;
            internals.sourcePath = path(basename);
            internals.sourceItemType = group.getAttribute('data-item-type') as 'Scene' | 'Beat';
        };
        return { internals, groups, grab };
    }

    it('excludes subplot destinations from the reorder calculation', () => {
        const { internals, groups, grab } = outer();
        grab('14 Scene');
        const keepersScene = groups.get(`${KEEPERS_RING}:21 Scene`)!;
        expect(internals.isValidTarget({ type: 'scene', group: keepersScene, sceneId: 'k', act: 2, ring: KEEPERS_RING })).toBe(false);
        expect(internals.isValidTarget({ type: 'void', element: new FakeEl(['rt-void-cell']), act: 1, ring: KEEPERS_RING, startAngle: 0, endAngle: 0.1, isOuterRing: false })).toBe(false);
        expect(internals.isValidTarget({ type: 'void', element: new FakeEl(['rt-void-cell']), act: 2, ring: OUTER, startAngle: 0.8, endAngle: 0.9, isOuterRing: true })).toBe(true);
    });

    it('reorders without writing a subplot, whatever the target scene belongs to', async () => {
        const { internals, groups, grab } = outer();
        grab('14 Scene');
        const target = groups.get(`${OUTER}:12 Scene`)!;
        internals.currentTarget = { type: 'scene', group: target, sceneId: target.querySelector('.rt-scene-path')!.id, act: 1, ring: OUTER };
        await internals.finishDrag();

        expect(shown[0].actionSummary).toBe(`${t('ui.outerRingDragController.sceneNumber', { number: '14' })} | ${t('ui.outerRingDragController.sceneNumber', { number: '12' })}`);
        expect(renumbered[0].length).toBeGreaterThan(0);
        expect(renumbered[0].every((update) => update.subplots === undefined)).toBe(true);
        expect(memberships).toHaveLength(0);
    });

    it('with ripple rename on, the confirmation counts the other scene files it renames', async () => {
        const plugin = makePlugin(lighthouseSubplots);
        plugin.settings.enableManuscriptRippleRename = true;
        // The book holds one more scene than the ring shows; the move renumbers
        // the ring 1..n and the ripple then renames that scene to follow.
        const sceneData = [
            ...SCENES.map(([basename, act, itemType]) => ({ path: path(basename), itemType, actNumber: act + 1 })),
            { path: 'Book/30 Coda.md', itemType: 'Scene', actNumber: 3 },
        ];
        plugin.getSceneData = () => Promise.resolve(sceneData as never);
        const { internals, groups, grab } = outer(plugin);
        grab('14 Scene');
        const target = groups.get(`${OUTER}:12 Scene`)!;
        internals.currentTarget = { type: 'scene', group: target, sceneId: target.querySelector('.rt-scene-path')!.id, act: 1, ring: OUTER };
        await internals.finishDrag();

        expect(shown[0]).toMatchObject({ rippleRename: true, rippleRenameOtherCount: 1 });
    });

    it('with ripple rename off, the confirmation carries no ripple count', async () => {
        const { internals, groups, grab } = outer();
        grab('14 Scene');
        const target = groups.get(`${OUTER}:12 Scene`)!;
        internals.currentTarget = { type: 'scene', group: target, sceneId: target.querySelector('.rt-scene-path')!.id, act: 1, ring: OUTER };
        await internals.finishDrag();
        expect(shown[0].rippleRename).toBe(false);
        expect(shown[0].rippleRenameOtherCount).toBeUndefined();
    });
});


describe('native modal interaction after a ring drop', () => {
    it.each([true, false])('a pointer release on the confirmation controls never starts another drop (Begin=%s)', async (begin) => {
        confirmation.hold = true;
        const { drag, internals } = subplotDrag('narrative');
        const drop = drag('14 Scene', SHIPWRECK_RING, KEEPERS_RING, false);
        expect(shown).toHaveLength(1);
        // The window listener also receives the pointer-up preceding the
        // dialog's Begin/Cancel click. It must leave that one dialog alone.
        const buttonRelease = internals.onPointerUp({ shiftKey: false } as PointerEvent);
        try {
            expect(shown).toHaveLength(1);
        } finally {
            confirmation.resolvers.forEach((resolve, index) => resolve(index === 0 && begin));
            await Promise.all([drop, buttonRelease]);
        }
        expect(memberships).toHaveLength(begin ? 1 : 0);
    });
});

describe('a timeline in a popout window follows each press there', () => {
    const pointer = (type: string, x = 0, y = 0, extra: Record<string, unknown> = {}): Event =>
        Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, shiftKey: false, key: '', ...extra });

    beforeEach(() => {
        vi.useFakeTimers();
        timelineWindow = new EventTarget();
    });
    afterEach(() => {
        vi.useRealTimers();
        timelineWindow = new EventTarget();
    });

    type OuterPress = {
        dragging: boolean;
        sourceSceneGroup: FakeEl | null;
        startDrag(evt: Event, group: FakeEl): void;
        resolvePublishStageColorFromGroup(group: FakeEl): string;
        findDropTarget(evt: Event): OuterTarget | null;
    };

    function pressOuter(basename = '14 Scene') {
        const { svg, groups } = buildTimeline();
        const controller = new OuterRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope } as never, svg as never, { onRefresh: () => {}, mode: 'narrative' });
        const internals = controller as unknown as OuterPress;
        // The stage colour reads the theme's CSS, which a test has none of.
        internals.resolvePublishStageColorFromGroup = () => 'stage-colour';
        // Hit-testing needs a laid-out page; the pointer is over nothing unless a test says otherwise.
        internals.findDropTarget = () => null;
        internals.startDrag(pointer('pointerdown'), groups.get(`${OUTER}:${basename}`)!);
        return { svg, groups, internals };
    }

    it('replaces a stale press with the new primary scene and ignores a second finger', () => {
        const { groups, internals } = pressOuter();
        vi.advanceTimersByTime(700);
        const next = groups.get(`${OUTER}:12 Scene`)!;
        internals.startDrag(pointer('pointerdown', 0, 0, { isPrimary: false }), next);
        expect(internals.sourceSceneGroup).not.toBe(next);
        internals.startDrag(pointer('pointerdown', 0, 0, { isPrimary: true }), next);
        expect(internals.sourceSceneGroup).toBe(next);
        expect(internals.dragging).toBe(false);
        timelineWindow.dispatchEvent(new Event('blur'));
        vi.advanceTimersByTime(700);
        expect(internals.sourceSceneGroup).toBeNull();
        expect(isDragInteractionActive()).toBe(false);
    });

    it('forwards stationary Shift changes and locks the routed source while choosing', async () => {
        const { groups, internals } = pressOuter();
        let finish!: () => void;
        const waiting = new Promise<void>(resolve => { finish = resolve; });
        const subplots = { preview: () => true, prepare: vi.fn(), updateShift: vi.fn(), drop: vi.fn(() => waiting), clear: vi.fn() };
        Object.assign(internals, { subplots });
        timelineWindow.dispatchEvent(pointer('pointermove', 32));
        for (const type of ['keydown', 'keyup']) timelineWindow.dispatchEvent(pointer(type, 32, 0, { key: 'Shift' }));
        expect(subplots.updateShift.mock.calls).toEqual([[true], [false]]);
        timelineWindow.dispatchEvent(pointer('pointerup', 32));
        internals.startDrag(pointer('pointerdown'), groups.get(`${OUTER}:12 Scene`)!);
        expect(subplots.prepare).not.toHaveBeenCalled();
        expect(subplots.drop).toHaveBeenCalledTimes(1);
        finish();
        await vi.runAllTimersAsync();
        expect(internals.sourceSceneGroup).toBeNull();
    });

    it('a plain click on a scene ends in that window and never leaves the timeline in drag mode', () => {
        const { svg, internals } = pressOuter();
        expect(isDragInteractionActive()).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointerup'));
        // Past the hold that would promote an unreleased press into a drag.
        vi.advanceTimersByTime(1000);
        expect(isDragInteractionActive()).toBe(false);
        expect(internals.dragging).toBe(false);
        expect(svg.classList.contains('rt-dragging-outer')).toBe(false);
    });

    it('a drag onto another scene asks to confirm the reorder, once', async () => {
        confirmation.hold = true;
        const { groups, internals } = pressOuter();
        const target = groups.get(`${OUTER}:12 Scene`)!;
        internals.findDropTarget = () => ({ type: 'scene', group: target, sceneId: target.querySelector('.rt-scene-path')!.id, act: 1, ring: OUTER });
        timelineWindow.dispatchEvent(pointer('pointermove', 30, 0));
        expect(internals.dragging).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointerup', 30, 0));
        expect(shown).toHaveLength(1);
        // The release on the dialog's buttons is no longer part of the press.
        timelineWindow.dispatchEvent(pointer('pointerup', 30, 0));
        expect(shown).toHaveLength(1);
        confirmation.resolvers.forEach(resolve => resolve(false));
        await vi.runAllTimersAsync();
        expect(internals.sourceSceneGroup).toBeNull();
        expect(renumbered).toHaveLength(0);
    });

    it('Escape in that window cancels a drag', () => {
        const { svg, internals } = pressOuter();
        timelineWindow.dispatchEvent(pointer('pointermove', 30, 0));
        expect(svg.classList.contains('rt-dragging-outer')).toBe(true);
        timelineWindow.dispatchEvent(pointer('keydown', 30, 0, { key: 'Escape' }));
        expect(internals.dragging).toBe(false);
        expect(svg.classList.contains('rt-dragging-outer')).toBe(false);
    });

    it('a pointer the system takes back (pointercancel) ends the press with nothing moved', () => {
        const { internals } = pressOuter();
        timelineWindow.dispatchEvent(pointer('pointermove', 30, 0));
        timelineWindow.dispatchEvent(pointer('pointercancel', 30, 0));
        vi.advanceTimersByTime(1000);
        expect(internals.dragging).toBe(false);
        expect(isDragInteractionActive()).toBe(false);
        expect(shown).toHaveLength(0);
    });

    type SubplotPress = SubplotInternals & {
        startDrag(evt: Event, group: FakeEl): void;
        findTarget(evt: Event): { ring: number; element: FakeEl } | null;
    };

    it('a subplot drag moves the scene to the ring it is released on', async () => {
        const { svg, groups } = buildTimeline();
        const controller = new SubplotRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope, sceneData: [] } as never, svg as never, { mode: 'narrative', onRefresh: () => {} });
        const internals = controller as unknown as SubplotPress;
        internals.findTarget = () => ({ ring: KEEPERS_RING, element: new FakeEl(['rt-void-cell'], { 'data-ring': String(KEEPERS_RING) }) });
        internals.startDrag(pointer('pointerdown'), groups.get(`${SHIPWRECK_RING}:14 Scene`)!);
        expect(isSubplotDragActive()).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointermove', 30, 0));
        expect(internals.dragging).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointerup', 30, 0));
        await vi.runAllTimersAsync();
        expect(memberships).toEqual([{ path: path('14 Scene'), change: { kind: 'move', from: SHIPWRECK, to: KEEPERS } }]);
        expect(isSubplotDragActive()).toBe(false);
    });

    it.each(['touch', 'pen'])('uses the %s lift position even when the last move missed the ring', async (pointerType) => {
        const { svg, groups } = buildTimeline();
        const controller = new SubplotRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope, sceneData: [] } as never, svg as never, { mode: 'narrative', onRefresh: () => {} });
        const internals = controller as unknown as SubplotPress;
        internals.findTarget = event => (event as PointerEvent).clientX < 50 ? null : ({ ring: KEEPERS_RING, element: new FakeEl(['rt-void-cell'], { 'data-ring': String(KEEPERS_RING) }) });
        internals.startDrag(pointer('pointerdown', 0, 0, { pointerType, pointerId: 1 }), groups.get(`${SHIPWRECK_RING}:14 Scene`)!);
        expect(isSubplotDragActive()).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointermove', 30, 0, { pointerType, pointerId: 1 }));
        expect(internals.dragging).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointercancel', 0, 0, { pointerId: 2 }));
        expect(internals.dragging).toBe(true);
        timelineWindow.dispatchEvent(pointer('pointerup', 60, 0, { pointerType, pointerId: 1 }));
        await vi.runAllTimersAsync();
        expect(memberships).toEqual([{ path: path('14 Scene'), change: { kind: 'move', from: SHIPWRECK, to: KEEPERS } }]);
        expect(isSubplotDragActive()).toBe(false);
    });

    it('a plain click on a subplot ring scene never leaves a subplot drag armed', () => {
        const { svg, groups } = buildTimeline();
        const controller = new SubplotRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope, sceneData: [] } as never, svg as never, { mode: 'narrative', onRefresh: () => {} });
        const internals = controller as unknown as SubplotPress;
        internals.startDrag(pointer('pointerdown'), groups.get(`${SHIPWRECK_RING}:14 Scene`)!);
        timelineWindow.dispatchEvent(pointer('pointerup'));
        vi.advanceTimersByTime(1000);
        expect(internals.dragging).toBe(false);
        expect(isSubplotDragActive()).toBe(false);
        expect(svg.classList.contains('rt-dragging-subplot')).toBe(false);
    });
});

// Obsidian on a tablet opens a sidebar on a quick finger move, unless the touch
// starts on an element whose own style says touch-action: none.
describe('a finger drag is not a sidebar swipe', () => {
    beforeEach(() => { Platform.isMobile = true; });
    afterEach(() => { Platform.isMobile = false; });

    const kept = (svg: FakeEl, ring: number): Array<string | undefined> =>
        svg.querySelectorAll('.rt-scene-group[data-item-type="Scene"]')
            .filter(group => group.getAttribute('data-ring') === String(ring))
            .map(group => group.styles.touchAction);

    it("Narrative's outer ring keeps every scene's touch", () => {
        const { svg } = buildTimeline();
        new OuterRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope } as never, svg as never, { onRefresh: () => {}, mode: 'narrative' }).attach();
        expect(new Set(kept(svg, OUTER))).toEqual(new Set(['none']));
    });

    it("Chronologue's outer ring keeps every scene's touch", () => {
        const { svg } = buildTimeline();
        new ChronologueDragController({ plugin: makePlugin(lighthouseSubplots), renderScope } as never, svg as never, { onRefresh: () => {} } as never).attach();
        expect(new Set(kept(svg, OUTER))).toEqual(new Set(['none']));
    });

    it("the subplot rings keep every scene's touch", () => {
        const { svg } = buildTimeline();
        new SubplotRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope, sceneData: [] } as never, svg as never, { mode: 'narrative', onRefresh: () => {} }).attach();
        expect(kept(svg, SHIPWRECK_RING)).toEqual(['none']);
        expect(kept(svg, KEEPERS_RING)).toEqual(['none']);
    });

    it('a computer, which has no such swipe, is left as it was', () => {
        Platform.isMobile = false;
        const { svg } = buildTimeline();
        new OuterRingDragController({ plugin: makePlugin(lighthouseSubplots), renderScope } as never, svg as never, { onRefresh: () => {}, mode: 'narrative' }).attach();
        expect(new Set(kept(svg, OUTER))).toEqual(new Set(['']));
    });
});
