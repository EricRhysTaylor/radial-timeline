/**
 * The panes scripts/check-layout.mjs measures: the real timeline header and
 * the real Writing Studio, drawn by the plugin's own view classes in a browser
 * page with sample books. Nothing here copies the plugin's markup, so a new
 * control in either view is measured without a change to this file.
 */
import { RadialTimelineView } from '../../src/view/TimeLineView';
import { WritingStudioView } from '../../src/writingStudio/WritingStudioView';
import { createSearchState } from '../../src/services/searchState';
import { language, TFile } from './obsidian';
import { missing, overlaps, outside, searchIconOutsideField, shown, visibleControls, type Problem } from './measure';

const LONG_TITLE = 'The Unabridged Correspondence of Two Sisters, Volume Two';
const BOOKS = [
    { id: 'b1', title: LONG_TITLE, sourceFolder: 'Book' },
    { id: 'b2', title: 'Emma', sourceFolder: 'Second' },
];
const NOTHING = () => {};
const SUBSCRIBE = () => NOTHING;

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
/** A resize reaches the views through ResizeObserver, then one animation frame; the second frame shows the result. */
const settled = async () => { await frame(); await frame(); await frame(); };

interface Host { app: object; plugin: object }

/** The session button's three widths: an icon, the minutes left, or the word Complete. */
type Session = 'icon' | 'minutes' | 'complete';

function sessionService(session: Session) {
    const active = session === 'complete'
        ? { id: 's', mode: 'drafting', targetMode: 'time', goalMinutes: 25, bookTitle: LONG_TITLE }
        : null;
    return {
        markActiveSessionSeen: () => Promise.resolve(),
        maybeHandleIdle: () => Promise.resolve(false),
        getActiveSession: () => active,
        getActiveElapsedMs: () => 26 * 60000,
        getDefaultGoalMinutes: () => 120,
        getDefaultGoalWords: () => 1000,
        isPostSessionsToFeedEnabled: () => false,
        getDailySessionProgress: () => session === 'icon'
            ? { targetMode: 'time', dailyTargetMinutes: 120, remainingMinutes: 0, sessionsCompleted: 2, minutesLogged: 130, wordsLogged: 0 }
            : { targetMode: 'time', dailyTargetMinutes: 120, remainingMinutes: 120, sessionsCompleted: 0, minutesLogged: 0, wordsLogged: 0 },
    };
}

function host(session: Session, scenes: object[] = [], community = true): Host {
    const files = new Map(scenes.map(scene => [(scene as { path: string }).path, new TFile((scene as { path: string }).path)]));
    const app = {
        workspace: {
            on: () => ({}), getLeavesOfType: () => [], onLayoutReady: (run: () => void) => run(), requestSaveLayout: NOTHING,
        },
        vault: {
            on: () => ({}), getFiles: () => [...files.values()], getMarkdownFiles: () => [...files.values()],
            getAbstractFileByPath: (path: string) => files.get(path) ?? null,
            cachedRead: () => Promise.resolve(PROSE),
        },
        metadataCache: { on: () => ({}), getFileCache: () => null },
        loadLocalStorage: () => null,
        saveLocalStorage: NOTHING,
    };
    const settings = { currentMode: 'narrative', books: BOOKS, activeBookId: 'b1', timelineScope: 'book', showSceneTimeCueBar: true, chronologueClock: 'home' };
    const lamps = Array.from({ length: 12 }, () => ({ state: 'lit' }));
    const plugin = {
        app, settings, openScenePaths: new Set<string>(), searchState: createSearchState(),
        getRendererService: () => null,
        getWritingSessionService: () => service,
        communityMailbox: { subscribe: SUBSCRIBE, onWake: NOTHING, view: () => ({ visible: community, answer: { requests_unread: 12, requests_new: 0, support_unread: 12, replies: { count: 3, latest_post_id: null }, desk_lamp_invites: 0 }, error: null, sync: null, nextAutoSyncAt: null }) },
        deskLamps: { subscribe: SUBSCRIBE, onWake: NOTHING, view: () => ({ visible: community, answer: { lit: lamps, invites: [], friends: 12 }, error: null, bulletins: [], own: { state: 'off' } }) },
        sceneTime: { subscribe: SUBSCRIBE, snapshot: () => null, stamp: () => null },
        saveSettings: () => Promise.resolve(),
        getSceneData: () => Promise.resolve(scenes),
    };
    const service = sessionService(session);
    return { app, plugin };
}

/** A pane as wide as the check asks, in the page as Obsidian would place it. */
function mount(view: { containerEl: HTMLElement }, type: string): HTMLElement {
    const leaf = document.body.createDiv('workspace-leaf mod-active');
    view.containerEl.dataset.type = type;
    leaf.appendChild(view.containerEl);
    return leaf;
}

// ── Timeline header ──────────────────────────────────────────────────────

interface HeaderPane { name: string; mode: string; community: boolean; leaf: HTMLElement; header: HTMLElement }

/** One mode with everything it can show switched on. */
function timelinePane(name: string, mode: string, session: Session, community: boolean): HeaderPane {
    const { app, plugin } = host(session, [], community);
    const view = new RadialTimelineView({ app } as never, plugin as never);
    const leaf = mount(view, 'radial-timeline');
    // A scene in another time zone brings out the Home / Local switch.
    view.sceneData = [{ date: '', clock: { away: true, home: { kind: 'iana', id: 'Europe/London' } } }] as never;
    view.syncBookHeader();
    view.currentMode = mode;
    // What each mode's controller does once it has drawn the timeline.
    if (mode === 'chronologue') view.showChronologueSubNav({ hasAlt: true });
    if (mode === 'narrative') view.showNarrativeSubNav({ runtimeNoData: false });
    if (view.subplotKeyTriggerEl) view.subplotKeyTriggerEl.hidden = false;
    return { name, mode, community, leaf, header: view.containerEl.querySelector<HTMLElement>('.view-header')! };
}

/** Controls an author must be able to reach at every width. One selector per control; a list means any one of them. */
const HEADER_MUST_SHOW: Record<string, string> = {
    'Back': '.view-header-nav-buttons button:first-child',
    'Forward': '.view-header-nav-buttons button:last-child',
    'Writing session': '.ert-timeline-session',
    'Mailbox': '.ert-timeline-mailbox',
    'Desk Lamps': '.ert-timeline-desk-lamps',
    'Subplot key': '.ert-timeline-subplot-key__trigger',
    'Scene details': '.ert-scene-details-toggle',
    'Progress mode': '.ert-timeline-mode-nav__btn[data-mode="progress"]',
    'Narrative mode': '.ert-timeline-mode-nav__btn[data-mode="narrative"]',
    'Chronologue mode': '.ert-timeline-mode-nav__btn[data-mode="chronologue"]',
    'Gossamer mode': '.ert-timeline-mode-nav__btn[data-mode="gossamer"]',
    'Search field': '.ert-timeline-search__input',
    'Search button': '.ert-timeline-search__button',
    'Book selector': '.ert-timeline-book__select',
    'More options': '.view-action',
};

const COMMUNITY_ONLY = ['Mailbox', 'Desk Lamps'];

const TIMELINE_KEY = { 'Timeline key': '.ert-timeline-legend__trigger' };
const ALIGNMENT = { 'Subplot alignment': '[data-alignment]' };
/** What each mode adds, with everything timelinePane switches on for it. */
const MODE_MUST_SHOW: Record<string, Record<string, string>> = {
    progress: TIMELINE_KEY,
    narrative: { ...TIMELINE_KEY, ...ALIGNMENT, 'Runtime': '[data-submode="runtime"]', 'Pulse heatmap': '[data-submode="heatmap"]' },
    chronologue: {
        ...TIMELINE_KEY, ...ALIGNMENT, 'Shift': '[data-submode="shift"]', 'Alt': '[data-submode="alt"]', 'Compressed time': '[data-submode="time"]',
        'Home clock': '[data-submode="clock-home"]', 'Local clock': '[data-submode="clock-local"]',
    },
    gossamer: ALIGNMENT,
};

let headers: HeaderPane[] = [];

/** One pane per mode, with or without Mailbox and Desk Lamps; the sessions differ so every width of that button is met. */
function buildHeaders(code: string, community: boolean): void {
    language.code = code;
    const pane = (mode: string, session: Session) => timelinePane(
        `${mode[0].toUpperCase()}${mode.slice(1)}${community ? ' with Community' : ''}`, mode, session, community,
    );
    headers = [pane('progress', 'minutes'), pane('narrative', 'minutes'), pane('chronologue', 'complete'), pane('gossamer', 'icon')];
}

/** Settings, Help and the rest: each has its own button, or one menu holds them all. */
function missingActions(header: HTMLElement): Problem[] {
    if (shown(header.querySelector('.ert-timeline-title-menu')!)) return [];
    const buttons = Array.from(header.querySelectorAll('.ert-timeline-title-action'));
    if (!buttons.length) return [{ what: 'Timeline actions is not shown' }];
    return buttons.filter(button => !shown(button)).map(button => ({ what: `${button.getAttribute('aria-label')} is not shown, and nor is the menu that holds it` }));
}

/** Resize every timeline pane, let each refit itself, and measure it. */
async function measureHeaders(width: number): Promise<Problem[]> {
    headers.forEach(pane => { pane.leaf.style.width = `${width}px`; });
    await settled();
    return headers.flatMap(({ name, mode, community, leaf, header }) => {
        const controls = visibleControls(header);
        const mustShow = Object.entries({ ...HEADER_MUST_SHOW, ...MODE_MUST_SHOW[mode] }).filter(([control]) => community || !COMMUNITY_ONLY.includes(control));
        const bar = outside([{ el: header, name: 'the header' }], leaf, 'the pane', 'sides');
        return [...missing(controls, mustShow), ...missingActions(header), ...bar, ...outside(controls, header, 'the header'), ...searchIconOutsideField(controls), ...overlaps(controls)]
            .map(problem => ({ ...problem, where: `Timeline header, ${name}`, width }));
    });
}

// ── Writing Studio ───────────────────────────────────────────────────────

const PROSE = Array.from({ length: 6 }, () => 'She read the letter twice before she folded it away, and then she walked down to the harbour to see whether the evening boat had come in, although she knew quite well that it had not.').join('\n\n');

function sampleScenes(): object[] {
    return Array.from({ length: 24 }, (_, index) => ({
        itemType: 'Scene', date: '', title: `${index + 1} The Letter from the Harbour Master`, path: `Book/${index + 1} The Letter.md`,
        subplot: index % 3 ? 'Main Plot' : 'The Harbour', act: String(1 + Math.floor(index / 8)), actNumber: 1 + Math.floor(index / 8),
        Chapter: index % 4 ? undefined : `The Long Way Home, Part ${index / 4 + 1}`,
        when: new Date(2026, 2, index + 1, 9, 30), status: 'Complete', 'Publish Stage': 'Author',
        synopsis: 'A letter arrives with the evening boat and changes what everyone in the house thinks they know.',
    }));
}

const STUDIO_MUST_SHOW: Record<string, string> = {
    'Read': '[data-studio-control="mode-read"]',
    'Review': '[data-studio-control="mode-review"]',
    'Time': '[data-studio-control="mode-time"]',
    'Whole book or chapter': '[data-studio-control="scope"]',
    'Act': '[data-studio-control="act"]',
    'Previous scene': '[data-studio-control="scene--1"]',
    'Next scene': '[data-studio-control="scene-1"]',
};

interface StudioPane { name: string; leaf: HTMLElement; root: HTMLElement }
const studios: StudioPane[] = [];

async function buildStudios(code: string): Promise<void> {
    language.code = code;
    // Time first: its strip takes room beside the text. Read is the plain page.
    for (const mode of ['time', 'read']) {
        const { app, plugin } = host('icon', sampleScenes());
        const view = new WritingStudioView({ app } as never, plugin as never);
        const leaf = mount(view, 'radial-timeline-writing-studio');
        leaf.style.width = '1200px';
        view.load();
        await view.onOpen();
        const root = view.containerEl.querySelector<HTMLElement>('.ert-studio')!;
        for (let tries = 0; !root.querySelector('.ert-studio__prose p') && tries < 200; tries++) await frame();
        if (!root.querySelector('.ert-studio__prose p')) throw new Error('Writing Studio did not draw the sample book.');
        const button = () => root.querySelector<HTMLElement>(`[data-studio-control="mode-${mode}"]`);
        button()?.click();
        for (let tries = 0; button()?.getAttribute('aria-pressed') !== 'true' && tries < 200; tries++) await frame();
        if (button()?.getAttribute('aria-pressed') !== 'true') throw new Error(`Writing Studio did not switch to ${mode}.`);
        studios.push({ name: mode === 'time' ? 'Time' : 'Read', leaf, root });
    }
}

const box = (el: Element) => el.getBoundingClientRect();

/** The three layouts writing-studio.css promises, by Writing Studio's own width: the pane less Obsidian's padding. */
function studioColumns(root: HTMLElement, width: number): string[] {
    const [nav, contents, main, details] = ['nav', 'nav-panel', 'main', 'details'].map(part => root.querySelector<HTMLElement>(`.ert-studio__${part}`)!);
    const wrong: string[] = [];
    const say = (ok: boolean, what: string) => { if (!ok) wrong.push(what); };
    const apart = (a: Element, b: Element) => box(a).right <= box(b).left + 0.5;
    const sameRow = (a: Element, b: Element) => Math.abs(box(a).top - box(b).top) < 1;
    say(shown(main), 'the text is not shown');
    if (width >= 1000) {
        say(shown(details) && sameRow(main, details) && apart(main, details), 'the scene details are not beside the text');
    } else {
        say(!shown(details), 'the scene details are shown before they are opened');
    }
    if (width >= 720) {
        say(shown(contents) && sameRow(nav, main) && apart(nav, main), 'the contents are not beside the text');
    } else {
        say(!shown(contents), 'the contents are shown before they are opened');
        say(shown(nav) && box(nav).bottom <= box(main).top + 0.5, 'the contents strip is not above the text');
        say(box(main).width > width - 2, 'the text does not have the full width');
    }
    // Room to read in: the side columns must never squeeze the text to a ribbon.
    say(box(main).width >= Math.min(width - 2, 440), `the text column is only ${Math.round(box(main).width)} wide`);
    return wrong;
}

/** The parts that fold away in a narrow pane, each with the button that opens it. */
const STUDIO_PANELS: Record<string, { button: string; panel: string }> = {
    'scene details': { button: '.ert-studio__details-toggle', panel: '.ert-studio__details' },
    'contents': { button: '.ert-studio__strip', panel: '.ert-studio__nav-panel' },
};

/** Open a folded panel with its own button, measure it, and close it again. */
async function studioPanel(root: HTMLElement, name: string): Promise<Problem[]> {
    const { button, panel } = STUDIO_PANELS[name];
    const toggle = root.querySelector<HTMLElement>(button)!;
    if (!shown(toggle)) return [{ what: `the button that opens the ${name} is not shown` }];
    const problems = outside([{ el: toggle, name: `the button that opens the ${name}` }], root, 'the pane');
    toggle.click();
    await settled();
    const el = root.querySelector<HTMLElement>(panel)!;
    problems.push(...shown(el) ? outside([{ el, name: `the open ${name} panel` }], root, 'the pane') : [{ what: `the ${name} did not open` }]);
    problems.push(...outside(visibleControls(el, true), el, `the open ${name} panel`, 'sides'));
    root.querySelector<HTMLElement>(button)!.click();
    await settled();
    if (shown(el)) problems.push({ what: `the ${name} did not close` });
    return problems.map(problem => ({ ...problem, panel: name }));
}

/** Leave a panel open for a picture: measuring closed it again. */
async function openStudioPanel(where: string, name: string): Promise<void> {
    const { button, panel } = STUDIO_PANELS[name];
    const { root } = studios.find(pane => `Writing Studio, ${pane.name}` === where)!;
    if (!shown(root.querySelector(panel)!)) root.querySelector<HTMLElement>(button)!.click();
    await settled();
}

async function measureStudios(width: number): Promise<Problem[]> {
    for (const { leaf, root } of studios) {
        const padding = getComputedStyle(root.parentElement!);
        leaf.style.width = `${width + parseFloat(padding.paddingLeft) + parseFloat(padding.paddingRight)}px`;
    }
    await settled();
    const found: Problem[] = [];
    for (const { name, leaf, root } of studios) {
        const head = root.querySelector<HTMLElement>('.ert-studio__head')!;
        const controls = visibleControls(head);
        const problems: Problem[] = [
            ...studioColumns(root, width).map(what => ({ what })),
            ...outside([{ el: root, name: 'Writing Studio' }], leaf, 'the pane', 'sides'),
            ...missing(controls, Object.entries(STUDIO_MUST_SHOW)),
            ...outside(controls, head, 'the reading header'),
            ...overlaps(controls),
            ...outside([{ el: head, name: 'the reading header' }], root, 'the pane'),
            ...['nav', 'main', 'details'].map(part => root.querySelector<HTMLElement>(`.ert-studio__${part}`)!)
                .filter(shown).flatMap(el => outside([{ el, name: el.className }], root, 'the pane')),
        ];
        if (width < 1000) problems.push(...await studioPanel(root, 'scene details'));
        if (width < 720) problems.push(...await studioPanel(root, 'contents'));
        found.push(...problems.map(problem => ({ ...problem, where: `Writing Studio, ${name}`, width })));
    }
    return found;
}

/** Show one pane alone, for a picture. False when this page does not have it. */
function showOnly(where: string): boolean {
    const panes = [...headers.map(pane => ({ ...pane, view: 'Timeline header' })), ...studios.map(pane => ({ ...pane, view: 'Writing Studio' }))];
    const wanted = panes.find(pane => `${pane.view}, ${pane.name}` === where);
    if (wanted) panes.forEach(pane => { pane.leaf.style.display = pane === wanted ? '' : 'none'; });
    return wanted !== undefined;
}

/** One measurement after another without leaving the page. */
const each = (measure: (width: number) => Promise<Problem[]>) => async (widths: number[]) => {
    const found: Problem[] = [];
    for (const width of widths) found.push(...await measure(width));
    return found;
};

Object.assign(window, { layoutCheck: { buildHeaders, measureHeaders: each(measureHeaders), buildStudios, measureStudios: each(measureStudios), openStudioPanel, showOnly } });
