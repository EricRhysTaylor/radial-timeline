/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/**
 * Hover help for Radial Timeline.
 *
 * One component draws all hover text: on buttons, in settings and windows, and
 * on the scenes, rings and marks drawn in the timeline and Inquiry. Obsidian's
 * own tooltip is not used. It cannot even out its lines or fit its box to
 * them, and it cannot anchor to transformed SVG.
 *
 * Text reaches the component as `data-rt-tip` on the target. domTooltip.ts
 * writes it for HTML controls and tooltip.ts for SVG; both call
 * `listenForHoverHelp` for the target's window. That call is what starts the
 * component there, because Obsidian opens some windows without telling
 * plugins (Settings in its own window, since Obsidian 1.15). Both also call
 * `hoverLabelChanged`, so help that is open follows its text.
 *
 * The plugin turns the component on when it loads (`startHoverHelp`) and off
 * when it unloads (`stopHoverHelp`). While it is off the writers start
 * nothing, so a view that finishes drawing after the plugin was turned off
 * leaves no listeners behind.
 *
 * Editorialist has a copy of this component (src/ui/primitives/HoverHelp.ts
 * there). Keep the two alike.
 *
 * Two sizes, chosen from the text by `hoverContentFor`:
 *  - a hint: centred, lines evened out by the browser;
 *  - a card: left-aligned, with a bold name on top when the text gives one.
 * The box is then narrowed until it fits its lines (`fitWidth`), and kept on
 * screen (`place`).
 */

import { listenOn } from './documents';
import { elementOf } from './eventTargets';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';
export type HoverSize = 'hint' | 'card';
export type HoverContent = { size: HoverSize; name: string | null; body: string };

/** The attributes the component reads from a target. */
export const HOVER_TEXT_ATTR = 'data-rt-tip';
export const HOVER_PLACEMENT_ATTR = 'data-rt-tip-placement';
export const HOVER_ANCHOR_ATTR = 'data-rt-tip-anchor';
export const HOVER_OFFSET_X_ATTR = 'data-rt-tip-offset-x';
export const HOVER_OFFSET_Y_ATTR = 'data-rt-tip-offset-y';
/** The same, as generated SVG markup writes them before `adoptSvgTooltips` runs. */
export const LEGACY_TEXT_ATTR = 'data-tooltip';
export const LEGACY_PLACEMENT_ATTR = 'data-tooltip-placement';
export const LEGACY_ANCHOR_ATTR = 'data-tooltip-anchor';
export const LEGACY_OFFSET_X_ATTR = 'data-tooltip-offset-x';
export const LEGACY_OFFSET_Y_ATTR = 'data-tooltip-offset-y';

/** Hover text up to this long is a hint. Longer text reads as a paragraph, so it is a card. */
export const HOVER_HINT_MAX_CHARS = 120;
/** A first paragraph up to this long, with no full stop, is the card's name. */
export const HOVER_NAME_MAX_CHARS = 40;

/** A control waits this long before its help shows: the wait Obsidian's own tooltips have, so the two feel alike side by side. */
const SHOW_DELAY_MS = 1000;
/** Help that closed this recently opens at once on the next control, so a row of buttons reads without a wait at each. */
const WARM_MS = 300;
const HIDE_DELAY_MS = 100;
/** How often open help checks that its control is still on the page. */
const WATCH_MS = 250;
/** A tap makes mouse events of its own after the finger lifts. They are ignored for this long. */
const TOUCH_QUIET_MS = 500;
/** A pointer within this distance of where it pressed has not moved. */
const PRESS_SLOP_PX = 1;
/** Space between the target and the box, and between the box and the window edge. */
const GAP_PX = 8;
const EDGE_PX = 8;
/** The arrow stays this far from the box's corners. */
const ARROW_INSET_PX = 12;

const TONE_ATTR = 'data-rt-tip-tone';
const ACTIVE_CLASS = 'rt-tooltip-active';
const TARGET_SELECTOR = `[${HOVER_TEXT_ATTR}], .rt-tooltip-target[${LEGACY_TEXT_ATTR}]`;
const SVG_NS = 'http://www.w3.org/2000/svg';

type Point = { x: number; y: number };

/** On between the plugin's load and its unload. Off, the writers start nothing. */
let active = false;
// One box at a time, in the window of the current hover target.
let tipEl: HTMLElement | null = null;
let currentTarget: Element | null = null;
/** The target whose help a press or key press closed. It stays closed until the pointer leaves. */
let dismissedTarget: Element | null = null;
/**
 * Where the pointer was at the author's last press, lift or key press. A
 * control drawn under a pointer still there stays closed: the author did not
 * point at it.
 */
let pressPoint: Point | null = null;
/** Where the pointer is, as far as the component has heard. */
let pointerAt: Point | null = null;
/** Whether a drop has come since the last press. The drop's place is the one to keep. */
let dropped = false;
/** When a finger last touched the screen. */
let touchedAt = 0;
/** Whether the author's last press was a key. Only then does focus open help. */
let lastPressWasKey = false;
let shown = false;
/** The text the open box was drawn from. */
let shownText = '';
let hiddenAt = 0;
let showTimer: number | null = null;
let hideTimer: number | null = null;
/** Runs only while help is on screen, to close it if its control goes away. */
let watchTimer: number | null = null;
const TOOLTIP_ID = 'rt-hover-help-tooltip';
let describedTarget: Element | null = null;
let priorDescribedBy: string | null = null;
let lastPoint: Point = { x: 0, y: 0 };
/** Each window the component listens in, with the call that stops it there. */
const listening = new Map<Document, () => void>();

function isSvgElement(element: Element): boolean {
    return element.namespaceURI === SVG_NS;
}

function readAttr(target: Element, attr: string, legacyAttr: string): string {
    return target.getAttribute(attr) || target.getAttribute(legacyAttr) || '';
}

export function getHoverText(target: Element): string {
    return readAttr(target, HOVER_TEXT_ATTR, LEGACY_TEXT_ATTR);
}

const OPPOSITE: Record<TooltipPlacement, TooltipPlacement> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

function isPlacement(value: string): value is TooltipPlacement {
    return Object.prototype.hasOwnProperty.call(OPPOSITE, value);
}

export function getHoverPlacement(target: Element): TooltipPlacement {
    const asked = readAttr(target, HOVER_PLACEMENT_ATTR, LEGACY_PLACEMENT_ATTR);
    return isPlacement(asked) ? asked : 'bottom';
}

function followsCursor(target: Element): boolean {
    return readAttr(target, HOVER_ANCHOR_ATTR, LEGACY_ANCHOR_ATTR) === 'cursor';
}

function getHoverOffset(target: Element): Point {
    return {
        x: parseFloat(readAttr(target, HOVER_OFFSET_X_ATTR, LEGACY_OFFSET_X_ATTR)) || 0,
        y: parseFloat(readAttr(target, HOVER_OFFSET_Y_ATTR, LEGACY_OFFSET_Y_ATTR)) || 0,
    };
}

function resolveTarget(eventTarget: EventTarget | null): Element | null {
    const start = elementOf(eventTarget);
    if (!start) return null;
    const target = start.closest(TARGET_SELECTOR);
    if (!target) return null;
    // An aria-label this plugin did not write, nearer than the target, is drawn by Obsidian. It owns the hover there.
    const labelled = start.closest('[aria-label]');
    if (labelled && labelled !== target && !isSvgElement(labelled)
        && !labelled.hasAttribute(HOVER_TEXT_ATTR) && target.contains(labelled)) return null;
    return getHoverText(target) ? target : null;
}

/** How a text is drawn: its size, and its name when the first short paragraph is one. */
export function hoverContentFor(text: string): HoverContent {
    const paragraphs = text.split(/\n{2,}/);
    const first = paragraphs[0].trim();
    const named = paragraphs.length >= 2 && first.length > 0 && first.length <= HOVER_NAME_MAX_CHARS
        && !first.includes('\n') && !/[.!?]$/.test(first);
    if (named) return { size: 'card', name: first, body: paragraphs.slice(1).join('\n\n').trim() };
    const isList = /^\s*[-*•]\s/m.test(text);
    const length = text.replace(/\s+/g, ' ').trim().length;
    return { size: isList || length > HOVER_HINT_MAX_CHARS ? 'card' : 'hint', name: null, body: text.trim() };
}

/** Turn the component on. The plugin calls this first thing when it loads. */
export function startHoverHelp(): void {
    active = true;
}

/**
 * Start the component in a window, once. The writers call this with the
 * window of each target they write hover help for.
 */
export function listenForHoverHelp(doc: Document): void {
    if (!active || listening.has(doc)) return;
    // A closed window keeps its document alive only through this list; let it go.
    for (const [open, stop] of listening) {
        if (!open.defaultView) {
            stop();
            listening.delete(open);
        }
    }
    const stops = [
        listenOn(doc, 'mouseover', onMouseOver),
        listenOn(doc, 'mouseout', onMouseOut),
        // Heard on its way down: a view that stops the move must not leave the pointer's place stale.
        listenOn(doc, 'mousemove', onMouseMove, { capture: true, passive: true }),
        listenOn(doc, 'focusin', onFocusIn),
        listenOn(doc, 'focusout', onFocusOut),
        // A press or a key press means the author has moved on: the help closes and stays closed.
        // The press is heard on its way down. Some controls stop it, or the mouse events after it,
        // before either reaches the page (the Gossamer panel, a book card's controls in Settings).
        listenOn(doc, 'pointerdown', onPointerDown, { capture: true }),
        listenOn(doc, 'pointerup', onPointerUp, { capture: true }),
        listenOn(doc, 'keydown', onKeyDown, { capture: true }),
        // A drag of a row ends with a drop, and no lift is sent. The row that was
        // dragged may be off the page by then, so its dragend may never get here.
        listenOn(doc, 'drop', onDrop, { capture: true }),
        listenOn(doc, 'dragend', onDragEnd, { capture: true }),
        // Scroll events do not bubble; capture them from any scrolling element. A
        // scroll closes the help and leaves the remembered press alone: a click
        // that redraws a page of Settings scrolls it too.
        listenOn(doc, 'scroll', hide, { capture: true, passive: true }),
        // The wheel or the trackpad is the author's own scroll. No click sends one.
        listenOn(doc, 'wheel', onWheel, { capture: true, passive: true }),
    ];
    listening.set(doc, () => stops.forEach(stop => stop()));
}

/** Stop the component in one window (for example when a popout closes) and drop its box if it lived there. */
export function stopHoverHelpForDocument(doc: Document): void {
    if (currentTarget?.ownerDocument === doc) hide();
    if (dismissedTarget?.ownerDocument === doc) dismissedTarget = null;
    if (tipEl?.ownerDocument === doc) {
        tipEl.remove();
        tipEl = null;
    }
    const stop = listening.get(doc);
    if (stop) {
        stop();
        listening.delete(doc);
    }
}

/** Turn the component off: stop it in every window and remove its box. Called when the plugin unloads. */
export function stopHoverHelp(): void {
    active = false;
    pressPoint = null;
    pointerAt = null;
    dropped = false;
    touchedAt = 0;
    lastPressWasKey = false;
    hide();
    for (const stop of listening.values()) stop();
    listening.clear();
    tipEl?.remove();
    tipEl = null;
    dismissedTarget = null;
    hiddenAt = 0;
}

function isFocusVisible(target: Element): boolean {
    try {
        return target.matches(':focus-visible');
    } catch {
        return false;
    }
}

function onFocusIn(event: FocusEvent): void {
    // Focus opens help for an author moving through controls with the keyboard. A click into a
    // text field focuses it too, and the browser counts that field as keyboard-focused.
    if (!lastPressWasKey) return;
    const target = resolveTarget(event.target);
    if (!target || !isFocusVisible(target)) return;
    dismissedTarget = null;
    cancelHide();
    if (target === currentTarget && shown) return;
    hide();
    currentTarget = target;
    show(target);
}

function onFocusOut(event: FocusEvent): void {
    if (currentTarget && resolveTarget(event.target) === currentTarget && resolveTarget(event.relatedTarget) !== currentTarget) {
        hide();
    }
}

function onMouseOver(event: MouseEvent): void {
    pointerAt = { x: event.clientX, y: event.clientY };
    // No help opens while a mouse button is held. Some controls act on the press and are drawn
    // again before the button lifts; a drag crosses other controls and marks.
    if (event.buttons) {
        // The pointer has left the control whose help the press closed, so that help may open again.
        if (dismissedTarget && resolveTarget(event.target) !== dismissedTarget) dismissedTarget = null;
        return;
    }
    // A tap's own mouse events are not a pointer resting on a control.
    if (Date.now() - touchedAt < TOUCH_QUIET_MS) return;
    // A control drawn under a pointer that has not moved since the author's last press reports
    // the pointer over it. The author has not pointed at it.
    if (pressPoint) {
        if (Math.abs(event.clientX - pressPoint.x) <= PRESS_SLOP_PX && Math.abs(event.clientY - pressPoint.y) <= PRESS_SLOP_PX) return;
        pressPoint = null;
    }
    const target = resolveTarget(event.target);
    if (!target) {
        dismissedTarget = null;
        hide();
        return;
    }
    if (target === dismissedTarget) return;
    dismissedTarget = null;
    cancelHide();
    if (target === currentTarget) return;

    const warm = shown || Date.now() - hiddenAt < WARM_MS;
    hide();
    currentTarget = target;
    lastPoint = { x: event.clientX, y: event.clientY };
    // Marks drawn in a view are read by sweeping across them, so they answer at once.
    if (isSvgElement(target) || warm) {
        show(target);
        return;
    }
    showTimer = window.setTimeout(() => {
        showTimer = null;
        show(target);
    }, SHOW_DELAY_MS);
}

function onMouseOut(event: MouseEvent): void {
    // Still inside the target, or onto another one: mouseover handles the switch.
    if (resolveTarget(event.relatedTarget)) return;
    // The pointer has left, so help that a click closed may open again. Leaving
    // the window fires no mouseover, so this is the only place that hears it.
    dismissedTarget = null;
    // Out of the window: the component no longer knows where the pointer is.
    if (!event.relatedTarget) pointerAt = null;
    if (!currentTarget) return;
    cancelHide();
    hideTimer = window.setTimeout(hide, HIDE_DELAY_MS);
}

function onMouseMove(event: MouseEvent): void {
    pointerAt = { x: event.clientX, y: event.clientY };
    if (!currentTarget) return;
    if (!currentTarget.isConnected) {
        hide();
        return;
    }
    lastPoint = { x: event.clientX, y: event.clientY };
    if (shown && tipEl && followsCursor(currentTarget)) place(tipEl, currentTarget, lastPoint);
}

function dismiss(): void {
    if (!currentTarget) return;
    dismissedTarget = currentTarget;
    hide();
}

function onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'touch') touchedAt = Date.now();
    lastPressWasKey = false;
    dropped = false;
    pressPoint = pointerAt = { x: event.clientX, y: event.clientY };
    dismiss();
}

function onPointerUp(event: PointerEvent): void {
    // A long press: the tap's mouse events come after the finger lifts, however long it rested.
    if (event.pointerType === 'touch') touchedAt = Date.now();
    // A click acts when the button lifts, and the hand may have slipped since the press or
    // dragged something across the view. What the click redraws appears under this point. A
    // control that takes the press for itself gets no mouse moves until the lift, so this is
    // also the first news of where the pointer went.
    pressPoint = pointerAt = { x: event.clientX, y: event.clientY };
}

/** What a drop redraws appears under this point. */
function onDrop(event: DragEvent): void {
    dropped = true;
    pressPoint = pointerAt = { x: event.clientX, y: event.clientY };
}

/**
 * The author's own scroll. What it brings under a resting pointer is what they
 * are reading, so it may show its help: the last press is forgotten.
 */
function onWheel(): void {
    pressPoint = null;
}

/** A drag that ended with no drop (let go over nothing, or Escape). After a drop, the drop's place stands: not every system gives a drag's end a true place. */
function onDragEnd(event: DragEvent): void {
    if (dropped) return;
    pressPoint = pointerAt = { x: event.clientX, y: event.clientY };
}

/**
 * A writer changed a target's hover text. Help that is open on that target
 * shows the new text, or closes when the text is gone.
 */
export function hoverLabelChanged(target: Element): void {
    if (!shown || target !== currentTarget) return;
    const text = getHoverText(target);
    if (!text) hide();
    else if (text !== shownText) show(target);
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

function onKeyDown(event: KeyboardEvent): void {
    // Shift and the other modifiers are held while pointing (Shift changes what a drag does in the timeline). They are not typing.
    if (MODIFIER_KEYS.has(event.key)) return;
    lastPressWasKey = true;
    // A key can redraw the view (1 to 4 change the timeline's mode). As after a click, what
    // appears under a pointer that has not moved stays closed.
    if (pointerAt) pressPoint = pointerAt;
    dismiss();
}

function isTargetLive(target: Element | null): target is Element {
    if (!target || !target.isConnected || !target.ownerDocument.defaultView) return false;
    if (typeof target.getClientRects === 'function' && target.getClientRects().length === 0) return false;
    if (!isSvgElement(target) && !followsCursor(target)) {
        const rect = target.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
    }
    return true;
}

/** Help whose control was removed, hidden, or closed with its window would point at nothing; close it. */
function closeIfTargetGone(): void {
    if (!isTargetLive(currentTarget) || !getHoverText(currentTarget)) hide();
}

function cancelHide(): void {
    if (hideTimer === null) return;
    window.clearTimeout(hideTimer);
    hideTimer = null;
}

function tooltipKeyPeers(target: Element): Element[] {
    const key = target.getAttribute('data-tooltip-key');
    if (!key) return [target];
    return Array.from(target.ownerDocument.querySelectorAll(`[data-tooltip-key="${key}"]`));
}

function markActive(target: Element | null, active: boolean): void {
    if (!target) return;
    for (const peer of tooltipKeyPeers(target)) {
        peer.classList.toggle(ACTIVE_CLASS, active);
        peer.closest('.rt-backdrop-micro-outer')?.classList.toggle(ACTIVE_CLASS, active);
    }
}

function hide(): void {
    cancelHide();
    if (showTimer !== null) {
        window.clearTimeout(showTimer);
        showTimer = null;
    }
    if (describedTarget) {
        if (priorDescribedBy !== null) describedTarget.setAttribute('aria-describedby', priorDescribedBy);
        else describedTarget.removeAttribute('aria-describedby');
        describedTarget = null;
        priorDescribedBy = null;
    }
    markActive(currentTarget, false);
    currentTarget = null;
    if (watchTimer !== null) {
        window.clearInterval(watchTimer);
        watchTimer = null;
    }
    if (!shown) return;
    shown = false;
    shownText = '';
    hiddenAt = Date.now();
    tipEl?.classList.remove('rt-visible');
}

function ensureTip(doc: Document): HTMLElement {
    // The box lives in the window of the current hover target; make a new one
    // when the author hovers in a different window.
    if (tipEl?.ownerDocument === doc) return tipEl;
    tipEl?.remove();
    tipEl = doc.body.createDiv({ cls: 'rt-tooltip' });
    tipEl.setAttribute('role', 'tooltip');
    tipEl.id = TOOLTIP_ID;
    return tipEl;
}

/**
 * Narrow the box to the least width that keeps its line count. The browser
 * has already evened out the lines; this takes away the space they left.
 */
function fitWidth(tip: HTMLElement): void {
    tip.style.removeProperty('--rt-tooltip-width');
    const natural = tip.getBoundingClientRect();
    if (natural.width <= 0) return;
    const growsAt = (width: number): boolean => {
        tip.style.setProperty('--rt-tooltip-width', `${width}px`);
        return tip.getBoundingClientRect().height > natural.height + 0.5;
    };

    // Text that did not wrap is already as narrow as it can be: one check, not a search.
    if (growsAt(natural.width - 1)) {
        tip.style.setProperty('--rt-tooltip-width', `${Math.ceil(natural.width)}px`);
        return;
    }
    let lo = natural.width * 0.5;
    let hi = natural.width - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) / 2;
        if (growsAt(mid)) lo = mid;
        else hi = mid;
    }
    tip.style.setProperty('--rt-tooltip-width', `${Math.ceil(hi)}px`);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Put the box beside its target, on the asked side when it fits there and on
 * the other side when it does not, and never off the window. The arrow keeps
 * pointing at the target.
 */
function place(tip: HTMLElement, target: Element, cursor?: Point): void {
    const view = tip.ownerDocument.defaultView;
    if (!view) return;
    const box = tip.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const anchor = cursor
        ? { left: cursor.x, right: cursor.x, top: cursor.y, bottom: cursor.y }
        : { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    const offset = getHoverOffset(target);
    const centerX = (anchor.left + anchor.right) / 2 + offset.x;
    const centerY = (anchor.top + anchor.bottom) / 2 + offset.y;

    const room: Record<TooltipPlacement, boolean> = {
        top: anchor.top + offset.y - GAP_PX - box.height >= EDGE_PX,
        bottom: anchor.bottom + offset.y + GAP_PX + box.height <= view.innerHeight - EDGE_PX,
        left: anchor.left + offset.x - GAP_PX - box.width >= EDGE_PX,
        right: anchor.right + offset.x + GAP_PX + box.width <= view.innerWidth - EDGE_PX,
    };
    const asked = getHoverPlacement(target);
    const side = !room[asked] && room[OPPOSITE[asked]] ? OPPOSITE[asked] : asked;

    let left: number;
    let top: number;
    if (side === 'top' || side === 'bottom') {
        left = centerX - box.width / 2;
        top = side === 'bottom' ? anchor.bottom + offset.y + GAP_PX : anchor.top + offset.y - GAP_PX - box.height;
    } else {
        top = centerY - box.height / 2;
        left = side === 'right' ? anchor.right + offset.x + GAP_PX : anchor.left + offset.x - GAP_PX - box.width;
    }
    left = clamp(left, EDGE_PX, view.innerWidth - box.width - EDGE_PX);
    top = clamp(top, EDGE_PX, view.innerHeight - box.height - EDGE_PX);

    const arrow = side === 'top' || side === 'bottom'
        ? clamp(centerX - left, ARROW_INSET_PX, box.width - ARROW_INSET_PX)
        : clamp(centerY - top, ARROW_INSET_PX, box.height - ARROW_INSET_PX);

    for (const name of Object.keys(OPPOSITE)) tip.classList.toggle(`rt-placement-${name}`, name === side);
    tip.style.setProperty('--rt-tooltip-arrow', `${Math.round(arrow)}px`);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
}

function show(target: Element): void {
    const text = getHoverText(target);
    if (!text || !isTargetLive(target)) {
        hide();
        return;
    }
    const tip = ensureTip(target.ownerDocument);
    const content = hoverContentFor(text);

    tip.empty();
    if (content.name) {
        tip.createDiv({ cls: 'rt-tooltip__name', text: content.name });
        tip.createDiv({ cls: 'rt-tooltip__body', text: content.body });
    } else {
        tip.setText(content.body);
    }

    // Start from the plain box at the window's corner, so the last target's
    // size and place do not shape this measurement.
    tip.className = 'rt-tooltip';
    if (content.size === 'card') tip.classList.add('rt-tooltip--card');
    tip.style.removeProperty('--rt-tooltip-tone-color');
    const tone = target.getAttribute(TONE_ATTR);
    if (tone) {
        tip.classList.add(`rt-tooltip-tone-${tone.replace(/[^a-z0-9_-]/gi, '').toLowerCase()}`);
        const view = target.ownerDocument.defaultView ?? window;
        const toneColor = view.getComputedStyle(target).getPropertyValue('--ert-inquiry-minimap-tick-color').trim();
        if (toneColor) tip.style.setProperty('--rt-tooltip-tone-color', toneColor);
    }
    tip.style.removeProperty('left');
    tip.style.removeProperty('top');
    fitWidth(tip);
    place(tip, target, followsCursor(target) ? lastPoint : undefined);

    markActive(target, true);
    // Help redrawn with new text is already the target's description: what the target had before is kept.
    if (describedTarget !== target) {
        priorDescribedBy = target.getAttribute('aria-describedby');
        describedTarget = target;
        const ids = priorDescribedBy ? priorDescribedBy.split(/\s+/).filter(Boolean) : [];
        if (!ids.includes(TOOLTIP_ID)) ids.push(TOOLTIP_ID);
        target.setAttribute('aria-describedby', ids.join(' '));
    }
    shown = true;
    shownText = text;
    tip.classList.add('rt-visible');
    if (watchTimer === null) watchTimer = window.setInterval(closeIfTargetGone, WATCH_MS);
}
