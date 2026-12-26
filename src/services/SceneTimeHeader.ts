import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { Component, MarkdownView, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { sceneTimeLabel, type SceneTimeLabel } from '../utils/sceneTimeLabel';
import type { SceneTimeService } from '../sceneTime/SceneTimeService';
import { SceneTimeModal } from '../sceneTime/SceneTimeModal';
import { elapsedLabel, type SceneTimeSnapshot } from '../sceneTime/model';
import { t, tCount } from '../i18n';

/** What the title bar draws for one scene: a 24-hour dial, the When, a meter of the Duration, and the figures beside it. */
export interface SceneTimeBadge {
    /** The scene's mark on the 24-hour dial, as an SVG path; null without a clock time. */
    dial: string | null;
    when: string;
    /** The start weekday; dropped in a narrow pane. */
    day: string;
    /** Shares of the Duration, 0 to 1: `confirmed` from confirmed cues, `estimated` with unconfirmed cues added; `over` once the cues run past it. Null without a Duration to measure against. */
    meter: { confirmed: number; estimated: number; over: boolean } | null;
    /** The planned end, at the meter's right end; dropped in a narrow pane. */
    end: string;
    /** Beside a meter, the time the cues add up to ("1h 5m"); without one, the Duration and the elapsed total as words. */
    figure: string;
    /** What the meter measures against, after the figure ("of 75 minutes"); dropped in a narrow pane. */
    of: string;
    /** Where the writing has reached and the cues still to review; dropped in a narrow pane. */
    detail: string;
    /** 'review': confirmed time disagrees. 'check': unconfirmed cues run past the Duration. 'match': every phrase is decided and the writing fits the Duration. */
    timing: 'review' | 'check' | 'match' | null;
    description: string;
}

const DIAL_CENTER = 12;
const DIAL_RADIUS = 10;
/** The shortest mark that still reads as a mark on a 20 px dial. */
const DIAL_MIN_SWEEP = 14;

/**
 * The scene's arc on a 24-hour dial with noon at the top, so daylight is the upper half.
 * `start` and `end` are minutes after midnight; a scene of a day or more circles the dial once.
 */
export function dialArc(start: number, end: number): string {
    const sweep = Math.min(359.9, Math.max(DIAL_MIN_SWEEP, (end - start) / 4));
    const from = (start - 720) / 4;
    const point = (degrees: number): string => {
        const radians = degrees * Math.PI / 180;
        return `${(DIAL_CENTER + DIAL_RADIUS * Math.sin(radians)).toFixed(2)} ${(DIAL_CENTER - DIAL_RADIUS * Math.cos(radians)).toFixed(2)}`;
    };
    return `M${point(from)}A${DIAL_RADIUS} ${DIAL_RADIUS} 0 ${sweep > 180 ? 1 : 0} 1 ${point(from + sweep)}`;
}

export function sceneTimeBadge(label: SceneTimeLabel, snapshot: SceneTimeSnapshot | null): SceneTimeBadge {
    const badge: SceneTimeBadge = { dial: label.dial ? dialArc(label.dial.start, label.dial.end) : null, when: label.when, day: label.day,
        meter: null, end: '', figure: [label.duration, label.end].filter(Boolean).join(' → '), of: '', detail: '', timing: null, description: label.description };
    if (!snapshot) return badge;
    const provisional = snapshot.estimated !== snapshot.elapsed;
    const total = provisional ? `~${elapsedLabel(snapshot.estimated)}` : snapshot.confirmed ? elapsedLabel(snapshot.elapsed) : null;
    const track = snapshot.duration;
    // Same leeway as the cue bar's duration line: red once confirmed time runs over, yellow while it rests on unconfirmed cues.
    const over = track?.status === 'over';
    // The check mark waits until every phrase is decided: stripes and a check together would say two things.
    badge.timing = snapshot.conflict || (over && track?.confirmed) ? 'review' : over ? 'check' : track?.status === 'match' && !snapshot.pending ? 'match' : null;
    // Where the prose has reached on the story clock, once it differs from the start.
    const { endLabel, endEstimated, startLabel } = snapshot.clock;
    const writtenTo = endLabel && (snapshot.journey || endLabel !== startLabel) ? `${endEstimated ? '~' : ''}${endLabel}` : null;
    const cues = snapshot.pending ? tCount('cue', snapshot.pending) : null;
    if (track) {
        const share = (minutes: number): number => Math.min(1, minutes / track.planned);
        badge.meter = { confirmed: share(snapshot.elapsed), estimated: share(snapshot.estimated), over };
        badge.end = label.end;
        badge.figure = total ?? label.duration;
        if (total) badge.of = t('sceneTime.header.ofDuration', { duration: label.duration });
        // Inside the Duration the meter says how far the writing has reached; past it, the clock does.
        badge.detail = [over && writtenTo ? `→ ${writtenTo}` : null, cues].filter(Boolean).join(' · ');
    } else {
        badge.figure = [badge.figure, t('sceneTime.header.elapsed', { total: total ?? '—' })].filter(Boolean).join(' · ');
        badge.detail = [writtenTo ? t('sceneTime.header.writtenTo', { clock: writtenTo }) : null, cues].filter(Boolean).join(' · ');
    }
    badge.description += `${writtenTo ? ` · ${t('sceneTime.header.writtenTo', { clock: writtenTo })}` : ''} · ${t(provisional ? 'sceneTime.header.descriptionProvisional' : 'sceneTime.header.description',
        { elapsed: elapsedLabel(snapshot.elapsed), estimated: elapsedLabel(snapshot.estimated), count: snapshot.pending })}`;
    if (badge.timing === 'review') badge.description += ` ${t('sceneTime.header.reviewTiming')}.`;
    else if (badge.timing === 'check' && track) badge.description += ` ${t('sceneTime.header.checkTiming')}: ${t('sceneTime.header.overDuration', { duration: elapsedLabel(track.planned) })}`;
    return badge;
}

const TIMING_ICON = { review: 'alert-triangle', check: 'alert-triangle', match: 'check' } as const;

function paintBadge(el: HTMLElement, badge: SceneTimeBadge): void {
    el.empty();
    el.toggleClass('ert-time-over', badge.timing === 'review');
    el.toggleClass('ert-time-over-provisional', badge.timing === 'check');
    el.toggleClass('ert-time-match', badge.timing === 'match');
    if (badge.dial) {
        const dial = el.createSvg('svg', { cls: 'ert-scene-time__dial', attr: { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' } });
        dial.createSvg('path', { cls: 'ert-scene-time__day', attr: { d: 'M2 12A10 10 0 0 1 22 12' } });
        dial.createSvg('path', { cls: 'ert-scene-time__night', attr: { d: 'M22 12A10 10 0 0 1 2 12' } });
        dial.createSvg('path', { cls: 'ert-scene-time__mark', attr: { d: badge.dial } });
    }
    const when = el.createSpan({ cls: 'ert-scene-time__when', text: badge.when });
    if (badge.day) when.createSpan({ cls: 'ert-scene-time__more', text: ` ${badge.day}` });
    if (badge.meter) {
        const meter = el.createSpan({ cls: 'ert-scene-time__meter' });
        meter.setCssProps({ '--ert-time-confirmed': `${badge.meter.confirmed * 100}%`, '--ert-time-estimated': `${badge.meter.estimated * 100}%` });
        if (badge.meter.over) el.createSpan({ cls: 'ert-scene-time__past' });
    }
    if (badge.end) el.createSpan({ cls: 'ert-scene-time__end ert-scene-time__more', text: badge.end });
    if (badge.figure) {
        const figure = el.createSpan({ cls: 'ert-scene-time__figure', text: badge.figure });
        if (badge.detail) figure.addClass('ert-scene-time__total');
        if (badge.of) figure.createSpan({ cls: 'ert-scene-time__more', text: ` ${badge.of}` });
    }
    if (badge.detail) el.createSpan({ cls: 'ert-scene-time__figure ert-scene-time__more', text: badge.detail });
    if (badge.timing) setIcon(el.createSpan({ cls: 'ert-scene-time__timing' }), TIMING_ICON[badge.timing]);
}

/** Owns only the timing badges inserted into open markdown view headers. */
export class SceneTimeHeader extends Component {
    private readonly badges = new Map<MarkdownView, { header: Element; el: HTMLElement; painted: string }>();
    private running = false;

    constructor(private readonly plugin: RadialTimelinePlugin, private readonly timing: SceneTimeService) { super(); }

    onload(): void {
        this.running = true;
        this.register(this.timing.subscribe(() => this.refresh()));
        const { workspace, metadataCache, vault } = this.plugin.app;
        this.registerEvent(workspace.on('layout-change', () => this.refresh()));
        this.registerEvent(workspace.on('active-leaf-change', () => this.refresh()));
        this.registerEvent(workspace.on('file-open', () => this.refresh()));
        this.registerEvent(metadataCache.on('changed', () => this.refresh()));
        this.registerEvent(metadataCache.on('resolved', () => this.refresh()));
        this.registerEvent(vault.on('rename', () => this.refresh()));
        this.registerEvent(vault.on('delete', () => this.refresh()));
        workspace.onLayoutReady(() => this.refresh());
    }

    refresh(): void {
        if (!this.running) return;
        const open = new Set<MarkdownView>();
        const mappings = getActiveFrontmatterMappings(this.plugin.settings);
        this.plugin.app.workspace.iterateAllLeaves(leaf => {
            const view = leaf.view;
            if (!(view instanceof MarkdownView)) return;
            const raw = view.file && this.plugin.app.metadataCache.getFileCache(view.file)?.frontmatter;
            const metadata = raw ? normalizeFrontmatterKeys(raw, mappings) : undefined;
            if (metadata?.Class !== 'Scene') return;
            const header = view.containerEl.querySelector('.view-header');
            if (!header) return;
            open.add(view);
            let entry = this.badges.get(view);
            if (!entry || !header.contains(entry.el)) {
                this.removeBadge(view);
                header.classList.add('ert-has-scene-time');
                const el = header.createSpan({ cls: 'ert-scene-time' });
                el.setAttribute('role', 'button');
                el.tabIndex = 0;
                const open = (): void => {
                    if (view.file) new SceneTimeModal(this.timing, view.file, () => view.getViewData()).open();
                };
                this.registerDomEvent(el, 'click', open);
                this.registerDomEvent(el, 'keydown', event => {
                    const key = (event as KeyboardEvent).key; // SAFE: registered for keydown on an HTML element.
                    if (key === 'Enter' || key === ' ') { event.preventDefault(); open(); }
                });
                header.insertBefore(el, header.querySelector(':scope > .view-actions'));
                entry = { header, el, painted: '' };
                this.badges.set(view, entry);
            }
            const badge = sceneTimeBadge(sceneTimeLabel(metadata.When, metadata.Duration), view.file && this.timing.snapshot(view.file, view.getViewData()));
            const painted = JSON.stringify(badge);
            if (entry.painted === painted) return;
            entry.painted = painted;
            paintBadge(entry.el, badge);
            setAccessibleLabel(entry.el, badge.description);
            setTooltip(entry.el, badge.description);
        });
        for (const view of this.badges.keys()) {
            if (!open.has(view)) this.removeBadge(view);
        }
    }

    private removeBadge(view: MarkdownView): void {
        const entry = this.badges.get(view);
        if (!entry) return;
        entry.header.classList.remove('ert-has-scene-time');
        entry.el.remove();
        this.badges.delete(view);
    }

    settingsChanged(): void {
        this.refresh();
        this.timing.scheduleRefreshAll();
    }

    onunload(): void {
        this.running = false;
        for (const view of this.badges.keys()) this.removeBadge(view);
    }
}
