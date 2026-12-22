import { describe, expect, it } from 'vitest';
import type { ReferenceMark } from './layout';
import { readTimeReferences } from './model';
import { ReferencePopover, popoverPosition, readableReferenceSpan, referencePopoverContent, referenceYears, sourcePopoverContent } from './popover';
import type { ReferencePopoverContent } from './popover';

const refs = readTimeReferences([
    { Label: 'Old Mr. Darcy dies', When: '1807', Kind: 'recollection', Passage: 'My excellent father died about five years ago' },
    { Label: 'Ramsgate', When: '1811-07', End: '1811-08', Kind: 'recollection' },
    { Label: 'Bingley leaves for London', When: '1811-11-27', Kind: 'recollection' },
    { Label: 'Jane in town, unseen', When: '1812-01', End: '1812-03', Kind: 'recollection' },
    { Label: 'Ramsgate, as Lady Catherine tells it', When: '1811-07', End: '1811-08', Kind: 'mention' },
], 'Pride & Prejudice/35 Darcy\'s Letter.md').references;
const [father, ramsgate, bingley, jane, ramsgateMention] = refs;
const back = { direction: 'back', beyond: false } as const, forward = { direction: 'forward', beyond: false } as const;
const row = (reference: typeof refs[number], source = '35 · Darcy’s Letter', mark: ReferenceMark = back) => ({ reference, source, mark });

/** Just enough of Obsidian's element helpers to read back what the popover built. */
class FakeEl {
    children: FakeEl[] = [];
    offsetWidth = 360;
    offsetHeight = 300;
    text: string;
    attr: Record<string, string>;
    constructor(readonly cls: string, options?: { cls?: string; text?: string; attr?: Record<string, string> }, readonly tag = 'div') { this.text = options?.text ?? ''; this.attr = options?.attr ?? {}; }
    createSvg(tag: string, options?: { cls?: string; attr?: Record<string, string>; prepend?: boolean }): FakeEl {
        const el = this.add(tag, options);
        if (options?.prepend) this.children.unshift(this.children.pop()!);
        return el;
    }
    /** The symbols it holds, in order: a circle, or an arrowhead or diamond by its shapes and the way its tip lies. */
    get symbols(): string[] {
        return this.all('ert-time-reference-popover__symbol').map(({ children }) => {
            if (children[0].tag === 'circle') return 'circle';
            const points = children[0].attr.points.split(' ').map(point => Number(point.split(',')[0]));
            return points.length === 4 ? 'diamond' : `${points[1] < points[0] ? 'left' : 'right'}${children.length > 1 ? ' double' : ''}`;
        });
    }
    private add(tag: string, options?: { cls?: string; text?: string }): FakeEl {
        const el = new FakeEl(options?.cls ?? '', options, tag);
        this.children.push(el);
        return el;
    }
    createDiv(options?: { cls?: string; text?: string }): FakeEl { return this.add('div', options); }
    createSpan(options?: { cls?: string; text?: string }): FakeEl { return this.add('span', options); }
    createEl(tag: string, options?: { cls?: string; text?: string }): FakeEl { return this.add(tag, options); }
    addClass(): void {}
    setCssProps(): void {}
    querySelector(selector: string): FakeEl | null { return this.all(selector.slice(1))[0] ?? null; }
    focus(): void {}
    all(cls: string): FakeEl[] { return this.children.flatMap(el => [...(el.cls.split(' ').includes(cls) ? [el] : []), ...el.all(cls)]); }
    get words(): string[] { return [this.text, ...this.children.flatMap(el => el.words)].filter(Boolean); }
}
const drawn = (content: ReferencePopoverContent, choose?: () => void): FakeEl => {
    const body = new FakeEl('');
    const anchor = { getBoundingClientRect: () => ({ left: 0, right: 10, top: 0, bottom: 10 }) };
    new ReferencePopover({ body, defaultView: null } as unknown as Document).show(content, anchor as unknown as Element, { x: 0, y: 0 }, 100, choose);
    return body.children[0];
};

describe('time reference popover', () => {
    it('draws an Instrument Panel: a title bar with a readout, one zone per reference, and notes in the footer', () => {
        const panel = drawn(referencePopoverContent('earlier', [row(father), row(ramsgate)], { clipped: true, planetCalendar: false }), () => {});
        expect(panel.cls.split(' ')).toEqual(['ert-ui', 'ert-time-reference-popover']);
        expect(panel.all('ert-modal-header')[0].words).toEqual(['2 dates', 'Earlier · 1807 – 1811']);
        const rows = panel.all('ert-time-reference-popover__row');
        expect(rows.map(item => item.tag)).toEqual(['button', 'button']);
        expect(rows[0].words).toEqual(['1807', 'Recollection', 'Old Mr. Darcy dies', '35 · Darcy’s Letter', '“My excellent father died about five years ago”']);
        expect(panel.all('ert-modal-footer')[0].words).toEqual(['Overlaps the displayed period']);
    });
    it('leaves one date\'s rows without the date and kind its title bar already shows, and draws no empty footer', () => {
        const single = drawn(referencePopoverContent('within', [row(bingley)], { clipped: false, planetCalendar: false }));
        expect(single.all('ert-modal-header')[0].words).toEqual(['Nov 27, 1811', 'Recollection']);
        expect(single.all('ert-time-reference-popover__row')[0].words).toEqual(['Bingley leaves for London', '35 · Darcy’s Letter']);
        expect(single.all('ert-modal-footer')).toEqual([]);
        // Two on one date can differ in kind, so each row keeps its own.
        const pair = drawn(referencePopoverContent('within', [row(ramsgate), row(ramsgateMention)], { clipped: false, planetCalendar: false }));
        expect(pair.all('ert-time-reference-popover__readout').map(item => item.words)).toEqual([['Recollection'], ['Mention']]);
    });
    it('repeats the timeline\'s own symbols beside each date and scene, so it reads as their key', () => {
        // A mark holding dates that lie both ways is a diamond on the timeline, and in the title bar.
        const mixed = drawn(referencePopoverContent('within', [row(father), row(bingley, '38 · Pemberley', forward)], { clipped: false, planetCalendar: false }));
        expect(mixed.all('ert-modal-title')[0].symbols).toEqual(['diamond']);
        expect(mixed.all('ert-time-reference-popover__row').map(item => item.symbols)).toEqual([['left', 'circle'], ['right', 'circle']]);
        const earlier = { direction: 'back', beyond: true } as const;
        const off = drawn(referencePopoverContent('earlier', [row(father, undefined, earlier), row(ramsgate, undefined, earlier)], { clipped: false, planetCalendar: false }));
        expect(off.all('ert-modal-title')[0].symbols).toEqual(['left double']);
        expect(off.all('ert-time-reference-popover__row').map(item => item.symbols)).toEqual([['left double', 'circle'], ['left double', 'circle']]);
        // One date: its symbol stands beside the date in the title bar, and the row keeps its scene's circle.
        const single = drawn(referencePopoverContent('within', [row(bingley, undefined, forward)], { clipped: false, planetCalendar: false }));
        expect(single.all('ert-modal-title')[0].symbols).toEqual(['right']);
        expect(single.all('ert-time-reference-popover__row')[0].symbols).toEqual(['circle']);
        // A source circle's popover: the circle beside its scene, a mark beside each date.
        const source = drawn(sourcePopoverContent('35 · Darcy’s Letter', [row(father), row(bingley, undefined, forward)], { planetCalendar: false }));
        expect(source.all('ert-modal-title')[0].symbols).toEqual(['circle']);
        expect(source.all('ert-time-reference-popover__row').map(item => item.symbols)).toEqual([['left'], ['right']]);
    });
    it('recognizes popout-window elements and restores focus to their marker', () => {
        class PopoutNode {}
        class PopoutElement extends PopoutNode {
            isConnected = true;
            instanceOf(type: typeof PopoutNode) { return this instanceof type; }
            focus() { activeElement = this; focusedWhileReturning.push(popover?.returningFocus ?? false); }
            getBoundingClientRect() { return { left: 100, right: 110, top: 100, bottom: 110 }; }
        }
        class PopoutSvgElement extends PopoutElement {}
        let activeElement: PopoutElement | null = null;
        // What the marker's focus handler sees: true means "don't reopen the popover".
        const focusedWhileReturning: boolean[] = [];
        let popover: ReferencePopover | null = null;
        const button = new PopoutElement();
        const popoverElement = {
            ...new FakeEl(''),
            offsetWidth: 100, offsetHeight: 100,
            createDiv() { return new FakeEl(''); }, setCssProps() {}, remove() {},
            querySelector() { return button; },
            contains(element: unknown) { return element === button; },
        };
        const doc = {
            body: { createDiv: () => popoverElement },
            defaultView: { Node: PopoutNode, HTMLElement: PopoutElement, SVGElement: PopoutSvgElement, innerWidth: 1000, innerHeight: 800 },
            get activeElement() { return activeElement; },
        } as unknown as Document;
        const marker = new PopoutSvgElement();
        popover = new ReferencePopover(doc);
        popover.show({ symbol: back, title: 'References', context: '', rows: [row(father)], datedRows: true, notes: [] }, marker as unknown as Element, { x: 500, y: 400 }, 200, () => {});
        expect(popover.contains(button as unknown as EventTarget)).toBe(true);
        expect(activeElement).toBe(button);
        focusedWhileReturning.length = 0;
        popover.dismiss();
        expect(activeElement).toBe(marker);
        expect(popover.contains(button as unknown as EventTarget)).toBe(false);
        // Escape hands focus back without reopening the popover it just closed (792e8617).
        expect(focusedWhileReturning).toEqual([true]);
        expect(popover.returningFocus).toBe(false);
    });
    it('writes dates as a reader would', () => {
        expect(readableReferenceSpan(father)).toBe('1807');
        expect(readableReferenceSpan(bingley)).toBe('Nov 27, 1811');
        expect(readableReferenceSpan(ramsgate)).toBe('Jul – Aug 1811');
        expect(readableReferenceSpan(jane)).toBe('Jan – Mar 1812');
    });
    it('heads a group with its side of the timeline and how many dates, without telling you to choose', () => {
        const content = referencePopoverContent('earlier', [row(father), row(ramsgate), row(ramsgateMention, '37 · Last Days at Hunsford')], { clipped: false, planetCalendar: false });
        expect([content.title, content.context]).toEqual(['2 dates', 'Earlier · 1807 – 1811']);
        expect(content.title).not.toMatch(/choose/i);
        expect(content.rows.map(item => item.source)).toEqual(['35 · Darcy’s Letter', '35 · Darcy’s Letter', '37 · Last Days at Hunsford']);
        expect(content.notes).toEqual([]);
    });
    it('heads one reference with its date, and two on one date with how many there are', () => {
        expect(referencePopoverContent('within', [row(bingley)], { clipped: false, planetCalendar: false })).toMatchObject({ title: 'Nov 27, 1811', context: 'Recollection' });
        expect(referencePopoverContent('earlier', [row(ramsgate), row(ramsgateMention)], { clipped: false, planetCalendar: false }))
            .toMatchObject({ title: 'Jul – Aug 1811', context: 'Earlier · 2 references', datedRows: false });
    });
    it('reads out the years a group covers, one year when they share it, with BCE years marked', () => {
        expect(referenceYears([jane, father, bingley])).toBe('1807 – 1812');
        expect(referenceYears([ramsgate, bingley])).toBe('1811');
        const troy = readTimeReferences([{ Label: 'Troy falls', When: '1184-06-14 BCE', Kind: 'mention' }], 'Odyssey/1.md').references;
        expect(referenceYears([bingley, ...troy])).toBe('1184 BCE – 1811');
        const siege = readTimeReferences([{ Label: 'The siege', When: '1194-05-01 09:00 BCE', End: '1184-06-14 14:30 BCE', Kind: 'mention' }], 'Odyssey/1.md').references;
        expect(referenceYears([...troy, ...siege])).toBe('1194 BCE – 1184 BCE');
        expect(referenceYears([])).toBe('');
    });
    it('heads a source circle\'s popover with its scene, and leaves the scene out of each row', () => {
        const content = sourcePopoverContent('35 · Darcy’s Letter', [row(father), row(ramsgate), row(bingley)], { planetCalendar: false });
        expect([content.title, content.context]).toEqual(['35 · Darcy’s Letter', '3 references']);
        expect(content.rows.map(item => item.reference.label)).toEqual(['Old Mr. Darcy dies', 'Ramsgate', 'Bingley leaves for London']);
        expect(content.rows.every(item => item.source === '')).toBe(true);
        expect(sourcePopoverContent('35 · Darcy’s Letter', [row(bingley)], { planetCalendar: true })).toEqual({
            symbol: 'source', title: '35 · Darcy’s Letter', context: '', rows: [{ reference: bingley, source: '', mark: back }], datedRows: true, notes: ['Earth calendar'] });
    });
    it('notes an overlap with the displayed period, and the Earth calendar only while a planet calendar is on', () => {
        expect(referencePopoverContent('within', [row(jane)], { clipped: true, planetCalendar: true }).notes).toEqual(['Overlaps the displayed period', 'Earth calendar']);
    });
    it('opens level with its marker, just outside the timeline on the marker\'s side, inside the window', () => {
        const size = { width: 300, height: 200 }, viewport = { width: 1600, height: 1000 }, center = { x: 800, y: 500 }, radius = 400;
        expect(popoverPosition({ left: 1100, top: 400, right: 1110, bottom: 410 }, center, radius, size, viewport)).toEqual({ left: 1212, top: 305 });
        expect(popoverPosition({ left: 700, top: 120, right: 710, bottom: 130 }, center, radius, size, viewport)).toEqual({ left: 88, top: 25 });
        // A window too narrow for it outside the timeline keeps it inside the window.
        expect(popoverPosition({ left: 1100, top: 5, right: 1110, bottom: 15 }, center, radius, size, { width: 1300, height: 1000 })).toEqual({ left: 992, top: 8 });
    });
});
