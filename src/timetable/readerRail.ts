import type { Component } from 'obsidian';

/**
 * Where a paragraph starts in the scene text. A heading, or the paragraph after a rule such as `***`, is a break;
 * a paragraph that opens with a quotation mark or a dialogue dash is dialogue.
 */
export interface ReaderMark { offset: number; kind: 'paragraph' | 'dialogue' | 'break'; label: string }

/** One tick on the rail: a paragraph, or several merged because they sit too close together. */
export interface RailTick { offset: number; y: number; at: number; kind: ReaderMark['kind']; label: string }

// `***`, `* * *`, `---`, `___`, or a lone `#`: the usual scene-break lines.
const RULE = /^(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,}|#)$/;
const HEADING = /^#{1,6}\s+(.*)$/;
// Straight and curly quotes, guillemets, low quotes, CJK brackets, and the dash that opens dialogue in many languages.
const DIALOGUE = /^["'“‘«»„‚「『—―]/;
const LABEL_LENGTH = 48;
/** Room left above a paragraph the rail scrolls to. */
const TOP_ROOM = 8;

function snippet(line: string): string {
    const text = line.replace(/\s+/g, ' ').trim();
    if (text.length <= LABEL_LENGTH) return text;
    const cut = text.slice(0, LABEL_LENGTH);
    const space = cut.lastIndexOf(' ');
    return `${space > LABEL_LENGTH / 2 ? cut.slice(0, space) : cut}…`;
}

/** A paragraph's mark: a heading, or the paragraph after a rule, is a break; one that opens with a quotation mark or dialogue dash is dialogue. The Scene time strip uses the same marks. */
export function paragraphMarkKind(trimmed: string, afterRule: boolean): ReaderMark['kind'] {
    return HEADING.test(trimmed) || afterRule ? 'break' : DIALOGUE.test(trimmed) ? 'dialogue' : 'paragraph';
}

/** A rule line such as `***`: the paragraph after it opens a new section. */
export const isRuleLine = (trimmed: string): boolean => RULE.test(trimmed);

/** Each line with text is a paragraph; rule lines mark the next paragraph as a break. */
export function readerMarks(text: string): ReaderMark[] {
    const marks: ReaderMark[] = [];
    let offset = 0;
    let afterRule = false;
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (RULE.test(trimmed)) afterRule = true;
        else if (trimmed) {
            const heading = HEADING.exec(trimmed);
            const kind = paragraphMarkKind(trimmed, afterRule);
            marks.push({ offset: offset + line.length - line.trimStart().length, kind, label: snippet(heading ? heading[1] : trimmed) });
            afterRule = false;
        }
        offset += line.length + 1;
    }
    return marks;
}

/**
 * Place each paragraph on the rail in proportion to its height in the text.
 * Paragraphs closer than `gap` pixels on the rail share the first one's tick. A shared tick is a break if any of
 * its paragraphs is one, and dialogue if most of them are dialogue.
 */
export function railTicks(points: ReadonlyArray<ReaderMark & { y: number }>, content: number, rail: number, gap: number): RailTick[] {
    const groups: Array<RailTick & { count: number; dialogue: number }> = [];
    for (const point of points) {
        const at = Math.max(0, Math.min(rail - 3, (point.y / content) * rail));
        const last = groups[groups.length - 1];
        const dialogue = point.kind === 'dialogue' ? 1 : 0;
        if (last && at - last.at < gap) {
            last.count += 1;
            last.dialogue += dialogue;
            if (point.kind === 'break') last.kind = 'break';
            continue;
        }
        groups.push({ offset: point.offset, y: point.y, at, kind: point.kind, label: point.label, count: 1, dialogue });
    }
    return groups.map(({ count, dialogue, ...tick }) => ({
        ...tick,
        kind: tick.kind === 'break' ? 'break' : dialogue * 2 > count ? 'dialogue' : 'paragraph',
    }));
}

/** The tick for the paragraph at the top of the view; the last tick once the scene is scrolled to its end. */
export function currentTick(ticks: ReadonlyArray<Pick<RailTick, 'y'>>, scroll: number, viewport: number, content: number): number {
    if (!ticks.length) return -1;
    if (scroll + viewport >= content - 2) return ticks.length - 1;
    let current = 0;
    for (const [index, tick] of ticks.entries()) {
        if (tick.y > scroll + TOP_ROOM + 4) break;
        current = index;
    }
    return current;
}

/** Height of each offset's first character within the reader's scrolling text. Offsets must ascend. */
function measure(reader: HTMLElement, marks: readonly ReaderMark[]): Array<ReaderMark & { y: number }> {
    const doc = reader.ownerDocument;
    const walker = doc.createTreeWalker(reader, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();
    const top = reader.getBoundingClientRect().top - reader.scrollTop;
    const points: Array<ReaderMark & { y: number }> = [];
    let base = 0;
    let index = 0;
    while (index < marks.length && walker.nextNode()) {
        const node = walker.currentNode as Text; // SAFE: the walker shows text nodes only (NodeFilter.SHOW_TEXT)
        const end = base + node.length;
        for (; index < marks.length && marks[index].offset < end; index++) {
            const at = marks[index].offset - base;
            range.setStart(node, at);
            range.setEnd(node, at + 1);
            const rect = range.getClientRects()[0];
            if (rect) points.push({ ...marks[index], y: rect.top - top });
        }
        base = end;
    }
    return points;
}

/**
 * A rail of ticks beside the scene reader: read paragraphs light, the paragraph at the top of the view in
 * the scene's subplot color, the rest dim. Clicking the rail scrolls to the nearest paragraph; hovering names it.
 */
export function mountReaderRail(frame: HTMLElement, reader: HTMLElement, color: string, events: Component): { load(text: string): void; measure(): void; update(): void } {
    const rail = frame.createDiv({ cls: 'ert-timetable-panels__reader-rail', attr: { 'aria-hidden': 'true' } });
    rail.setCssProps({ '--ert-reader-rail-color': color });
    const label = frame.createDiv({ cls: 'ert-timetable-panels__reader-rail-label', attr: { 'aria-hidden': 'true' } });
    let marks: ReaderMark[] = [];
    let ticks: RailTick[] = [];
    let tickEls: HTMLElement[] = [];
    let hovered = -1;

    const update = () => {
        const current = currentTick(ticks, reader.scrollTop, reader.clientHeight, reader.scrollHeight);
        tickEls.forEach((el, index) => {
            el.toggleClass('is-read', index < current);
            el.toggleClass('is-current', index === current);
        });
    };
    const hover = (index: number) => {
        hovered = index;
        tickEls.forEach((el, i) => el.toggleClass('is-hovered', i === index));
        label.toggleClass('is-visible', index >= 0);
        if (index < 0) return;
        label.setText(ticks[index].label);
        // Keep the centered label inside the frame at the rail's ends.
        label.setCssProps({ '--ert-reader-rail-label-top': `${Math.max(10, Math.min(rail.clientHeight - 10, ticks[index].at))}px` });
    };
    const measureRail = () => {
        const scrollable = reader.scrollHeight > reader.clientHeight && marks.length > 0;
        frame.toggleClass('is-scrollable', scrollable);
        rail.empty();
        tickEls = [];
        ticks = scrollable ? railTicks(measure(reader, marks), reader.scrollHeight, rail.clientHeight, 5) : [];
        for (const [index, tick] of ticks.entries()) {
            const el = rail.createDiv({ cls: 'ert-timetable-panels__reader-rail-tick' });
            el.toggleClass('is-long', tick.kind === 'break');
            el.toggleClass('is-dialogue', tick.kind === 'dialogue');
            // The first and last marks are the widest, capping the rail at both ends.
            el.toggleClass('is-cap', index === 0 || index === ticks.length - 1);
            el.setCssProps({ '--ert-reader-rail-at': `${tick.at}px` });
            tickEls.push(el);
        }
        hover(-1);
        update();
    };
    const nearest = (clientY: number): number => {
        const y = clientY - rail.getBoundingClientRect().top;
        let best = -1;
        for (const [index, tick] of ticks.entries()) if (best < 0 || Math.abs(tick.at - y) < Math.abs(ticks[best].at - y)) best = index;
        return best;
    };

    events.registerDomEvent(rail, 'pointermove', (evt: PointerEvent) => { const index = nearest(evt.clientY); if (index !== hovered) hover(index); });
    events.registerDomEvent(rail, 'pointerleave', () => hover(-1));
    events.registerDomEvent(rail, 'click', (evt: MouseEvent) => {
        evt.stopPropagation();
        const index = nearest(evt.clientY);
        if (index >= 0) reader.scrollTo({ top: Math.max(0, ticks[index].y - TOP_ROOM), behavior: 'smooth' });
    });
    return {
        load(text: string) { marks = readerMarks(text); measureRail(); },
        measure: measureRail,
        update,
    };
}
