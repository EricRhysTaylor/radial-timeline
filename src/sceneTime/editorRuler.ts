import { setTooltip } from '../utils/domTooltip';
import { StateEffect } from '@codemirror/state';
import { EditorView, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from '@codemirror/view';
import { editorInfoField, setIcon } from 'obsidian';
import { clockBefore, durationSegment, elapsedLabel, type DurationSegment, type ResolvedCue, type SceneTimeSnapshot } from './model';
import type { SceneTimeService } from './SceneTimeService';
import { openSceneLineTime } from './ManualTimeModal';
import { SceneTimeModal } from './SceneTimeModal';
import { createCarryClock, createParagraphTick, createTimeKey, keyClock, lineKinds, stripClasses, type Carry, type TickState } from './timeStrip';
import type { ReaderMark } from '../timetable/readerRail';
import { t } from '../i18n';

const refreshRuler = StateEffect.define<null>();
function editorFile(view: EditorView) {
    return view.state.field(editorInfoField, false)?.file;
}
const cursorLine = (view: { state: EditorView['state'] }): number => view.state.doc.lineAt(view.state.selection.main.head).number - 1;

/** Declared YAML Duration drawn beside the ticks. A stop line is cut at its cue once measured. */
export function createDurationLine(parent: HTMLElement, segment: DurationSegment, open: (key?: string) => void): HTMLElement {
    const line = parent.createSpan({ cls: `ert-time-duration ert-time-duration-${segment.status}` });
    if (segment.status === 'over' && !segment.confirmed) line.addClass('ert-time-duration-provisional');
    const review = (event: MouseEvent, key?: string): void => { event.preventDefault(); event.stopPropagation(); open(key); };
    const planned = elapsedLabel(segment.planned);
    const stop = segment.stop;
    if (stop) {
        line.addClass('ert-time-duration-stop');
        line.dataset.stopFrom = String(stop.from);
        const cap = line.createSpan({ cls: 'ert-time-duration-cap' });
        setTooltip(cap, `${t('sceneTime.ruler.durationUsedUp', { duration: planned, reached: elapsedLabel(segment.reached) })}${segment.confirmed ? '' : ` · ${t('sceneTime.ruler.hollowUntilConfirmed')}`} · ${t('sceneTime.ruler.clickToReview')}`);
        cap.addEventListener('click', event => review(event, stop.key));
    }
    if (segment.arrow) {
        const arrow = line.createSpan({ cls: `ert-time-duration-arrow ert-time-duration-arrow-${segment.arrow}` });
        setIcon(arrow, 'arrow-down');
        setTooltip(arrow, `${segment.arrow === 'shortfall'
            ? t('sceneTime.ruler.durationShortfall', { duration: planned, reached: elapsedLabel(segment.reached), missing: elapsedLabel(segment.planned - segment.reached) })
            : t('sceneTime.ruler.durationUnquantified', { duration: planned })} · ${t('sceneTime.ruler.clickToReview')}`);
        arrow.addEventListener('click', event => review(event));
    }
    return line;
}

export function sceneTimeEditorExtension(service: SceneTimeService) {
    const state = ViewPlugin.fromClass(class {
        snapshot: SceneTimeSnapshot | null = null;
        kinds = new Map<number, ReaderMark['kind']>();
        cursor = -1;
        gutterEl: HTMLElement | null = null;
        unsubscribe: () => void;
        constructor(readonly view: EditorView) {
            this.read();
            this.cursor = cursorLine(view);
            this.measure();
            this.unsubscribe = service.subscribe(() => view.dispatch({ effects: refreshRuler.of(null) }));
        }
        read(): void {
            const file = editorFile(this.view);
            const source = this.view.state.doc.toString();
            this.snapshot = file && service.plugin.settings.showSceneTimeCueBar !== false ? service.snapshot(file, source) : null;
            this.kinds = this.snapshot ? lineKinds(source, this.snapshot.proseLines) : new Map();
        }
        update(update: ViewUpdate): void {
            const refreshed = update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshRuler)));
            if (update.docChanged || update.startState.field(editorInfoField, false)?.file !== editorFile(this.view) || refreshed) this.read();
            if (update.docChanged) service.scheduleRefresh();
            this.cursor = cursorLine(this.view);
            if (update.geometryChanged || update.viewportChanged || refreshed) this.measure();
        }
        measure(): void {
            this.view.requestMeasure({
                key: this,
                read: () => {
                    const gutter = this.view.dom.querySelector<HTMLElement>('.ert-time-gutter');
                    const el = gutter?.parentElement;
                    if (!el?.classList.contains('cm-gutters-after') || el.children.length !== 1) return null;
                    const first = el.querySelector<HTMLElement>('.ert-time-marker-row');
                    const position = first ? Number(first.dataset.lineFrom) : NaN;
                    const rect = Number.isFinite(position) && position <= this.view.state.doc.length ? this.view.coordsAtPos(position) : null;
                    const delta = rect && first ? rect.top - first.getBoundingClientRect().top : 0;
                    const padding = (parseFloat(el.style.paddingTop) || 0) + delta;
                    const offset = (item: HTMLElement, from: number): number | null => {
                        const anchor = from <= this.view.state.doc.length ? this.view.coordsAtPos(from) : null;
                        return anchor && item.parentElement ? anchor.top - item.parentElement.getBoundingClientRect().top - delta : null;
                    };
                    const ticks = Array.from(el.querySelectorAll<HTMLElement>('.ert-time-marker')).map(tick => ({ tick, top: offset(tick, Number(tick.dataset.cueFrom)) }));
                    const stops = Array.from(el.querySelectorAll<HTMLElement>('.ert-time-duration-stop')).map(line => ({ line, top: offset(line, Number(line.dataset.stopFrom)) }));
                    return { el, padding, ticks, stops, rowHeight: rect ? rect.bottom - rect.top : null, empty: !gutter?.querySelector('.ert-time-rail') };
                },
                write: measurement => {
                    if (!measurement) return;
                    this.gutterEl = measurement.el;
                    measurement.el.removeClass('ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
                    measurement.el.addClass('ert-ui', 'ert-time-gutters', ...stripClasses(service.plugin.settings.sceneTimeShows));
                    measurement.el.toggleClass('ert-time-gutters-empty', measurement.empty);
                    measurement.el.style.paddingTop = `${Math.max(0, measurement.padding)}px`; // SAFE: align the strip with prose after Obsidian's metadata widget.
                    if (measurement.rowHeight) measurement.el.style.setProperty('--ert-time-row-h', `${measurement.rowHeight}px`); // SAFE: one strip row per editor line height.
                    for (const { tick, top } of measurement.ticks) {
                        if (top !== null) tick.style.setProperty('--ert-time-at', `${top}px`); // SAFE: measured wrapped-line position of the phrase.
                    }
                    for (const { line, top } of measurement.stops) {
                        if (top !== null) line.style.setProperty('--ert-time-duration-stop', `${Math.max(0, top)}px`); // SAFE: duration line ends at its measured stop cue.
                    }
                }
            });
        }
        destroy(): void {
            this.unsubscribe();
            this.gutterEl?.removeClass('ert-ui', 'ert-time-gutters', 'ert-time-gutters-empty', 'ert-time-strip', 'ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
        }
    });

    class Marker extends GutterMarker {
        elementClass = 'ert-time-rail';
        constructor(readonly cues: ResolvedCue[], readonly kind: ReaderMark['kind'], readonly cap: boolean, readonly tickState: TickState,
            readonly carry: Carry, readonly lineFrom: number, readonly duration: DurationSegment | null) { super(); }
        eq(other: Marker): boolean {
            return this.lineFrom === other.lineFrom && this.kind === other.kind && this.cap === other.cap && this.tickState === other.tickState
                && JSON.stringify(this.carry) === JSON.stringify(other.carry) && JSON.stringify(this.cues) === JSON.stringify(other.cues)
                && JSON.stringify(this.duration) === JSON.stringify(other.duration);
        }
        toDOM(view: EditorView): HTMLElement {
            const row = view.dom.ownerDocument.win.createDiv();
            row.className = 'ert-time-marker-row';
            row.dataset.lineFrom = String(this.lineFrom);
            const review = (key?: string): void => {
                const file = editorFile(view);
                if (file) new SceneTimeModal(service, file, () => view.state.doc.toString(), key).open();
            };
            if (this.duration) createDurationLine(row, this.duration, review);
            createParagraphTick(row, this.kind, this.cap, this.tickState);
            if (!this.cues.some(cue => keyClock(cue))) {
                const carry = createCarryClock(row, this.carry);
                if (carry) setTooltip(carry, t('sceneTime.ruler.paragraphClock', { clock: this.carry!.label }));
            }
            for (const [lane, cue] of this.cues.entries()) row.appendChild(createTimeKey(view.dom.ownerDocument, cue, () => review(cue.key), lane));
            return row;
        }
    }

    return [state, gutter({
        class: 'ert-time-gutter', side: 'after',
        domEventHandlers: {
            mouseover: (_view, _line, event) => {
                const target = event.target as HTMLElement | null; // SAFE: gutter events originate in our HTML marker elements.
                const rail = target?.closest<HTMLElement>('.ert-time-rail');
                if (rail && !target?.closest('.ert-time-carry')) setTooltip(rail, t('sceneTime.ruler.railTitle'));
                return false;
            },
            click: (view, line, event) => {
                const target = event.target as HTMLElement | null; // SAFE: this gutter renders only HTML rows, spans and buttons, including in popout windows.
                if (!target || target.closest('.ert-time-marker')) return false;
                const file = editorFile(view);
                if (!file || !target.closest('.ert-time-rail')) return false;
                event.preventDefault();
                openSceneLineTime(service, file, view.state.doc.toString(), view.state.doc.lineAt(line.from).number - 1);
                return true;
            }
        },
        lineMarker: (view, line) => {
            const plugin = view.plugin(state);
            const snapshot = plugin?.snapshot;
            if (!plugin || !snapshot) return null;
            const number = view.state.doc.lineAt(line.from).number - 1;
            if (!snapshot.proseLines.has(number)) return null;
            const tickState: TickState = number === plugin.cursor ? 'current' : number < plugin.cursor ? 'read' : 'unread';
            return new Marker(snapshot.cues.filter(cue => cue.line === number), plugin.kinds.get(number) ?? 'paragraph',
                number === snapshot.firstLine || number === snapshot.lastLine, tickState, clockBefore(snapshot, number),
                line.from, durationSegment(snapshot, number, number));
        },
        lineMarkerChange: update => update.docChanged || update.geometryChanged || update.startState.field(editorInfoField, false)?.file !== editorFile(update.view)
            || cursorLine({ state: update.startState }) !== cursorLine(update.view)
            || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshRuler)))
    })];
}
