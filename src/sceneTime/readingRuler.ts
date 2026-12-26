import { setTooltip } from '../utils/domTooltip';
import { MarkdownRenderChild, TFile, type MarkdownPostProcessorContext } from 'obsidian';
import { sceneTimeTouches, type SceneTimeService } from './SceneTimeService';
import { clockBefore } from './model';
import { openSceneLineTime } from './ManualTimeModal';
import { liveSceneSource, openCuePopover } from './SceneTimePopover';
import { drawRenderedStrip, followReading, sceneEnd, stripClasses } from './timeStrip';
import { t } from '../i18n';

/** Find a rendered quote across emphasis/link text nodes without modifying prose. */
export function quoteRange(el: HTMLElement, quote: string, occurrence: number): Range | null {
    const doc = el.ownerDocument;
    const walker = doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
    const nodes: Text[] = [];
    let text = '';
    let node: Node | null;
    while ((node = walker.nextNode())) {
        if (node.parentElement?.closest('.ert-time-reading-rail, .ert-time-strip, .ert-studio__place, code, pre, a, h1, h2, h3, h4, h5, h6')) continue;
        nodes.push(node as Text); // SAFE: SHOW_TEXT yields text nodes only.
        text += node.textContent;
    }
    let start = -1;
    for (let index = 0; index <= occurrence; index++) {
        start = text.indexOf(quote, start + 1);
        if (start < 0) return null;
    }
    const end = start + quote.length;
    const range = doc.createRange();
    let offset = 0;
    for (const textNode of nodes) {
        const next = offset + textNode.length;
        if (start >= offset && start < next) range.setStart(textNode, start - offset);
        if (end > offset && end <= next) { range.setEnd(textNode, end - offset); return range; }
        offset = next;
    }
    return null;
}

export async function renderReadingTime(service: SceneTimeService, el: HTMLElement, ctx: MarkdownPostProcessorContext): Promise<void> {
    const file = service.plugin.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!(file instanceof TFile) || !service.metadata(file)) return;
    const sceneFile = file;
    const source = await service.plugin.app.vault.cachedRead(file);
    const section = ctx.getSectionInfo(el);
    if (!section) return;
    const snapshot = service.snapshot(file, source);
    if (!snapshot || !Array.from(snapshot.proseLines).some(line => line >= section.lineStart && line <= section.lineEnd)) return;
    const currentSource = liveSceneSource(service.plugin.app, sceneFile, () => source);
    const review = (key: string, anchor: HTMLElement): void => openCuePopover(service, sceneFile, currentSource, key, anchor);
    // Reading sections and Live Preview embeds share processors; the editor already has its own gutter.
    class ReadingRail extends MarkdownRenderChild {
        private rail: HTMLElement | undefined;
        private follow: ReturnType<typeof followReading> | undefined;
        onload(): void {
            el.addClass('ert-time-reading-block');
            const rail = el.createDiv({ cls: 'ert-time-reading-rail' });
            this.rail = rail;
            setTooltip(rail, t('sceneTime.ruler.railTitle'));
            rail.addEventListener('click', event => {
                if ((event.target as HTMLElement | null)?.closest('.ert-time-marker')) return; // SAFE: rail events come from our HTML strip elements.
                const current = service.snapshot(sceneFile, source);
                if (!current) return;
                const lines = source.split('\n');
                let closest: { line: number; distance: number } | null = null;
                const occurrences = new Map<string, number>();
                for (let line = section!.lineStart; line <= section!.lineEnd; line++) {
                    if (!current.proseLines.has(line)) continue;
                    const quote = lines[line].trim();
                    const occurrence = occurrences.get(quote) || 0;
                    occurrences.set(quote, occurrence + 1);
                    const range = quoteRange(el, quote, occurrence);
                    if (!range) continue;
                    const rect = range.getBoundingClientRect();
                    const distance = Math.max(rect.top - event.clientY, event.clientY - rect.bottom, 0);
                    if (!closest || distance < closest.distance) closest = { line, distance };
                }
                if (closest) {
                    event.preventDefault();
                    event.stopPropagation();
                    openSceneLineTime(service, sceneFile, currentSource, closest.line, rail);
                }
            });
            /** What this section's strip was drawn from besides its text; null until drawn. */
            let drawn: string | null = null;
            const render = (): void => {
                if (!this.rail) return;
                drawn = service.stamp(sceneFile);
                this.rail.empty();
                this.rail.hidden = service.plugin.settings.showSceneTimeCueBar === false || !service.metadata(sceneFile) || !el.closest('.markdown-preview-view');
                el.toggleClass('ert-time-reading-block', !this.rail.hidden);
                if (this.rail.hidden) {
                    // No strip here: give the view back its room once no section shows one.
                    this.follow?.release();
                    this.follow = undefined;
                    return;
                }
                const current = service.snapshot(sceneFile, source);
                if (!current) return;
                this.rail.className = ['ert-time-reading-rail', ...stripClasses(service.plugin.settings.sceneTimeShows)].join(' ');
                const rail = this.rail;
                void service.sceneColor(sceneFile).then(color => {
                    if (color) rail.style.setProperty('--ert-time-current', color); // SAFE: the scene's subplot color, read from its book's timeline.
                }).catch((error: unknown) => console.error('[Scene time] Could not read the scene\'s subplot color', error));
                const prose = Array.from(current.proseLines).filter(line => line >= section!.lineStart && line <= section!.lineEnd);
                const kinds = service.paragraphKinds(sceneFile, source);
                // One tick for this rendered block, as the editor gives one per paragraph line.
                drawRenderedStrip(this.rail, {
                    blocks: [{ el, kind: kinds?.get(prose[0]) ?? 'paragraph' }], // SAFE: a block with no recorded kind is a prose paragraph
                    cues: current.cues.filter(cue => cue.line >= section!.lineStart && cue.line <= section!.lineEnd),
                    carry: clockBefore(current, section!.lineStart),
                    capFirst: prose.includes(current.firstLine),
                    end: prose.includes(current.lastLine) ? sceneEnd(current) : null,
                    startDate: current.clock.startDateLabel,
                    place: (cue, occurrence) => quoteRange(el, cue.quote, occurrence),
                    open: (cue, anchor) => review(cue.key, anchor),
                });
                // Read, current and unread ticks follow the scroll; the section joins its view once Obsidian attaches it.
                const scroller = el.closest<HTMLElement>('.markdown-preview-view');
                if (scroller && !this.follow) {
                    this.follow = followReading(scroller, () => scroller.getBoundingClientRect().top + 8);
                    this.register(() => { this.follow?.release(); this.follow = undefined; });
                }
                // The view keeps room on the right of the text for the strip (scene-time-ruler.css), sized by the setting.
                if (scroller) {
                    scroller.removeClass('ert-time-shows-both', 'ert-time-shows-time', 'ert-time-shows-clock');
                    scroller.addClass('ert-time-reading', stripClasses(service.plugin.settings.sceneTimeShows)[1]);
                }
                this.follow?.update();
            };
            const win = el.ownerDocument.defaultView;
            if (win) {
                const observer = new win.ResizeObserver(render);
                observer.observe(el);
                this.register(() => observer.disconnect());
            }
            // Another note's change, or a keystroke that left this note's time alone, leaves the strip as drawn.
            this.register(service.subscribe(change => {
                if (change === null || (sceneTimeTouches(change, sceneFile.path) && service.stamp(sceneFile) !== drawn)) render();
            }));
            render();
        }
        onunload(): void { this.rail?.remove(); this.rail = undefined; el.removeClass('ert-time-reading-block'); }
    }
    ctx.addChild(new ReadingRail(el));
}
