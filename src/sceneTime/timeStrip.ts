import type { ZoneChange } from './journeyClock';
import { setTooltip } from '../utils/domTooltip';
import { paragraphMarkKind, isRuleLine, type ReaderMark } from '../timetable/readerRail';
import { cueDescription, cueMarkerLabel, cueState, type ResolvedCue, type SceneTimeSnapshot } from './model';
import { t } from '../i18n';

/**
 * The Scene time strip: one graduated tick per paragraph, as on the scene reader's rail, with the time the
 * prose names on the tick's left (+2h, −3wk, 11:15a) and the story clock on its right (11a, Tue 9a, Nov 10).
 * The note editor, Reading view and Writing Studio all build it from these pieces.
 */
export type StripShows = 'both' | 'time' | 'clock';
/** Paragraphs above the cursor are read, the cursor's is current, the rest unread. Without a cursor every tick is plain. */
export type TickState = 'read' | 'current' | 'unread' | 'plain';
export type Carry = { label: string; estimated: boolean; setting?: string } | null;

/** Classes for the element holding a strip: its columns follow the "Time notation shows" setting. */
export function stripClasses(shows: StripShows | undefined): string[] {
    return ['ert-time-strip', `ert-time-shows-${shows === 'time' || shows === 'clock' ? shows : 'both'}`];
}

/** Each prose line's tick: a break after a rule line, dialogue for an opening quotation mark, otherwise narration. */
export function lineKinds(source: string, proseLines: ReadonlySet<number>): Map<number, ReaderMark['kind']> {
    const kinds = new Map<number, ReaderMark['kind']>();
    let afterRule = false;
    source.split('\n').forEach((line, index) => {
        const trimmed = line.trim();
        if (isRuleLine(trimmed)) { afterRule = true; return; }
        if (!trimmed) return;
        if (proseLines.has(index)) kinds.set(index, paragraphMarkKind(trimmed, afterRule));
        afterRule = false;
    });
    return kinds;
}

/**
 * One paragraph's tick. The scene's first paragraph (`start`) has the widest tick, in the Zero stage color,
 * as Chronologue's first date is; the end row below the last paragraph caps the strip in the Press color.
 */
export function createParagraphTick(parent: HTMLElement, kind: ReaderMark['kind'], start: boolean, state: TickState, top?: number): HTMLElement {
    // Drawing only: a screen reader has the prose itself.
    const tick = parent.createSpan({ cls: `ert-time-para-tick is-${state}`, attr: { 'aria-hidden': 'true' } });
    tick.toggleClass('is-dialogue', kind === 'dialogue');
    tick.toggleClass('is-long', kind === 'break');
    tick.toggleClass('is-cap', start);
    tick.toggleClass('is-start', start);
    if (top !== undefined) tick.style.setProperty('--ert-time-at', `${top}px`); // SAFE: measured paragraph position in a reading surface.
    return tick;
}

/** Where the scene ends: the end time ("~" when estimated) over the end day. Either can be unknown. */
export interface SceneEnd { time: string | null; estimated: boolean; date: string | null }

export function sceneEnd(snapshot: SceneTimeSnapshot): SceneEnd {
    const { endTimeLabel, endEstimated, endDateLabel } = snapshot.clock;
    return { time: endTimeLabel, estimated: endEstimated, date: endDateLabel };
}

/**
 * The end row, one line below the scene's last line: a wide tick, the end time and the end day under it, in the
 * Press stage color. `top` places it in a rendered strip; in the editor it sits under its row.
 */
export function createSceneEnd(parent: HTMLElement, end: SceneEnd, top?: number): HTMLElement {
    const row = parent.createDiv({ cls: 'ert-time-end' });
    if (top !== undefined) row.style.setProperty('--ert-time-end-at', `${top}px`); // SAFE: measured bottom of the scene's last paragraph.
    row.createSpan({ cls: 'ert-time-para-tick is-cap', attr: { 'aria-hidden': 'true' } });
    if (end.time) row.createSpan({ cls: 'ert-time-carry', text: `${end.estimated ? '~' : ''}${end.time}` });
    if (end.date) row.createSpan({ cls: 'ert-time-day', text: end.date });
    return row;
}

/** The clock a paragraph carries from the one before it, shown faint. */
export function createCarryClock(parent: HTMLElement, carry: Carry, top?: number): HTMLElement | null {
    if (!carry) return null;
    const clock = parent.createSpan({ cls: 'ert-time-carry', text: carry.label });
    if (carry.setting && parent.hasClass('ert-studio__time-strip')) {
        clock.addClass('has-setting-time');
        clock.createEl('small', { text: carry.setting });
    }
    clock.toggleClass('is-estimated', carry.estimated);
    if (top !== undefined) clock.style.setProperty('--ert-time-at', `${top}px`); // SAFE: measured paragraph position in a reading surface.
    return clock;
}

/**
 * Read, current and unread ticks for a scrolling view (Reading view, Writing Studio), as on the scene reader's rail:
 * the paragraph at the reading line is current, those above it read, those below unread. At the end of the view the
 * last tick is current.
 */
export function markReadingTicks(root: HTMLElement, readingLine: number, atEnd: boolean): void {
    const ticks = Array.from(root.querySelectorAll<HTMLElement>('.ert-time-para-tick'));
    if (!ticks.length) return;
    let current = 0;
    // A tick sits at the middle of its paragraph's first line, so a paragraph whose top has reached the line still counts.
    ticks.forEach((tick, index) => { if (tick.getBoundingClientRect().top <= readingLine + 20) current = index; });
    if (atEnd) current = ticks.length - 1;
    ticks.forEach((tick, index) => {
        tick.removeClass('is-plain');
        tick.toggleClass('is-read', index < current);
        tick.toggleClass('is-current', index === current);
        tick.toggleClass('is-unread', index > current);
    });
}

const followed = new WeakMap<HTMLElement, { update: () => void; stop: () => void; users: number }>();

/**
 * Keep the ticks inside `scroller` marked as it scrolls. Several strips in one view share one listener.
 * Returns the update to call after drawing, and a release for when the strip goes away.
 */
export function followReading(scroller: HTMLElement, readingLine: () => number): { update: () => void; release: () => void } {
    let entry = followed.get(scroller);
    if (!entry) {
        let frame = 0;
        const win = scroller.ownerDocument.defaultView;
        const mark = (): void => {
            frame = 0;
            markReadingTicks(scroller, readingLine(), scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2);
        };
        const update = (): void => { if (!frame && win) frame = win.requestAnimationFrame(mark); };
        scroller.addEventListener('scroll', update, { passive: true });
        entry = { update, stop: () => { scroller.removeEventListener('scroll', update); if (frame && win) win.cancelAnimationFrame(frame); }, users: 0 };
        followed.set(scroller, entry);
    }
    const current = entry;
    current.users++;
    return {
        update: current.update,
        release: () => {
            current.users--;
            if (current.users > 0) return;
            current.stop();
            followed.delete(scroller);
            // Reading view kept room for the strip while any section showed one.
            scroller.removeClass('ert-time-reading', 'ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
        },
    };
}

/** The phrases the strip shows: an unconfirmed one in dialogue ("Lunch at noon?") stays in the review window only. */
export function shownCues<T extends ResolvedCue>(cues: readonly T[]): T[] {
    return cues.filter(cue => !(cue.dialogue && !cue.decision));
}

/** The scene's start day and year, above the first tick's clock: "Sat Mar 31 2085". */
export function createStartDate(parent: HTMLElement, label: string, top?: number): HTMLElement {
    // The first tick's clock is where the scene starts, not a carried clock: show it solid.
    parent.querySelector('.ert-time-carry')?.addClass('is-start');
    const date = parent.createSpan({ cls: 'ert-time-day is-start', text: label });
    if (top !== undefined) date.style.setProperty('--ert-time-at', `${top}px`); // SAFE: measured paragraph position in a reading surface.
    return date;
}

/** The clock text a phrase shows beside its key: the new time when it moves the clock, or the moment a memory points to. */
export function keyClock(cue: ResolvedCue): string {
    const backward = cue.kind === 'backward' && !cue.decision;
    return cue.clockLabel && (cue.clockMoves || backward) ? cue.clockLabel : '';
}

/**
 * One time phrase: its key on the left, a gap over the tick, and the clock after it on the right. A memory
 * ("three weeks ago") shows the moment it points to. Clicking opens the phrase's review.
 */
export function createTimeKey(doc: Document, cue: ResolvedCue, open: (anchor: HTMLElement) => void, lane = 0): HTMLButtonElement {
    const button = doc.win.createEl('button');
    button.className = `ert-time-marker ert-time-${cueState(cue)}`;
    button.type = 'button';
    button.dataset.cueFrom = String(cue.from);
    button.style.setProperty('--ert-time-lane', String(lane)); // SAFE: stable stack position for phrases on one line.
    const backward = cue.kind === 'backward' && !cue.decision;
    const clockNote = !cue.clockLabel ? ''
        : ` · ${backward ? t('sceneTime.ruler.pointsBack', { clock: cue.clockLabel })
            : t(cue.clockEstimated ? 'sceneTime.ruler.estimatedStoryClock' : 'sceneTime.ruler.storyClock', { clock: cue.clockLabel })}`;
    setTooltip(button, `“${cue.quote}” · ${cueDescription(cue)}${clockNote} · ${t('sceneTime.ruler.clickToReview')}`);
    button.createSpan({ cls: 'ert-time-key', text: cueMarkerLabel(cue) ?? '?' }); // SAFE: a cue with no short label shows a question mark the author can click
    // The phrase's own tick, on its line, between the key and the clock (Eric, 2026-12-01).
    button.createSpan({ cls: 'ert-time-key-tick' });
    const clock = button.createSpan({ cls: 'ert-time-clock', text: keyClock(cue) });
    clock.toggleClass('is-estimated', !!cue.clockEstimated);
    clock.toggleClass('is-back', backward);
    button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); open(button); });
    return button;
}

/** Story time for a scene, start to where the prose has reached: "9a → ~3p". Null without a clock. */
export function storyTimeSpan(snapshot: SceneTimeSnapshot): string | null {
    const { startLabel, endLabel, endEstimated } = snapshot.clock;
    if (!endLabel) return startLabel;
    const end = `${endEstimated ? '~' : ''}${endLabel}`;
    return startLabel && (snapshot.journey || startLabel !== endLabel) ? `${startLabel} → ${end}` : end;
}

/**
 * The strip beside rendered prose, for drawRenderedStrip. Never aria-hidden:
 * its time marks are buttons a keyboard reaches, each named by its tooltip.
 */
export function createRenderedStrip(parent: HTMLElement): HTMLElement {
    return parent.createDiv();
}

/** A block of rendered prose beside which the strip draws a tick. */
export interface StripBlock { el: HTMLElement; kind: ReaderMark['kind']; arrival?: ZoneChange }

/**
 * Draw the strip beside rendered prose (Reading view, Writing Studio): a tick at the top of each block, each
 * time phrase where its words are, and the carried clock on blocks where the clock does not change.
 * `place` finds a phrase's words in the rendered text; a phrase it cannot find gets no key rather than a wrong one.
 */
export function drawRenderedStrip(strip: HTMLElement, options: {
    blocks: StripBlock[];
    cues: ResolvedCue[];
    carry: Carry;
    capFirst: boolean;
    /** The scene's end, drawn below the last block; null when these blocks are not the scene's last. */
    end: SceneEnd | null;
    /** The scene's start day and year, shown above the first block's clock when `capFirst`. */
    startDate: string | null;
    place: (cue: ResolvedCue, occurrence: number) => Range | null;
    /** A click on a phrase's mark, with the mark to place a popover by. */
    open: (cue: ResolvedCue, anchor: HTMLElement) => void;
}): void {
    strip.empty();
    const origin = strip.getBoundingClientRect().top;
    const first = options.blocks[0]?.el;
    const rowHeight = first ? parseFloat(first.ownerDocument.defaultView?.getComputedStyle(first).lineHeight ?? '') || 24 : 24; // SAFE: a line height of "normal", or an element with no window, parses to NaN; rows then use the 24 px default
    strip.style.setProperty('--ert-time-row-h', `${rowHeight}px`); // SAFE: the prose's own line height sizes each strip row.
    const occurrences = new Map<string, number>();
    // Occurrences count every phrase, so a hidden one in dialogue still keeps the next copy on its own words.
    const placed = options.cues.map(cue => {
        const occurrence = occurrences.get(cue.quote) ?? 0; // SAFE: counter; the first time a quote appears is occurrence zero
        occurrences.set(cue.quote, occurrence + 1);
        if (!shownCues([cue]).length) return null;
        const rect = options.place(cue, occurrence)?.getBoundingClientRect();
        return rect ? { cue, top: rect.top - origin + rect.height / 2 - rowHeight / 2 } : null;
    }).filter((item): item is { cue: ResolvedCue; top: number } => item !== null);
    let carry = options.carry;
    let next = 0;
    options.blocks.forEach((block, index) => {
        const box = block.el.getBoundingClientRect();
        const top = box.top - origin;
        const bottom = box.bottom - origin;
        const before = placed.filter((item, at) => at >= next && item.top < top - 1);
        for (const item of before) carry = carryAfter(carry, item.cue);
        next += before.length;
        const inside = placed.filter((item, at) => at >= next && item.top < bottom);
        createParagraphTick(strip, block.kind, index === 0 && options.capFirst, 'plain', top);
        if (block.arrival) carry = block.arrival.label ? {
            label: block.arrival.label, estimated: !!block.arrival.estimated, setting: block.arrival.setting,
        } : null;
        if (!inside.some(item => keyClock(item.cue))) createCarryClock(strip, carry, top);
        if (index === 0 && options.capFirst && options.startDate) createStartDate(strip, options.startDate, top);
        const lanes = new Map<number, number>();
        for (const item of inside) {
            const row = Math.round(item.top);
            const lane = lanes.get(row) ?? 0; // SAFE: a row with no cue yet starts in the first lane
            lanes.set(row, lane + 1);
            const key = createTimeKey(strip.ownerDocument, item.cue, anchor => options.open(item.cue, anchor), lane);
            key.style.setProperty('--ert-time-at', `${item.top}px`); // SAFE: measured position of the phrase's words.
            if (item.cue.settingLabel && keyClock(item.cue) && strip.hasClass('ert-studio__time-strip')) {
                const clock = key.querySelector('.ert-time-clock');
                clock?.addClass('has-setting-time');
                clock?.createEl('small', { text: item.cue.settingLabel });
            }
            strip.appendChild(key);
            carry = carryAfter(carry, item.cue);
        }
        next += inside.length;
        if (index === options.blocks.length - 1 && options.end) createSceneEnd(strip, options.end, bottom);
    });
}

function carryAfter(carry: Carry, cue: ResolvedCue): Carry {
    if (cue.clockMinutes === undefined) return carry;
    return cue.clockMinutes === null || !cue.clockLabel ? null : { label: cue.clockLabel, estimated: !!cue.clockEstimated, setting: cue.settingLabel };
}
