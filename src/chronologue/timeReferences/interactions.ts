import type { RadialTimelineView } from '../../view/TimeLineView';
import { currentTimelineColoring, currentTimelineLens, onTimelineOverlayChange } from '../../timetable/timetableRegistry';
import { getActivePlanetaryProfile } from '../../utils/planetaryTime';
import { openTimeReference } from './editor';
import { onReferenceSelection, hoverTimeReference, pinTimeReference, selectsReference, type ReferenceSelection } from './selection';
import { readTimeReferences, type TimeReference } from './model';
import { ReferencePopover, referencePopoverContent, sourcePopoverContent } from './popover';
import { referenceSceneMatches } from './sceneMatches';

export function setupTimeReferenceInteractions(view: RadialTimelineView, svg: SVGSVGElement): void {
    const references = new Map<string, TimeReference>();
    // A rendered key contains the captured author declaration, not a second persisted record.
    svg.querySelectorAll('.ert-time-reference[data-reference-keys]').forEach(group => {
        const keys: unknown = JSON.parse(group.getAttribute('data-reference-keys')!);
        if (!Array.isArray(keys)) return;
        keys.forEach((key: unknown) => {
            if (typeof key !== 'string') return;
            const parsed: unknown = JSON.parse(key);
            if (!Array.isArray(parsed)) return;
            const parts: readonly unknown[] = parsed;
            const [path, index, entry] = parts;
            if (typeof path !== 'string' || typeof index !== 'number') return;
            const reference = readTimeReferences([entry], path).references[0];
            if (reference) references.set(key, { ...reference, index, key });
        });
    });
    // A date marker, or a source circle (the scene end of every route from that scene).
    const targetWindow = svg.ownerDocument.defaultView;
    const groupOf = (target: EventTarget | null): Element | null => targetWindow && target instanceof targetWindow.Node && target.instanceOf(targetWindow.Element) ? target.closest('.ert-time-reference, .ert-time-reference-origin') : null;
    const isSource = (group: Element): boolean => group.classList.contains('ert-time-reference-origin');
    const keysOf = (group: Element): string[] => {
        const parsed: unknown = JSON.parse(group.getAttribute('data-reference-keys') ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : [];
    };
    // A shared date marker previews every relationship it contains.
    const selectionFor = (group: Element): ReferenceSelection | null => {
        const keys = keysOf(group);
        const reference = references.get(keys[0]);
        if (!reference) return null;
        return isSource(group) ? { path: reference.path, key: null }
            : { path: reference.path, key: reference.key, ...(keys.length > 1 ? { keys } : {}) };
    };
    const update = (): void => {
        const lens = currentTimelineLens(), coloring = currentTimelineColoring();
        // Outside the lens, or (while names are picked in the color key) a scene that doesn't list them all.
        const picking = !!coloring && coloring.picks.length > 0;
        const outside = (path: string): boolean => (!!lens && !lens.paths.has(path)) || (picking && !coloring.values.has(path));
        // References draw in the theme's text color in every coloring, so a lens or a pick only filters them.
        svg.querySelectorAll<SVGElement>('.ert-time-reference-connector').forEach(connector => {
            const reference = references.get(keysOf(connector)[0]);
            connector.classList.toggle('ert-time-reference-filtered', !!reference && outside(reference.path));
        });
        svg.querySelectorAll<SVGElement>('.ert-time-reference, .ert-time-reference-origin').forEach(group => {
            const candidates = keysOf(group).map(key => references.get(key)).filter((ref): ref is TimeReference => !!ref);
            group.classList.toggle('ert-time-reference-filtered', (!!lens || picking) && candidates.every(candidate => outside(candidate.path)));
        });
    };
    update();
    view.renderScope.register(onTimelineOverlayChange(update));
    const applySelection = (selection: ReferenceSelection | null): void => {
        const holds = (group: Element): boolean => keysOf(group).some(key => selectsReference(selection, references.get(key)?.path, key));
        const selectedReferences = Array.from(references.values()).filter(ref => selectsReference(selection, ref.path, ref.key));
        svg.classList.toggle('ert-has-reference-selection', selectedReferences.length > 0);
        const sourcePaths = new Set(selectedReferences.map(ref => ref.path));
        const destinations = referenceSceneMatches(selectedReferences, view.sceneData);
        const sourceEncoded = new Set([...sourcePaths].map(encodeURIComponent));
        const destinationEncoded = new Set([...destinations].map(encodeURIComponent));
        const numbersByScene = new Map<string, Element[]>();
        svg.querySelectorAll('.rt-number-square[data-scene-id], .rt-number-text[data-scene-id], .ert-scene-mark[data-scene-id]').forEach(el => {
            const id = el.getAttribute('data-scene-id')!;
            const numbers = numbersByScene.get(id) ?? []; // SAFE: the scene's first number square starts its list
            numbers.push(el); numbersByScene.set(id, numbers);
        });
        svg.querySelectorAll<SVGElement>('.rt-scene-group[data-item-type="Scene"]').forEach(group => {
            const encoded = group.getAttribute('data-path') ?? ''; // SAFE: a scene group without a path is neither a source nor a target
            const source = sourceEncoded.has(encoded);
            const destination = !source && destinationEncoded.has(encoded);
            const targets: Element[] = [group];
            const sceneId = group.querySelector('.rt-scene-path')?.id;
            if (sceneId) targets.push(...(numbersByScene.get(sceneId) ?? [])); // SAFE: a scene drawn without number squares has none to light
            targets.forEach(el => {
                el.classList.toggle('ert-reference-source-scene', source);
                el.classList.toggle('ert-reference-destination-scene', destination);
                el.classList.toggle('ert-reference-other-scene', selectedReferences.length > 0 && !source && !destination);
            });
        });
        // A date has one marker, including when several sources share it.
        svg.querySelectorAll('.ert-time-reference, .ert-time-reference-origin, .ert-time-reference-connector').forEach(group => {
            group.classList.toggle('is-active', holds(group));
        });
    };
    // Registration applies the current selection immediately, including pinned references.
    view.renderScope.register(onReferenceSelection(applySelection));
    const win = svg.ownerDocument.defaultView!;
    // The popover: the references a marker or a source circle holds, readable, just outside the timeline.
    const doc = svg.ownerDocument;
    const popover = new ReferencePopover(doc);
    let hideTimer: number | undefined;
    const cancelHide = (): void => { if (hideTimer !== undefined) win.clearTimeout(hideTimer); hideTimer = undefined; };
    const hidePreview = (): void => { if (!popover.pinned) { popover.hide(); hoverTimeReference(null); } };
    view.renderScope.register(() => { cancelHide(); popover.hide(); });
    const choicesOf = (group: Element): TimeReference[] => keysOf(group).map(key => references.get(key)).filter((ref): ref is TimeReference => !!ref);
    const sourceTitle = (path: string): string => Array.from(svg.querySelectorAll('.ert-time-reference-origin'))
        .find(origin => origin.getAttribute('data-source-path') === encodeURIComponent(path))?.querySelector('desc')?.textContent ?? ''; // SAFE: DOM types textContent as nullable; every source circle renders its desc
    const showPopover = (group: Element, choose?: (reference: TimeReference) => void): void => {
        const choices = choicesOf(group);
        if (!choices.length) return;
        const planetCalendar = !!getActivePlanetaryProfile(view.plugin.settings);
        const content = isSource(group)
            ? sourcePopoverContent(sourceTitle(choices[0].path), choices, { planetCalendar })
            : referencePopoverContent(group.getAttribute('data-extent') ?? undefined,
                choices.map(reference => ({ reference, source: sourceTitle(reference.path) })),
                { clipped: group.hasAttribute('data-clipped'), planetCalendar });
        // The timeline's center on screen, and its reach: the drawing fills the shorter side of the SVG.
        const box = svg.getBoundingClientRect();
        popover.show(content, group, { x: box.left + box.width / 2, y: box.top + box.height / 2 }, Math.min(box.width, box.height) / 2, choose,
            reference => hoverTimeReference(reference ? { path: reference.path, key: reference.key } : selectionFor(group)),
            inside => { if (inside) cancelHide(); else hidePreview(); });
    };
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', (event: Event) => {
        const group = groupOf(event.target);
        // pointerover fires again for each part of a marker the pointer crosses; only entering the marker counts.
        if (!group || group.contains((event as PointerEvent).relatedTarget as Node | null)) return;
        cancelHide();
        const selection = selectionFor(group);
        if (selection) hoverTimeReference(selection);
        if (!popover.pinned) showPopover(group);
    });
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', (event: Event) => {
        const group = groupOf(event.target);
        if (!group || group.contains((event as PointerEvent).relatedTarget as Node | null)) return;
        if (!popover.pinned) {
            cancelHide();
            hideTimer = win.setTimeout(hidePreview, 250);
        } else hoverTimeReference(null);
    });
    const activate = (group: Element): void => {
        const choices = choicesOf(group);
        const open = (reference: TimeReference): void => { pinTimeReference({ path: reference.path, key: reference.key }); void openTimeReference(view.plugin, reference, group); };
        if (choices.length === 1) { popover.hide(); open(choices[0]); }
        // A group's references, to choose one: the same popover, with each reference a button.
        else showPopover(group, open);
    };
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'click', (event: Event) => {
        const group = groupOf(event.target);
        if (!group) { hoverTimeReference(null); pinTimeReference(null); popover.hide(); return; }
        event.stopPropagation(); activate(group);
    });
    view.renderScope.registerDomEvent(doc as unknown as HTMLElement, 'pointerdown', (event: Event) => {
        if (popover.pinned && !popover.contains(event.target) && !groupOf(event.target)) { popover.hide(); hoverTimeReference(null); }
    });
    view.renderScope.registerDomEvent(doc as unknown as HTMLElement, 'keydown', (event: Event) => {
        if ((event as KeyboardEvent).key === 'Escape' && popover.pinned) { popover.dismiss(); hoverTimeReference(null); }
    });
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'wheel', () => popover.hide());
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'focusin', (event: Event) => {
        const group = groupOf(event.target);
        const selection = group ? selectionFor(group) : null;
        if (selection) hoverTimeReference(selection);
        if (group && !popover.pinned && !popover.returningFocus) showPopover(group);
    });
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'focusout', (event: Event) => {
        if (!groupOf(event.target)) return;
        hoverTimeReference(null);
        if (!popover.pinned) popover.hide();
    });
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'keydown', (event: Event) => {
        const key = (event as KeyboardEvent).key;
        const group = groupOf(event.target);
        if (group && (key === 'Enter' || key === ' ')) { event.preventDefault(); event.stopPropagation(); activate(group); }
    });
}
