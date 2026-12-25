import { watchGossamerDensity } from '../interactions/GossamerDensity';
import { TFile } from 'obsidian';
import { openFromWheel } from '../../timetable/readingPane';
import { buildSearchHighlight } from '../../services/searchHighlight';
import { RadialTimelineView } from '../TimeLineView';
import { clearOnTapAway, firstTapShowsScene, isTouch } from '../interactions/touchTap';

export function setupGossamerMode(view: RadialTimelineView, svg: SVGSVGElement): void {
    if (svg.ownerDocument.defaultView) view.renderScope.register(watchGossamerDensity(svg));
    let currentGroup: Element | null = null;

    // A score and its beat slice share the same marks. Only historical runs draw dots.
    const showBeatMarks = (beat: string, active: boolean) => {
        const key = `[data-beat="${CSS.escape(beat)}"]`;
        svg.querySelector('.rt-gossamer-spoke' + key)?.classList.toggle('rt-gossamer-spoke-hover', active);
        for (const marker of ['.rt-gossamer-beat-outline', '.rt-gossamer-ideal-range', '.rt-gossamer-score-text']) {
            svg.querySelector(marker + key)?.classList.toggle('rt-hover', active);
        }
        svg.querySelectorAll(':is(.rt-gossamer-range-segment, .rt-gossamer-dot-historical)' + key)
            .forEach(mark => mark.classList.toggle('rt-hover', active));
        svg.querySelectorAll('.rt-gossamer-range-value' + key)
            .forEach(value => value.classList.toggle('ert-hidden', active));
    };

    const showSliceMarks = (group: Element, active: boolean) => {
        const path = group.getAttribute('data-path');
        if (!path) return;
        const score = svg.querySelector(`.rt-gossamer-score-text[data-path="${CSS.escape(path)}"]`);
        score?.classList.toggle('rt-hover', active);
        // Unscored beats still have a title, spoke and outline.
        const beat = score?.getAttribute('data-beat') || group.querySelector('.rt-storybeat-title')?.textContent?.trim();
        if (!beat) return;
        showBeatMarks(beat, active);
        group.classList.toggle('rt-gossamer-hover', active);
    };

    const beatSliceEnter = (group: Element, e: Event) => {
        if (group === currentGroup) return;
        // A finger goes from beat to beat with no pointerout between, so the last beat's marks come down here.
        if (currentGroup) showSliceMarks(currentGroup, false);
        currentGroup = group;
        svg.classList.add('scene-hover', 'gossamer-hover');
        view.sceneDetails.hover(group, e as MouseEvent);
        showSliceMarks(group, true);
    };

    const beatSliceOver = (e: PointerEvent) => {
        const group = (e.target as Element).closest('.rt-scene-group[data-item-type="Beat"]');
        if (group) beatSliceEnter(group, e);
    };

    const beatSliceOut = (e: PointerEvent) => {
        if (!currentGroup) return;
        // A lifted finger leaves the beat's details up to read; a tap elsewhere puts them away.
        if (isTouch(e)) return;
        const to = e.relatedTarget as Element | null;
        if (to && (currentGroup.contains(to) || to.closest('.rt-gossamer-score-text'))) return;
        svg.classList.remove('scene-hover', 'gossamer-hover');
        view.sceneDetails.leave();
        showSliceMarks(currentGroup, false);
        currentGroup = null;
    };

    const scoreOver = (e: PointerEvent) => {
        const score = (e.target as Element).closest('.rt-gossamer-score-text');
        if (!score) return;
        const path = score.getAttribute('data-path');
        const group = path ? svg.querySelector(`.rt-scene-group[data-path="${CSS.escape(path)}"]`) : null;
        // From one score to the next with a finger there is no pointerout, as between beats.
        if (currentGroup && currentGroup !== group) {
            showSliceMarks(currentGroup, false);
            currentGroup = null;
        }
        score.classList.add('rt-hover');
        if (!path) return;
        svg.classList.add('scene-hover', 'gossamer-hover');
        if (group) {
            currentGroup = group;
            group.classList.add('rt-gossamer-hover');
            view.sceneDetails.hover(group, e);
        }
        const beat = score.getAttribute('data-beat');
        if (beat) showBeatMarks(beat, true);
    };

    const clearBeatHover = () => {
        svg.classList.remove('scene-hover', 'gossamer-hover');
        view.sceneDetails.leave();
        currentGroup?.classList.remove('rt-gossamer-hover');
        currentGroup = null;

        svg.querySelectorAll('.rt-gossamer-spoke-hover').forEach(el => el.classList.remove('rt-gossamer-spoke-hover'));
        svg.querySelectorAll(':is(.rt-gossamer-score-text, .rt-gossamer-beat-outline, .rt-gossamer-range-segment, .rt-gossamer-ideal-range, .rt-gossamer-dot-historical).rt-hover')
            .forEach(el => el.classList.remove('rt-hover'));
        svg.querySelectorAll('.rt-gossamer-range-value.ert-hidden').forEach(el => el.classList.remove('ert-hidden'));
    };

    const scoreOut = (e: PointerEvent) => {
        if (isTouch(e)) return;
        const to = e.relatedTarget as Element | null;
        if (to?.closest('.rt-scene-group[data-item-type="Beat"], .rt-gossamer-score-text')) return;
        clearBeatHover();
    };

    // A finger tap away from the beats and scores puts the details away.
    clearOnTapAway(view.renderScope, svg,
        target => target.closest('.rt-scene-group[data-item-type="Beat"], .rt-gossamer-score-text') !== null, clearBeatHover);

    // 3. Click handlers
    const beatSliceClick = async (e: MouseEvent) => {
        const g = (e.target as Element).closest('.rt-scene-group[data-item-type="Beat"]');
        if (!g) return;

        e.stopPropagation();
        // A first finger tap shows the beat's details; the second opens its note.
        if (firstTapShowsScene(svg, g, e)) return;

        const encodedPath = g.getAttribute('data-path');
        if (!encodedPath) return;
        
        const filePath = decodeURIComponent(encodedPath);
        const file = view.plugin.app.vault.getAbstractFileByPath(filePath);
        if (file instanceof TFile) {
            const highlight = await buildSearchHighlight(view.plugin.app, file, view.plugin.searchState);
            await openFromWheel(view.plugin.app, file, svg, highlight, e);
        }
    };

    const scoreClick = async (e: MouseEvent) => {
        const score = (e.target as Element).closest('.rt-gossamer-score-text');
        if (!score) return;
        
        e.stopPropagation();
        
        const encodedPath = score.getAttribute('data-path');
        if (!encodedPath) return;
        // A score stands for its beat: a first finger tap on either shows the details, the second opens the note.
        const beatGroup = svg.querySelector(`.rt-scene-group[data-path="${CSS.escape(encodedPath)}"]`) ?? score; // SAFE: a score with no beat slice is its own tap target
        if (firstTapShowsScene(svg, beatGroup, e)) return;

        const path = decodeURIComponent(encodedPath);
        const file = view.plugin.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
            const highlight = await buildSearchHighlight(view.plugin.app, file, view.plugin.searchState);
            await openFromWheel(view.plugin.app, file, svg, highlight, e);
        }
    };

    // 4. Background click to exit Gossamer mode
    const backgroundClick = (e: MouseEvent) => {
        const target = e.target as Element;
        
        if (target.closest('.rt-gossamer-score-text') ||
            target.closest('.rt-scene-group[data-item-type="Beat"]') ||
            target.closest('.ert-placeholder-ring')) {
            return;
        }
        
        void import('../../GossamerCommands').then(({ toggleGossamerMode }) => {
            void toggleGossamerMode(view.plugin);
        });
    };

    // Register via view (so cleanup works consistently)
    // Void wrappers keep a single listener reference for both add and removal.
    const beatSliceClickListener = (e: MouseEvent) => { void beatSliceClick(e); };
    const scoreClickListener = (e: MouseEvent) => { void scoreClick(e); };
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'click', beatSliceClickListener);
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'click', scoreClickListener);
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'click', backgroundClick);
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', beatSliceOver);
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', beatSliceOut);
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerover', scoreOver);
    view.renderScope.registerDomEvent(svg as unknown as HTMLElement, 'pointerout', scoreOut);

    // Track for manual cleanup when switching modes
    view.registerGossamerHandler('pointerover::svg', beatSliceOver);
    view.registerGossamerHandler('pointerout::svg', beatSliceOut);
    view.registerGossamerHandler('pointerover::score::svg', scoreOver);
    view.registerGossamerHandler('pointerout::score::svg', scoreOut);
    view.registerGossamerHandler('click::beat::svg', beatSliceClickListener);
    view.registerGossamerHandler('click::score::svg', scoreClickListener);
    view.registerGossamerHandler('click::bg::svg', backgroundClick);

    // Direct beat-group handlers for reliability
    const beatGroups = svg.querySelectorAll('.rt-scene-group[data-item-type="Beat"]');
    beatGroups.forEach((el) => {
        view.renderScope.registerDomEvent(el as HTMLElement, 'pointerenter', (ev) => beatSliceEnter(el, ev));
        view.renderScope.registerDomEvent(el as HTMLElement, 'pointerleave', (ev) => beatSliceOut(ev as PointerEvent));
        view.renderScope.registerDomEvent(el as HTMLElement, 'click', (ev) => beatSliceClick(ev as MouseEvent));
    });
}
