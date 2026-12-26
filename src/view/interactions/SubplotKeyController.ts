/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Subplot ring key — compact overlay that maps ring order + subplot color to
 * subplot name. Built for books with many subplot rings (10+), where the
 * curved ring labels become hard to read at a glance.
 *
 * Three ways in:
 * - Hover the layers trigger icon in the view title bar (right of the
 *   writing-session control; created once by TimeLineView, wired here per
 *   render).
 * - Click the trigger to pin the key open (survives re-renders).
 * - Hold Shift to show the key while held (not in Chronologue mode, which
 *   owns Shift for elapsed-time comparison). The same Shift also swaps beat
 *   labels to their In This Book names — see BeatNameKeyController.
 *
 * Hovering a key row spotlights that ring by dimming every other ring's
 * scenes, number squares, and titles with the existing rt-non-selected
 * treatment — the same visual grammar as scene hover.
 *
 * In Narrative, character lanes sit between the All Scenes ring and the first
 * subplot ring, so the key lists them there, each beside its lane color.
 * Hovering a character spotlights the scenes that character is in. The
 * group's eye button shows or hides the lanes (the same setting as Core →
 * Narration → Character lanes).
 *
 * Ring data is read from the rendered SVG's subplot ring labels (stamped by
 * SubplotLabels.ts from Precompute's masterSubplotOrder/subplotColors),
 * and lane data from the lane groups (stamped by CharacterLanes.ts), so the
 * key can never drift from what the wheel actually shows.
 */

import { setIcon } from 'obsidian';
import { RadialTimelineView } from '../TimeLineView';
import { IMPACT_FULL } from '../../settings/SettingImpact';
import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';
import { isTypingInField } from '../../utils/domFocus';
import { t } from '../../i18n';
import { markTimetableRing } from '../../timetable/timetableRegistry';
import { membershipOfRing } from './subplotRings';

interface SubplotKeyEntry {
    ring: number;
    /** The ring's color as its label carries it (renderer/utils/subplotColors). */
    color: string;
    /** Text exactly as shown on the ring (outer ring says e.g. "ALL SCENES"). */
    ringLabel: string;
    /** Underlying subplot name (original casing). */
    subplotName: string;
}

interface CharacterLaneKeyEntry {
    lane: Element;
    index: string;
    name: string;
}

function collectCharacterLanes(svg: SVGSVGElement): CharacterLaneKeyEntry[] {
    return Array.from(svg.querySelectorAll('.ert-character-lane[data-lane][data-character]')).map(lane => ({
        lane,
        // SAFE: the selector above guarantees both attributes
        index: lane.getAttribute('data-lane')!,
        // SAFE: the selector above guarantees both attributes
        name: lane.getAttribute('data-character')!
    }));
}

// The trigger (title bar) and panel (timeline container) are spatially apart,
// so give the pointer a comfortable window to travel between them.
const HIDE_DELAY_MS = 260;

function collectEntries(svg: SVGSVGElement): SubplotKeyEntry[] {
    const labels = Array.from(svg.querySelectorAll('.rt-subplot-ring-label-text'));
    const entries: SubplotKeyEntry[] = [];
    labels.forEach(label => {
        // Stamped by SubplotLabels.ts in the same render; a label missing them
        // is stale markup and gets no key row rather than an invented color.
        const ringAttr = label.getAttribute('data-ring');
        const color = label.getAttribute('data-subplot-color');
        const subplotName = label.getAttribute('data-subplot-name');
        if (!ringAttr || !color || !subplotName) return;
        const ring = parseInt(ringAttr, 10);
        if (isNaN(ring)) return;
        const text = label.textContent?.trim();
        entries.push({ ring, color, ringLabel: text ? text : subplotName, subplotName });
    });
    // Outer ring first (largest ring index renders outermost).
    entries.sort((a, b) => b.ring - a.ring);
    return entries;
}

export function setupSubplotKeyController(
    view: RadialTimelineView,
    svg: SVGSVGElement,
    container: HTMLElement
): void {
    // Tear down the previous render's instance (document-level listeners).
    if (view._subplotKeyCleanup) {
        view._subplotKeyCleanup();
        view._subplotKeyCleanup = undefined;
    }

    // The persistent title-bar trigger (created once in ensureBookSwitcher).
    const trigger = view.subplotKeyTriggerEl;
    if (!trigger) return;
    trigger.hidden = true;

    // Gossamer hides ring labels entirely; a single ring needs no key.
    if (view.currentMode === 'gossamer') return;
    const entries = collectEntries(svg);
    const characterLanes = collectCharacterLanes(svg);
    // Narrative always offers the lanes toggle, so its key shows even for a single ring.
    const offersCharacterLanes = view.currentMode === 'narrative';
    if (entries.length === 0 || (entries.length < 2 && !offersCharacterLanes)) return;

    const doc = container.ownerDocument;
    // SAFE: the container is part of a live view; its document always has a window (popout-safe)
    const win = doc.defaultView!;

    trigger.hidden = false;
    trigger.setAttribute('aria-expanded', 'false');

    const panel = doc.win.createDiv();
    panel.className = 'ert-timeline-subplot-key';

    const surface = doc.win.createDiv();
    surface.className = 'ert-timeline-subplot-key__surface';
    panel.appendChild(surface);

    const header = doc.win.createDiv();
    header.className = 'ert-timeline-subplot-key__header';
    header.textContent = t('ui.subplotKeyController.ringKey');
    const headerHint = doc.win.createSpan();
    headerHint.className = 'ert-timeline-subplot-key__hint';
    headerHint.textContent = t('ui.subplotKeyController.outerToInner');
    header.appendChild(headerHint);
    surface.appendChild(header);

    const rows = doc.win.createDiv();
    rows.className = 'ert-timeline-subplot-key__rows';
    surface.appendChild(rows);

    // Ring-spotlight state: elements we dimmed (only ones that were not
    // already dimmed by search/hover states, so we never clear foreign state).
    let dimmed: Element[] = [];
    const dim = (el: Element) => {
        if (el.classList.contains('rt-non-selected')) return;
        el.classList.add('rt-non-selected');
        dimmed.push(el);
    };
    const clearSpotlight = () => {
        dimmed.forEach(el => el.classList.remove('rt-non-selected'));
        dimmed = [];
        markTimetableRing(null);
    };
    // Scene paths and titles live inside ring-stamped groups; number
    // squares/text live in their own layer keyed by data-scene-id, which
    // matches the group path's id — same lookup scene hover uses.
    const spotlightSceneGroups = (keep: (group: Element) => boolean) => {
        const keepSceneIds = new Set<string>();
        svg.querySelectorAll('.rt-scene-group').forEach(group => {
            const path = group.querySelector('.rt-scene-path');
            if (keep(group)) {
                if (path?.id) keepSceneIds.add(path.id);
                return;
            }
            group.querySelectorAll('.rt-scene-path, .rt-scene-title').forEach(dim);
        });
        svg.querySelectorAll('.rt-number-square, .rt-number-text').forEach(el => {
            const sceneId = el.getAttribute('data-scene-id');
            if (sceneId && keepSceneIds.has(sceneId)) return;
            dim(el);
        });
    };
    const spotlightRing = (ring: number) => {
        clearSpotlight();
        // Open Timetables dim their rows outside this ring too (none for a ring of every scene).
        markTimetableRing(membershipOfRing(svg, ring, view.currentMode));
        svg.querySelectorAll('.ert-time-reference, .ert-time-reference-connector').forEach(reference => {
            if (reference.getAttribute('data-ring') !== String(ring)) dim(reference);
        });
        spotlightSceneGroups(group => group.getAttribute('data-ring') === String(ring));
    };
    // A character's scenes, in every ring, and that character's lane.
    const spotlightCharacter = (entry: CharacterLaneKeyEntry) => {
        clearSpotlight();
        characterLanes.forEach(other => {
            if (other.lane !== entry.lane) dim(other.lane);
        });
        svg.querySelectorAll('.ert-character-lane-name').forEach(name => {
            if (name.getAttribute('data-lane') !== entry.index) dim(name);
        });
        const paths = new Set(Array.from(entry.lane.querySelectorAll('.ert-character-lane-mark[data-path]'))
            .map(mark => mark.getAttribute('data-path')));
        spotlightSceneGroups(group => paths.has(group.getAttribute('data-path')));
    };
    // Below the rings, past a rule: the lanes are not rings, so they never sit between them.
    const appendCharacterLaneRows = () => {
        const section = doc.win.createDiv();
        section.className = 'ert-timeline-subplot-key__lanes';
        const group = doc.win.createDiv();
        group.className = 'ert-timeline-subplot-key__group';
        group.createSpan({ text: t('ui.subplotKeyController.characterLanes') });
        const showing = view.plugin.settings.showCharacterLanes === true;
        const toggle = group.createEl('button', {
            cls: 'clickable-icon ert-timeline-subplot-key__toggle',
            attr: { type: 'button', 'aria-pressed': String(showing) }
        });
        setIcon(toggle, showing ? 'eye' : 'eye-off');
        const toggleText = t(showing ? 'ui.subplotKeyController.hideCharacterLanes' : 'ui.subplotKeyController.showCharacterLanes');
        setAccessibleLabel(toggle, toggleText);
        setTooltip(toggle, toggleText);
        toggle.addEventListener('click', (evt: MouseEvent) => { // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
            evt.preventDefault();
            evt.stopPropagation();
            view.subplotKeyHoldOpen = true;
            view.plugin.settings.showCharacterLanes = !showing;
            void (async () => {
                await view.plugin.saveSettings();
                view.plugin.onSettingChanged(IMPACT_FULL); // the lanes take ring space
            })();
        });
        section.appendChild(group);
        characterLanes.forEach(entry => {
            const row = doc.win.createDiv();
            row.className = 'ert-timeline-subplot-key__row';
            row.appendChild(doc.win.createSpan()); // empty number column: lanes are not rings
            const swatch = doc.win.createSpan();
            swatch.className = 'ert-timeline-subplot-key__swatch';
            swatch.style.setProperty('--ert-subplot-key-swatch', `var(--ert-character-lane-color-${entry.index})`);
            row.appendChild(swatch);
            const name = doc.win.createSpan();
            name.className = 'ert-timeline-subplot-key__name';
            name.textContent = entry.name;
            row.appendChild(name);
            row.addEventListener('mouseenter', () => spotlightCharacter(entry)); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
            section.appendChild(row);
        });
        section.addEventListener('mouseleave', clearSpotlight); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
        surface.appendChild(section);
    };

    entries.forEach((entry, i) => {
        // Plain div, not <button>: rows are hover targets, and button chrome
        // (theme bevel/background) fights the flat panel look.
        const row = doc.win.createDiv();
        row.className = 'ert-timeline-subplot-key__row';

        const num = doc.win.createSpan();
        num.className = 'ert-timeline-subplot-key__num';
        num.textContent = String(i + 1);
        row.appendChild(num);

        const swatch = doc.win.createSpan();
        swatch.className = 'ert-timeline-subplot-key__swatch';
        swatch.style.setProperty('--ert-subplot-key-swatch', entry.color);
        row.appendChild(swatch);

        const name = doc.win.createSpan();
        name.className = 'ert-timeline-subplot-key__name';
        // Outer ring keeps its on-ring label ("ALL SCENES" / "MAIN PLOT");
        // subplot rings show the author's subplot name in its original casing.
        const isOuterRow = i === 0;
        name.textContent = isOuterRow ? entry.ringLabel : entry.subplotName;
        if (isOuterRow) name.classList.add('ert-timeline-subplot-key__name--ring-label');
        row.appendChild(name);

        // Spotlight switches directly ring→ring on the next row's mouseenter
        // (spotlightRing un-dims and re-dims synchronously, so no paint shows
        // the all-rings-on state between rows). Clearing happens only when the
        // pointer leaves the whole list — see the rows mouseleave below.
        row.addEventListener('mouseenter', () => spotlightRing(entry.ring)); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
        rows.appendChild(row);
    });
    rows.addEventListener('mouseleave', clearSpotlight); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
    if (offersCharacterLanes) appendCharacterLaneRows();

    let hideTimer: number | null = null;
    const cancelHide = () => {
        if (hideTimer !== null) {
            win.clearTimeout(hideTimer);
            hideTimer = null;
        }
    };
    const show = () => {
        cancelHide();
        panel.classList.add('is-visible');
        svg.classList.add('ert-show-lane-names');
        // Shift can expose individual character marks during an existing hover.
        svg.querySelector('.ert-hover-tracks')?.classList.add('ert-hover-lanes');
        trigger.setAttribute('aria-expanded', 'true');
    };
    const hide = () => {
        cancelHide();
        if (view.subplotKeyPinned) return;
        panel.classList.remove('is-visible', 'is-key-held');
        svg.classList.remove('ert-show-lane-names');
        trigger.setAttribute('aria-expanded', 'false');
        clearSpotlight();
    };
    const scheduleHide = () => {
        cancelHide();
        hideTimer = win.setTimeout(() => {
            hideTimer = null;
            if (panel.matches(':hover') || trigger.matches(':hover') || panel.classList.contains('is-key-held')) return;
            hide();
        }, HIDE_DELAY_MS);
    };

    // The trigger persists across renders, so its handlers must be named and
    // explicitly removed in cleanup — otherwise each render stacks another set.
    const handleTriggerClick = (evt: MouseEvent) => {
        evt.preventDefault();
        evt.stopPropagation();
        view.subplotKeyPinned = !view.subplotKeyPinned;
        trigger.classList.toggle('is-pinned', view.subplotKeyPinned);
        if (view.subplotKeyPinned) show(); else hide();
    };
    trigger.addEventListener('mouseenter', show); // SAFE: removed by _subplotKeyCleanup on re-render/close
    trigger.addEventListener('mouseleave', scheduleHide); // SAFE: removed by _subplotKeyCleanup on re-render/close
    trigger.addEventListener('click', handleTriggerClick); // SAFE: removed by _subplotKeyCleanup on re-render/close
    panel.addEventListener('mouseenter', show); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
    panel.addEventListener('mouseleave', scheduleHide); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close

    // Hold Shift to peek at the key. Chronologue owns Shift (elapsed-time
    // comparison), so the shortcut is disabled there.
    const shiftEligible = view.currentMode !== 'chronologue';
    const handleKeyDown = (e: KeyboardEvent) => {
        if (!shiftEligible || e.key !== 'Shift' || e.repeat) return;
        if (view.app.workspace.getActiveViewOfType(RadialTimelineView) !== view) return;
        if (isTypingInField(doc)) return;
        show();
        panel.classList.add('is-key-held');
    };
    const handleKeyUp = (e: KeyboardEvent) => {
        if (e.key !== 'Shift') return;
        if (!panel.classList.contains('is-key-held')) return;
        panel.classList.remove('is-key-held');
        if (!panel.matches(':hover') && !trigger.matches(':hover')) hide();
    };
    const handleWindowBlur = () => {
        if (!panel.classList.contains('is-key-held')) return;
        panel.classList.remove('is-key-held');
        hide();
    };
    // SAFE: document/window listeners removed via view._subplotKeyCleanup (called on
    // every re-render before re-setup, and on view close).
    doc.addEventListener('keydown', handleKeyDown); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
    doc.addEventListener('keyup', handleKeyUp); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close
    win.addEventListener('blur', handleWindowBlur); // SAFE: torn down with the element by _subplotKeyCleanup on re-render/close

    container.appendChild(panel);

    // Restore pinned state across re-renders.
    trigger.classList.toggle('is-pinned', view.subplotKeyPinned);
    if (view.subplotKeyPinned || view.subplotKeyHoldOpen) {
        show();
    }
    view.subplotKeyHoldOpen = false;

    view._subplotKeyCleanup = () => {
        cancelHide();
        clearSpotlight();
        doc.removeEventListener('keydown', handleKeyDown);
        doc.removeEventListener('keyup', handleKeyUp);
        win.removeEventListener('blur', handleWindowBlur);
        trigger.removeEventListener('mouseenter', show);
        trigger.removeEventListener('mouseleave', scheduleHide);
        trigger.removeEventListener('click', handleTriggerClick);
        trigger.hidden = true;
        svg.classList.remove('ert-show-lane-names');
        panel.remove();
    };
}
