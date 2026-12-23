import { addTooltipData, adoptSvgTooltips } from '../../utils/tooltip';
import { getHoverPlacement, getHoverText, LEGACY_PLACEMENT_ATTR, LEGACY_TEXT_ATTR } from '../../utils/hoverHelp';

/** Keep the live SVG's accessible names and event handlers on ordinary edits. */
function insert(parent: Element, next: SVGElement, before: Element | null): SVGElement {
    const node = parent.ownerDocument.importNode(next, true);
    parent.insertBefore(node, before);
    if (node.hasAttribute(LEGACY_TEXT_ATTR)) addTooltipData(node, getHoverText(node), getHoverPlacement(node));
    adoptSvgTooltips(node);
    return node;
}

/**
 * Grid cells and tick groups have fixed child order. The hover service adds a
 * desc outside that structure. Only replace a child when its role changes
 * (e.g. a count becomes a completion icon or an empty cell gains hover help).
 */
export function refreshIndicator(current: SVGElement, next: SVGElement): void {
    const tip = getHoverText(next);
    if (current.localName !== next.localName || !!getHoverText(current) !== !!tip) {
        const parent = current.parentElement;
        if (parent) {
            insert(parent, next, current);
            current.remove();
        }
        return;
    }

    if (tip && (getHoverText(current) !== tip || getHoverPlacement(current) !== getHoverPlacement(next))) {
        addTooltipData(current, tip, getHoverPlacement(next));
    }
    // The generated tooltip marker becomes data-rt-tip on the mounted wheel.
    for (const attr of Array.from(next.attributes)) {
        if (attr.name === LEGACY_TEXT_ATTR || attr.name === LEGACY_PLACEMENT_ATTR) continue;
        const value = attr.name === 'class' && tip
            ? attr.value.split(/\s+/).filter(token => token !== 'rt-tooltip-target').join(' ')
            : attr.value;
        if (current.getAttribute(attr.name) !== value) current.setAttribute(attr.name, value);
    }
    // These attributes disappear on completion and when an arrow changes direction.
    for (const name of ['fill-opacity', 'data-stage']) {
        if (!next.hasAttribute(name) && current.hasAttribute(name)) current.removeAttribute(name);
    }
    if (next.localName === 'text') {
        const text = next.textContent ?? '';
        if (current.textContent !== text) {
            if (current.firstChild?.nodeType === 3) current.firstChild.nodeValue = text;
            else current.textContent = text;
        }
        return;
    }

    const children = Array.from(current.children).filter(node => node.localName !== 'desc');
    const desired = Array.from(next.children);
    desired.forEach((child, index) => {
        const existing = children[index];
        if (existing) refreshIndicator(existing as SVGElement, child as SVGElement);
        else insert(current, child as SVGElement, null);
    });
    for (const child of children.slice(desired.length)) child.remove();
}

/** Preserve the draw order of the full renderer, including the estimate above the scenes. */
export function refreshProgressLayers(svg: SVGSVGElement, base: Element, next: Element): boolean {
    const layer = base.parentElement;
    const scenes = svg.querySelector('#timeline-scene-layer');
    const foreground = svg.querySelector('.ert-scene-foreground');
    if (next.localName !== 'svg' || next.querySelector('parsererror')) return false;
    if (!layer || scenes?.parentNode !== layer || foreground?.parentNode !== layer) return false;

    // Walk backwards from each layer boundary. A target can disappear from
    // the middle of the stage list without moving the other stages' markers.
    const sync = (selector: string, anchor: Element | null): Element | null => {
        const key = (node: Element) => node.getAttribute('data-stage') || node.getAttribute('stroke') || selector;
        const existing = new Map(Array.from(svg.querySelectorAll<SVGElement>(selector), node => [key(node), node]));
        for (const node of Array.from(next.querySelectorAll<SVGElement>(selector)).reverse()) {
            const id = key(node);
            const live = existing.get(id);
            if (live) {
                refreshIndicator(live, node);
                existing.delete(id);
                anchor = live;
            } else {
                anchor = insert(layer, node, anchor);
            }
        }
        for (const stale of existing.values()) stale.remove();
        return anchor;
    };

    sync('path.progress-ring-base', base.nextElementSibling);
    const firstTarget = sync('.rt-target-tick-group', scenes);
    sync('path.progress-ring-fill', firstTarget);
    sync('.rt-estimate-tick-group', foreground);
    return true;
}
