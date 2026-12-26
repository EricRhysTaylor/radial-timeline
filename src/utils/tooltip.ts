/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Giving things their hover help.
 *
 * `tooltip()` works for any element. HTML controls go through domTooltip.ts;
 * SVG targets are written here. Generated SVG markup writes `data-tooltip`
 * itself, and `adoptSvgTooltips` takes it over once the markup is in the page.
 * hoverHelp.ts draws what these write.
 */

import { type ButtonComponent, type ExtraButtonComponent } from 'obsidian';
import { setAccessibleLabel, setTooltip, withTooltip } from './domTooltip';
import {
    HOVER_ANCHOR_ATTR, HOVER_OFFSET_X_ATTR, HOVER_OFFSET_Y_ATTR, HOVER_PLACEMENT_ATTR, HOVER_TEXT_ATTR,
    LEGACY_ANCHOR_ATTR, LEGACY_OFFSET_X_ATTR, LEGACY_OFFSET_Y_ATTR, LEGACY_PLACEMENT_ATTR, LEGACY_TEXT_ATTR,
    getHoverPlacement, getHoverText, hoverLabelChanged, listenForHoverHelp, type TooltipPlacement,
} from './hoverHelp';

export type { TooltipPlacement };

const SVG_NS = 'http://www.w3.org/2000/svg';

function isSvgElement(element: Element): element is SVGElement {
    return element.namespaceURI === SVG_NS;
}

/** Name SVG controls without adding a second, browser-native hover bubble. */
export function setSvgAccessibleName(el: Element, name: string | null): void {
    setAccessibleLabel(el, name ?? '');
}

/**
 * Give an element its hover help.
 *
 * @param element - The target element (HTML or SVG)
 * @param text - The help to show
 * @param placement - The side it shows on when there is room
 */
export function tooltip(
    element: HTMLElement | SVGElement,
    text: string,
    placement: TooltipPlacement = 'bottom'
): void {
    addTooltipData(element, text, placement);
}

/** Give an Obsidian component (a button) its hover help. */
export function tooltipForComponent(
    component: ButtonComponent | ExtraButtonComponent,
    text: string,
    placement: TooltipPlacement = 'bottom'
): void {
    withTooltip(component, text, { placement });
}

/** Write an element's hover help where the hover component reads it. */
export function addTooltipData(
    element: HTMLElement | SVGElement,
    text: string,
    placement: TooltipPlacement = 'bottom'
): void {
    // Serialized SVG controls may already have a native title. Keep its name
    // through desc/labelledby while the hover component owns hover help.
    for (const title of Array.from(element.querySelectorAll('title'))) {
        if (title.parentElement?.namespaceURI === SVG_NS) {
            setAccessibleLabel(title.parentElement, title.textContent ?? '');
            title.remove();
        }
    }
    element.classList.remove('rt-tooltip-target');
    if (!isSvgElement(element)) {
        setTooltip(element, text, { placement });
        return;
    }
    setAccessibleLabel(element, text);
    element.removeAttribute('title');
    element.removeAttribute('aria-label');
    element.setAttribute(HOVER_TEXT_ATTR, text);
    element.setAttribute(HOVER_PLACEMENT_ATTR, placement);
    element.removeAttribute(LEGACY_TEXT_ATTR);
    element.removeAttribute(LEGACY_PLACEMENT_ATTR);
    for (const [legacy, own] of [[LEGACY_ANCHOR_ATTR, HOVER_ANCHOR_ATTR], [LEGACY_OFFSET_X_ATTR, HOVER_OFFSET_X_ATTR], [LEGACY_OFFSET_Y_ATTR, HOVER_OFFSET_Y_ATTR]]) {
        const value = element.getAttribute(legacy);
        if (value !== null) element.setAttribute(own, value);
        element.removeAttribute(legacy);
    }
    listenForHoverHelp(element.ownerDocument);
    hoverLabelChanged(element);
}

/**
 * Take over the hover help written into generated SVG markup: native titles
 * become names, and `data-tooltip` becomes `data-rt-tip`. Call it after the
 * markup is in the page.
 */
export function adoptSvgTooltips(container: HTMLElement | SVGElement): void {
    const svgElement = isSvgElement(container) ? container : container.querySelector('svg');
    if (!svgElement) return;
    // Markup written after this call (a mark that changes with the view) still needs the component in this window.
    listenForHoverHelp(svgElement.ownerDocument);
    for (const title of Array.from(svgElement.querySelectorAll('title'))) {
        if (title.parentElement) {
            setAccessibleLabel(title.parentElement, title.textContent ?? '');
            title.remove();
        }
    }
    for (const target of Array.from(svgElement.querySelectorAll<SVGElement>(`[${LEGACY_TEXT_ATTR}], [${HOVER_TEXT_ATTR}]`))) {
        addTooltipData(target, getHoverText(target), getHoverPlacement(target));
    }
}
