import { setTooltip } from '../utils/domTooltip';
import { StateEffect } from '@codemirror/state';
import { EditorView, GutterMarker, ViewPlugin, gutter, type ViewUpdate } from '@codemirror/view';
import { editorInfoField } from 'obsidian';
import { clockBefore, type ResolvedCue, type SceneTimeSnapshot } from './model';
import type { SceneTimeService } from './SceneTimeService';
import { openSceneLineTime } from './ManualTimeModal';
import { openCuePopover } from './SceneTimePopover';
import { createCarryClock, createParagraphTick, createSceneEnd, createStartDate, createTimeKey, keyClock, sceneEnd, shownCues, stripClasses, type Carry, type SceneEnd, type TickState } from './timeStrip';
import type { ReaderMark } from '../timetable/readerRail';
import { t } from '../i18n';

const refreshRuler = StateEffect.define<null>();
function editorFile(view: EditorView) {
    return view.state.field(editorInfoField, false)?.file;
}
const cursorLine = (view: { state: EditorView['state'] }): number => view.state.doc.lineAt(view.state.selection.main.head).number - 1;

export function sceneTimeEditorExtension(service: SceneTimeService) {
    const state = ViewPlugin.fromClass(class {
        snapshot: SceneTimeSnapshot | null = null;
        kinds: ReadonlyMap<number, ReaderMark['kind']> = new Map();
        cursor = -1;
        /** The scene's subplot color for the cursor's paragraph; null until read. */
        color: string | null = null;
        gutterEl: HTMLElement | null = null;
        unsubscribe: () => void;
        resize: ResizeObserver | null = null;
        constructor(readonly view: EditorView) {
            this.read();
            this.cursor = cursorLine(view);
            this.measure();
            this.unsubscribe = service.subscribe(change => {
                // A keystroke here has already redrawn this strip: redraw again only when this note's time changed
                // (a decision, its When or Duration) or a setting did.
                const file = editorFile(view);
                if (change !== null && (!file || !change.has(file.path) || service.snapshot(file, view.state.doc.toString()) === this.snapshot)) return;
                view.dispatch({ effects: refreshRuler.of(null) });
            });
            // Obsidian draws Properties above the text, outside the editor's own layout. Folding, showing or
            // hiding them moves the text without telling the gutter, so watch the area that holds both.
            const sizer = view.contentDOM.closest('.cm-sizer') ?? view.contentDOM.parentElement;
            const win = view.dom.ownerDocument.defaultView;
            if (sizer && win) {
                this.resize = new win.ResizeObserver(() => this.measure());
                this.resize.observe(sizer);
            }
        }
        read(): void {
            const file = editorFile(this.view);
            const source = this.view.state.doc.toString();
            const shown = file && service.plugin.settings.showSceneTimeCueBar !== false ? file : null;
            this.snapshot = shown ? service.snapshot(shown, source) : null;
            this.kinds = (shown && service.paragraphKinds(shown, source)) || new Map();
            // A note without a strip keeps no color from the scene before it.
            if (!shown) {
                if (this.color !== null) {
                    this.color = null;
                    this.measure();
                }
                return;
            }
            void service.sceneColor(shown).then(color => {
                if (editorFile(this.view) !== shown || color === this.color) return;
                this.color = color;
                this.measure();
            }).catch((error: unknown) => console.error('[Scene time] Could not read the scene\'s subplot color', error));
        }
        update(update: ViewUpdate): void {
            const refreshed = update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshRuler)));
            if (update.docChanged || update.startState.field(editorInfoField, false)?.file !== editorFile(this.view) || refreshed) this.read();
            const file = editorFile(this.view);
            if (update.docChanged && file) service.scheduleRefresh(file.path);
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
                    // The first row's line box: its top aligns the gutter; every strip row is one line tall.
                    const line = Number.isFinite(position) && position <= this.view.state.doc.length ? this.view.lineBlockAt(position) : null;
                    const lineTop = line ? line.top + this.view.documentTop : null;
                    const delta = lineTop !== null && first ? lineTop - first.getBoundingClientRect().top : 0;
                    const padding = (parseFloat(el.style.paddingTop) || 0) + delta;
                    const rowHeight = this.view.defaultLineHeight;
                    // A key centres on its words, as the tick and the carried clock centre on the line:
                    // the words' own box starts below the line box, so placing a key by its top left it low.
                    const offset = (item: HTMLElement, from: number): number | null => {
                        const anchor = from <= this.view.state.doc.length ? this.view.coordsAtPos(from) : null;
                        return anchor && item.parentElement
                            ? (anchor.top + anchor.bottom) / 2 - rowHeight / 2 - item.parentElement.getBoundingClientRect().top - delta : null;
                    };
                    const ticks = Array.from(el.querySelectorAll<HTMLElement>('.ert-time-marker')).map(tick => ({ tick, top: offset(tick, Number(tick.dataset.cueFrom)) }));
                    return { el, padding, ticks, rowHeight, empty: !gutter?.querySelector('.ert-time-rail') };
                },
                write: measurement => {
                    if (!measurement) return;
                    this.gutterEl = measurement.el;
                    measurement.el.removeClass('ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
                    measurement.el.addClass('ert-ui', 'ert-time-gutters', ...stripClasses(service.plugin.settings.sceneTimeShows));
                    measurement.el.toggleClass('ert-time-gutters-empty', measurement.empty);
                    measurement.el.style.paddingTop = `${Math.max(0, measurement.padding)}px`; // SAFE: align the strip with prose after Obsidian's Properties.
                    if (measurement.rowHeight) measurement.el.style.setProperty('--ert-time-row-h', `${measurement.rowHeight}px`); // SAFE: one strip row per editor line height.
                    if (this.color) measurement.el.style.setProperty('--ert-time-current', this.color); // SAFE: the scene's subplot color, read from its book's timeline.
                    else measurement.el.style.removeProperty('--ert-time-current'); // SAFE: no subplot color, so the strip's own default shows.
                    for (const { tick, top } of measurement.ticks) {
                        if (top !== null) tick.style.setProperty('--ert-time-at', `${top}px`); // SAFE: measured wrapped-line position of the phrase.
                    }
                }
            });
        }
        destroy(): void {
            this.unsubscribe();
            this.resize?.disconnect();
            this.gutterEl?.removeClass('ert-ui', 'ert-time-gutters', 'ert-time-gutters-empty', 'ert-time-strip', 'ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
            this.gutterEl?.style.removeProperty('--ert-time-current');
        }
    });

    class Marker extends GutterMarker {
        elementClass = 'ert-time-rail';
        constructor(readonly cues: ResolvedCue[], readonly kind: ReaderMark['kind'], readonly start: boolean, readonly tickState: TickState,
            readonly carry: Carry, readonly lineFrom: number, readonly startDate: string | null, readonly end: SceneEnd | null) { super(); }
        eq(other: Marker): boolean {
            return this.lineFrom === other.lineFrom && this.kind === other.kind && this.start === other.start && this.tickState === other.tickState
                && this.startDate === other.startDate && JSON.stringify(this.carry) === JSON.stringify(other.carry)
                && JSON.stringify(this.end) === JSON.stringify(other.end) && JSON.stringify(this.cues) === JSON.stringify(other.cues);
        }
        toDOM(view: EditorView): HTMLElement {
            const row = view.dom.ownerDocument.win.createDiv();
            row.className = 'ert-time-marker-row';
            row.dataset.lineFrom = String(this.lineFrom);
            const review = (key: string, anchor: HTMLElement): void => {
                const file = editorFile(view);
                if (file) openCuePopover(service, file, () => view.state.doc.toString(), key, anchor);
            };
            createParagraphTick(row, this.kind, this.start, this.tickState);
            if (!this.cues.some(cue => keyClock(cue))) {
                const carry = createCarryClock(row, this.carry);
                if (carry) setTooltip(carry, t('sceneTime.ruler.paragraphClock', { clock: this.carry!.label }));
            }
            if (this.startDate) createStartDate(row, this.startDate);
            for (const [lane, cue] of this.cues.entries()) row.appendChild(createTimeKey(view.dom.ownerDocument, cue, anchor => review(cue.key, anchor), lane));
            // Under the last line's row, however many lines it wraps to.
            if (this.end) createSceneEnd(row, this.end);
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
                const rail = target.closest<HTMLElement>('.ert-time-rail');
                if (!file || !rail) return false;
                event.preventDefault();
                openSceneLineTime(service, file, () => view.state.doc.toString(), view.state.doc.lineAt(line.from).number - 1, rail);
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
            return new Marker(shownCues(snapshot.cues.filter(cue => cue.line === number)), plugin.kinds.get(number) ?? 'paragraph', // SAFE: a line with no recorded kind is a prose paragraph
                number === snapshot.firstLine, tickState, clockBefore(snapshot, number),
                line.from, number === snapshot.firstLine ? snapshot.clock.startDateLabel : null,
                number === snapshot.lastLine ? sceneEnd(snapshot) : null);
        },
        lineMarkerChange: update => update.docChanged || update.geometryChanged || update.startState.field(editorInfoField, false)?.file !== editorFile(update.view)
            || cursorLine({ state: update.startState }) !== cursorLine(update.view)
            || update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshRuler)))
    })];
}
