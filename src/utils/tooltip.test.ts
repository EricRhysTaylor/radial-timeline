import { describe, expect, it, vi } from 'vitest';
import { TooltipElement } from '../../tests/mocks/tooltipDom';
import { addTooltipData } from './tooltip';
import { setAccessibleLabel, setTooltip } from './domTooltip';

function target(svg = false) {
    const element = Object.assign(new TooltipElement(), {
        classList: { remove: vi.fn() }, querySelectorAll: vi.fn(() => []),
    });
    if (svg) element.namespaceURI = 'http://www.w3.org/2000/svg';
    return element;
}

describe('where hover help is written', () => {
    it('gives an HTML control one hover text, for the component and for screen readers', () => {
        const node = target(); const element = node as unknown as HTMLElement;
        setTooltip(element, 'Old help'); element.setAttribute('title', 'Old browser help');
        element.setAttribute('data-tooltip', 'Old markup help');
        addTooltipData(element, 'New explanation', 'top');
        setAccessibleLabel(element, 'New name');
        expect(node.getAttribute('data-rt-tip')).toBe('New explanation');
        expect(node.getAttribute('data-rt-tip-placement')).toBe('top');
        expect(node.getAttribute('aria-label')).toBe('New explanation');
        expect(node.hasAttribute('title')).toBe(false);
        expect(node.hasAttribute('data-tooltip')).toBe(false);
    });
    it('names SVG targets without native hover and preserves legacy positioning metadata', () => {
        const node = target(true); const element = node as unknown as SVGElement;
        node.setAttribute('data-tooltip-anchor', 'cursor'); node.setAttribute('data-tooltip-offset-x', '12');
        addTooltipData(element, 'Scene explanation', 'right');
        expect(node.getAttribute('aria-labelledby')).toBeTruthy(); expect(node.hasAttribute('aria-label')).toBe(false);
        expect(node.getAttribute('data-rt-tip')).toBe('Scene explanation');
        expect(node.getAttribute('data-rt-tip-anchor')).toBe('cursor'); expect(node.getAttribute('data-rt-tip-offset-x')).toBe('12');
        expect(node.hasAttribute('data-tooltip-anchor')).toBe(false);
    });
});
