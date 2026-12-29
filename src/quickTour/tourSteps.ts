/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { t } from '../i18n';
import { getToggleableModes } from '../modes/ModeRegistry';

export interface TourStep {
    id: string;
    target: Element;
    body: string;
    panel?: Element;
    gestures?: { across: boolean; label: string; hint: string }[];
    keys?: { label: string; hint: string }[];
}

export const copy = (id: string): string => t('ui.quickTour.' + id);

function visible(root: HTMLElement, selector: string): Element | undefined {
    const matches = root.querySelectorAll(selector);
    for (let i = 0; i < matches.length; i++) {
        const el = matches[i];
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const style = root.ownerDocument.defaultView?.getComputedStyle(el);
        if (style?.visibility !== 'hidden' && style?.opacity !== '0') return el;
    }
}

export function timelineSteps(root: HTMLElement, mode: string, saga: boolean, touch: boolean): TourStep[] {
    const anchor = (selector: string) => visible(root, selector);
    const nav = anchor('.ert-timeline-mode-nav');
    const scene = anchor('.rt-scene-group[data-item-type="Scene"] .rt-scene-path');
    const book = anchor('.ert-timeline-book');
    const welcome = anchor('.ert-welcome-cards');
    if (welcome || (!scene && mode !== 'gossamer')) {
        return [{ id: 'empty', target: welcome ?? book ?? root, body: copy('emptyHint') }];
    }
    const steps: TourStep[] = [];
    if (nav) steps.push({
        id: 'modes', target: nav, body: copy(saga ? 'saga' : touch ? 'tapModes' : 'shortcuts')
            + (mode === 'gossamer' ? ' ' + copy('gossamerGesture') : ''),
        keys: saga ? undefined : getToggleableModes().map(m => ({
            label: t('timeline.modes.' + m.id + '.name'), hint: copy(m.id + 'Hint')
        }))
    });
    if (scene) steps.push({ id: 'scene', target: scene, body: copy(touch ? 'sceneTouch' : 'sceneMouse') });
    const layers = anchor('.ert-timeline-subplot-key__trigger');
    if (layers && mode !== 'gossamer') {
        const body = [copy(touch ? 'touchRing' : 'ringHint')];
        if (!touch && mode !== 'chronologue') body.push(copy('shift'));
        if (mode === 'narrative') body.push(copy('characters'));

        steps.push({ id: 'rings', target: layers, panel: root.querySelectorAll('.ert-timeline-subplot-key')[0], body: body.join(' ') });
    }
    const keys = anchor('.ert-timeline-legend__trigger');
    if (keys && mode !== 'gossamer') steps.push({
        id: 'keys', target: keys, panel: root.querySelectorAll('.ert-timeline-legend')[0],
        body: copy('keyHint') + (mode === 'chronologue' && !touch ? ' ' + copy('chronoShift') : '')
    });
    if (scene && !saga && mode !== 'gossamer') {
        const progress = mode === 'progress';
        const calendar = mode === 'chronologue';
        const locked = root.querySelectorAll('svg.radial-timeline-svg:is([data-runtime-view="true"],[data-shift-mode="active"],[data-shift-mode="alien"])').length > 0;
        const outer = anchor('.rt-scene-group[data-outer-ring="true"][data-item-type="Scene"] .rt-scene-path');
        const gestures = [];
        if (!progress) gestures.push({ across: false, label: copy(calendar ? 'dateDrop' : 'orderDrop'),
            hint: copy(calendar ? 'dateGesture' : 'outerGesture') });
        if (layers) gestures.push({ across: true, label: copy('subplotDrag'),
            hint: copy(progress ? 'progressGesture' : 'acrossGesture') });
        if (gestures.length) steps.push({ id: 'drag', target: outer ?? scene,
            body: copy(locked ? 'inertGesture' : 'dragIntro'), gestures: locked ? undefined : gestures });
    }
    const search = anchor('.ert-timeline-search') ?? book;
    if (search) steps.push({ id: 'search', target: search, body: copy('searchHint') });
    const tools = anchor('.ert-timeline-title-menu') ?? anchor('.ert-timeline-title-action');
    if (tools) steps.push({ id: 'tools', target: tools, body: copy('toolHint') });
    return steps;
}

export function inquirySteps(root: HTMLElement, needsSetup: boolean, hasResults: boolean): TourStep[] {
    const anchor = (selector: string) => visible(root, selector);
    const button = (name: string) => anchor('.ert-inquiry-titlebar-' + name);
    const steps: TourStep[] = [];
    const add = (id: string, target?: Element) => {
        if (target) steps.push({ id, target, body: copy(id + 'Hint') });
    };
    add('book', button('scope'));
    if (needsSetup) {
        add('setup', button('help') ?? anchor('.ert-inquiry-setup') ?? root);
        return steps;
    }
    add('source', anchor('.ert-inquiry-cc-class') ?? anchor('.ert-inquiry-cc-label'));
    add('engine', button('engine'));
    add('lenses', button('mode'));
    add('question', anchor('.inq-zone-dot'));
    const minimap = hasResults ? anchor('.ert-inquiry-minimap-tick-icon') : undefined;
    add('findings', minimap ?? button('briefing'));
    return steps;
}
