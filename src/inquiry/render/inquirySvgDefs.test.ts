import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { FakeElement } from '../../../tests/mocks/fakeDom';
import { InquiryMinimapRenderer } from '../minimap/InquiryMinimapRenderer';
import { buildZoneGradients } from './inquirySvgDefs';

class SvgNode extends FakeElement {
    appendChild(child: FakeElement) { return this.insertBefore(child, null); }
}

afterEach(() => vi.unstubAllGlobals());

function setup() {
    vi.stubGlobal('activeDocument', { createElementNS: (_ns: string, tag: string) => new SvgNode(tag) });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
    const minimap = new InquiryMinimapRenderer();
    const defs = new SvgNode('defs');
    const group = new SvgNode('g');
    const styleSource = group as unknown as SVGGElement;
    buildZoneGradients(defs as unknown as SVGDefsElement, { styleSource, minimap });
    minimap.initElements(Object.assign(styleSource, { ownerDocument: { win: new FakeElement() } }), 640);
    minimap.renderBackbone(-100, 200);
    return { defs, group, styleSource, minimap };
}

it('builds the gradients used by the dial and the progress bar, plus its clip', () => {
    const { defs, group } = setup();
    const css = readFileSync(resolve(process.cwd(), 'src/styles/inquiry.css'), 'utf8');
    const paints = [...css.matchAll(/url\(#(ert-inquiry-(?:zone|minimap-backbone)-[\w-]+)\)/g)]
        .map(match => match[1]);
    expect(paints).toHaveLength(5);
    const clip = group.find('ert-inquiry-minimap-backbone')[0].getAttribute('clip-path');
    expect(clip).toBe('url(#ert-inquiry-minimap-backbone-clip)');
    expect(defs.children.map(child => child.getAttribute('id')).sort())
        .toEqual([...paints, 'ert-inquiry-minimap-backbone-clip'].sort());
});

it('draws one bar, advances without retreating and shows a full red bar on error', () => {
    const { defs, group, styleSource, minimap } = setup();
    const bar = group.find('ert-inquiry-minimap-backbone')[0];
    expect(bar.children).toHaveLength(1);
    const [fill] = bar.children;
    minimap.setRunningBackboneProgress(0.6);
    minimap.setRunningBackboneProgress(0.4);
    expect(fill.getAttribute('width')).toBe('120.00');
    expect(fill.style.fill).toBe('#ff9900');
    Object.assign(fill.style, { removeProperty: (key: string) => delete fill.style[key] });
    minimap.stopRunningAnimations();
    expect(fill.style.fill).toBeUndefined();
    minimap.showErrorState(styleSource);
    expect(fill.getAttribute('width')).toBe('200.00');
    const gradient = defs.children.find(child => child.getAttribute('id') === 'ert-inquiry-minimap-backbone-grad');
    expect(gradient?.children[0].getAttribute('stop-color')).toBe('rgb(244, 76, 76)');
});
