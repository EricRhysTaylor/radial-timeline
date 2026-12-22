import { t } from '../../i18n';
import { renderInstrumentHeader } from '../../ui/ErtModal';
import { referenceDateIdentity, referenceMarkShapes, sharedReferenceMark, type ReferenceMark } from './layout';
import type { ReferenceDate, TimeReference } from './model';

/**
 * A date marker's popover, drawn as an Instrument Panel (Eric, 2026-12-22): the dialogs' title bar with a quiet
 * readout on the right, then one ruled zone per reference (its date and kind as a readout line, its label, the scene
 * it comes from and its passage), and any notes in the footer. Over a group of references the same popover, opened by
 * a click, lets you choose one.
 *
 * It doubles as a key to the timeline's symbols (Eric, 2026-12-22): down its left edge, each date carries its own
 * arrowhead or diamond, each scene its circle, and the title the symbol the popover opened from.
 */
export interface ReferencePopoverRow { reference: TimeReference; source: string; mark: ReferenceMark }
/** A symbol of the timeline: a date's mark, or a scene's circle. */
export type ReferenceSymbol = ReferenceMark | 'source';
export interface ReferencePopoverContent {
    symbol: ReferenceSymbol;
    title: string;
    /** The title bar's readout: the group's side of the timeline, then its years, how many references it holds, or the kind of its only one. */
    context: string;
    rows: ReferencePopoverRow[];
    /** False when the title is every row's date, so the rows don't repeat it. A lone row then leaves its kind to the title bar too. */
    datedRows: boolean;
    notes: string[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A date as a reader writes it: 1807, Jul 1811, Nov 27, 1811, Nov 27, 1811, 14:30. BCE dates keep their own text. */
export function readableReferenceDate(date: ReferenceDate): string {
    const at = new Date(date.start);
    const year = at.getUTCFullYear();
    if (year < 1 || /bce/i.test(date.text)) return date.text;
    const month = MONTHS[at.getUTCMonth()];
    if (date.precision === 'year') return String(year);
    if (date.precision === 'month') return `${month} ${year}`;
    const day = `${month} ${at.getUTCDate()}, ${year}`;
    if (date.precision === 'day') return day;
    return `${day}, ${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`;
}

/** A reference's date, or its span: Jul – Aug 1811 within a year, Dec 1811 – Mar 1812 across years. */
export function readableReferenceSpan(reference: TimeReference): string {
    const from = readableReferenceDate(reference.when);
    if (!reference.end) return from;
    const to = readableReferenceDate(reference.end);
    const sameYear = reference.when.precision === 'month' && reference.end.precision === 'month'
        && new Date(reference.when.start).getUTCFullYear() === new Date(reference.end.start).getUTCFullYear() && from !== reference.when.text;
    return sameYear ? `${from.split(' ')[0]} – ${to}` : `${from} – ${to}`;
}

/** The years a group of references covers: 1865 – 1875, 1184 BCE – 1811, or one year when they share it. */
export function referenceYears(references: TimeReference[]): string {
    if (!references.length) return '';
    const dates = references.flatMap(reference => reference.end ? [reference.when, reference.end] : [reference.when]);
    const year = (date: ReferenceDate): string => {
        const value = new Date(date.start).getUTCFullYear();
        return value < 1 ? `${1 - value} BCE` : String(value); // there is no year 0: 0 is 1 BCE
    };
    const from = year(dates.reduce((first, date) => date.start < first.start ? date : first));
    const to = year(dates.reduce((last, date) => date.end > last.end ? date : last));
    return from === to ? from : `${from} – ${to}`;
}

export function referencePopoverContent(extent: string | undefined, rows: ReferencePopoverRow[], options: { clipped: boolean; planetCalendar: boolean }): ReferencePopoverContent {
    const dates = new Set(rows.map(row => referenceDateIdentity(row.reference)));
    const several = dates.size > 1;
    const extentLabel = extent === 'earlier' || extent === 'later' ? t(`timeReferences.${extent}`) : '';
    const readout = several ? referenceYears(rows.map(row => row.reference))
        : rows.length > 1 ? t('timeReferences.referenceCount', { count: rows.length })
        : rows[0] ? t(`timeReferences.kinds.${rows[0].reference.kind}`) : '';
    return {
        symbol: sharedReferenceMark(rows.map(row => row.mark)),
        title: several ? t('timeReferences.dateCount', { count: dates.size }) : rows[0] ? readableReferenceSpan(rows[0].reference) : '',
        context: [extentLabel, readout].filter(Boolean).join(' · '),
        rows,
        datedRows: several,
        notes: [options.clipped ? t('timeReferences.overlapsRange') : '', options.planetCalendar ? t('timeReferences.earthCalendar') : ''].filter(Boolean),
    };
}

/**
 * A source circle's popover: the scene as its title, with how many references it has when there are several, then
 * each reference in the order the author declared them. The rows leave out the source, which the title names.
 */
export function sourcePopoverContent(source: string, rows: ReferencePopoverRow[], options: { planetCalendar: boolean }): ReferencePopoverContent {
    return {
        symbol: 'source',
        title: source,
        context: rows.length > 1 ? t('timeReferences.referenceCount', { count: rows.length }) : '',
        rows: rows.map(row => ({ ...row, source: '' })),
        datedRows: true,
        notes: options.planetCalendar ? [t('timeReferences.earthCalendar')] : [],
    };
}

/**
 * Level with its marker, just outside the timeline on the marker's side (the timeline's `radius` from its center), so
 * it covers no scenes and leaves the route in view; kept inside the window.
 */
export function popoverPosition(anchor: { left: number; top: number; right: number; bottom: number }, center: { x: number; y: number }, radius: number,
    size: { width: number; height: number }, viewport: { width: number; height: number }): { left: number; top: number } {
    const gap = 12, margin = 8;
    const middle = (anchor.left + anchor.right) / 2;
    const outward = middle >= center.x ? center.x + radius + gap : center.x - radius - gap - size.width;
    const left = Math.min(Math.max(margin, outward), viewport.width - size.width - margin);
    const top = Math.min(Math.max(margin, (anchor.top + anchor.bottom) / 2 - size.height / 2), viewport.height - size.height - margin);
    return { left, top };
}

/** Draws a symbol as the timeline shows it at the top of the ring: back in time points left, forward right. */
function drawSymbol(parent: HTMLElement, symbol: ReferenceSymbol, prepend = false): void {
    const svg = parent.createSvg('svg', { cls: 'ert-time-reference-popover__symbol', prepend, attr: { viewBox: '-8 -8 16 16', 'aria-hidden': 'true' } });
    if (symbol === 'source') svg.createSvg('circle', { attr: { r: 5 } });
    else for (const points of referenceMarkShapes(0, 0, -Math.PI / 2, 5, symbol)) svg.createSvg('polygon', { attr: { points } });
}

export class ReferencePopover {
    private el: HTMLElement | null = null;
    /** Opened by a click to choose among references; hover leaves it alone until it closes. */
    pinned = false;
    /** True only while Escape hands focus back to the marker. */
    returningFocus = false;
    /** The marker a pinned popover was opened from, so Escape can hand keyboard focus back to it. */
    private anchor: SVGElement | HTMLElement | null = null;

    constructor(private readonly doc: Document) {}

    contains(target: EventTarget | null): boolean {
        const view = this.doc.defaultView;
        return !!this.el && !!view && target instanceof view.Node && this.el.contains(target);
    }

    /** Whether it stands open, waiting for a choice, from this marker. */
    openedFrom(marker: Element): boolean {
        return this.pinned && this.anchor === marker;
    }

    show(content: ReferencePopoverContent, anchor: Element, center: { x: number; y: number }, radius: number, choose?: (reference: TimeReference) => void,
        preview?: (reference: TimeReference | null) => void, presence?: (inside: boolean) => void): void {
        this.hide();
        const el = this.doc.body.createDiv({ cls: 'ert-ui ert-time-reference-popover' });
        const panel = el.createDiv({ cls: 'ert-modal-container ert-modal-container--zoned' });
        const header = renderInstrumentHeader(panel, { title: content.title, context: content.context });
        drawSymbol(header.querySelector<HTMLElement>('.ert-modal-title')!, content.symbol, true);
        const body = panel.createDiv({ cls: 'ert-modal-body' });
        for (const { reference, source, mark } of content.rows) {
            const row = choose
                ? body.createEl('button', { cls: 'ert-time-reference-popover__row', attr: { type: 'button' } })
                : body.createDiv({ cls: 'ert-time-reference-popover__row' });
            if (content.datedRows || content.rows.length > 1) {
                drawSymbol(row, mark);
                const readout = row.createDiv({ cls: 'ert-time-reference-popover__readout' });
                if (content.datedRows) readout.createSpan({ cls: 'ert-time-reference-popover__date', text: readableReferenceSpan(reference) });
                readout.createSpan({ cls: 'ert-modal-context', text: t(`timeReferences.kinds.${reference.kind}`) });
            }
            row.createDiv({ cls: 'ert-time-reference-popover__label', text: reference.label });
            if (source) {
                drawSymbol(row, 'source');
                row.createDiv({ cls: 'ert-time-reference-popover__source', text: source });
            }
            if (reference.passage) row.createDiv({ cls: 'ert-time-reference-popover__passage', text: `“${reference.passage}”` });
            row.onpointerenter = () => preview?.(reference);
            row.onpointerleave = () => preview?.(null);
            if (choose) {
                row.onfocus = () => preview?.(reference);
                row.onclick = () => { this.hide(); choose(reference); };
            }
        }
        if (content.notes.length) {
            const footer = panel.createDiv({ cls: 'ert-modal-footer' });
            for (const note of content.notes) footer.createSpan({ cls: 'ert-time-reference-popover__note', text: note });
        }
        const win = this.doc.defaultView;
        const box = anchor.getBoundingClientRect();
        const at = popoverPosition(box, center, radius, { width: el.offsetWidth, height: el.offsetHeight }, { width: win?.innerWidth ?? 0, height: win?.innerHeight ?? 0 }); // SAFE: a document without a window has no viewport to fit; the popover stays at its anchor
        el.setCssProps({ '--ert-popover-left': `${at.left}px`, '--ert-popover-top': `${at.top}px` });
        this.el = el;
        el.onpointerenter = () => presence?.(true);
        el.onpointerleave = () => presence?.(false);
        this.pinned = !!choose;
        this.anchor = choose && win && (anchor.instanceOf(win.SVGElement) || anchor.instanceOf(win.HTMLElement)) ? anchor : null;
        if (choose) el.querySelector<HTMLButtonElement>('button')?.focus();
    }

    hide(): void {
        this.el?.remove();
        this.el = null;
        this.pinned = false;
        this.anchor = null;
    }

    /** Close on Escape: when focus was in the popover, return it to the marker instead of dropping it on the page. */
    dismiss(): void {
        const anchor = this.el?.contains(this.doc.activeElement) ? this.anchor : null;
        this.hide();
        if (!anchor?.isConnected) return;
        // Focus events fire during focus(); the flag tells the marker's focus
        // handler not to reopen the popover Escape just closed.
        this.returningFocus = true;
        try { anchor.focus(); } finally { this.returningFocus = false; }
    }
}
