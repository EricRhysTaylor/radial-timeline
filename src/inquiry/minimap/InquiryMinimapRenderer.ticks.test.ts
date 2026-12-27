import { afterEach, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import type { InquiryCorpusItem } from '../services/InquiryCorpusResolver';
import { InquiryMinimapRenderer, type MinimapTickCallbacks } from './InquiryMinimapRenderer';

vi.mock('../../utils/tooltip', () => ({ addTooltipData: () => undefined }));

class SvgNode extends FakeElement {
    appendChild(child: FakeElement) { return this.insertBefore(child, null); }
    removeChild(child: FakeElement) { child.remove(); return child; }
    setAttributeNS(_ns: string | null, name: string, value: string) { this.setAttribute(name, value); }
    closest(selector: string) {
        let node: FakeElement | null | undefined = this;
        while (node && !node.hasClass(selector.slice(1))) node = node.parent;
        return node ?? null;
    }
}

afterEach(() => vi.unstubAllGlobals());

const items = ['one', 'two', 'three'].map(id => ({ id, displayLabel: id }) as InquiryCorpusItem);

function setup() {
    vi.stubGlobal('activeDocument', { createElementNS: (_ns: string, tag: string) => new SvgNode(tag) });
    const minimap = new InquiryMinimapRenderer();
    const group = new SvgNode('g');
    minimap.initElements(Object.assign(group as unknown as SVGGElement, { ownerDocument: { win: new FakeElement() } }));
    const listeners: Array<{ type: string; run: (event: Event) => void }> = [];
    const calls: string[] = [];
    const callbacks: MinimapTickCallbacks = {
        getItemTitle: item => item.id,
        registerDomEvent: (_el, type, run) => { listeners.push({ type, run }); },
        onTickClick: item => calls.push(`click ${item.id}`),
        onTickContextMenu: item => calls.push(`menu ${item.id}`),
        onTickHover: item => calls.push(`enter ${item.id}`),
        onTickLeave: () => calls.push('leave'),
        onPageStep: () => undefined
    };
    const draw = () => minimap.renderTicks(items, 'book', { minLength: 800, maxLength: 800, maxRows: 6 }, callbacks, 0);
    const send = (type: string, target: unknown, relatedTarget: unknown = null) => listeners
        .filter(listener => listener.type === type)
        .forEach(listener => listener.run({ target, relatedTarget } as unknown as Event));
    return { group, listeners, calls, draw, send };
}

it('adds no listeners when a resize draws the ticks again', () => {
    const { listeners, draw } = setup();
    draw();
    const first = listeners.length;
    draw();
    draw();
    expect(listeners).toHaveLength(first);
});

it('sends a click, a menu and a hover to the scene under the pointer', () => {
    const { group, calls, draw, send } = setup();
    draw();
    draw();
    const tick = group.find('ert-inquiry-minimap-tick')[1];
    const part = tick.children[0];
    send('click', part);
    send('contextmenu', part);
    send('pointerover', part);
    send('pointerover', part, tick.children[1]);
    send('pointerout', part, tick.children[1]);
    send('pointerout', part);
    expect(calls).toEqual(['click two', 'menu two', 'enter two', 'leave']);
});
