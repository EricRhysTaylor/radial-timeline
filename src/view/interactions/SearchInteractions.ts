import { hasSearchHits, type TimelineSearchState } from '../../services/searchState';
import { cssEscape } from './dragGeometry';

interface SearchView {
    contentEl: HTMLElement;
    plugin: {
        searchState: TimelineSearchState;
        clearSearch: () => void;
    };
    renderScope: {
        register: (cb: () => void) => void;
        registerDomEvent: (el: HTMLElement, event: string, handler: (ev: Event) => void) => void;
    };
}

export function setupSearchControls(view: SearchView): void {
    const clearSearchBtn = view.contentEl.querySelector('.rt-clear-search-btn');
    if (clearSearchBtn) {
        view.renderScope.registerDomEvent(clearSearchBtn as HTMLElement, 'click', () => {
            view.plugin.clearSearch();
        });
    }
}

export function addHighlightRectangles(view: SearchView): void {
    const search = view.plugin.searchState;
    const svg = view.contentEl.querySelector('.radial-timeline-svg');

    if (!svg) return;
    svg.querySelectorAll('.rt-search-result').forEach(node => node.classList.remove('rt-search-result'));
    // The same mark the renderer draws, kept current without a full redraw.
    if (hasSearchHits(search)) svg.setAttribute('data-search-active', 'true');
    else svg.removeAttribute('data-search-active');
    if (!search.active) return;

    const allSceneGroups = svg.querySelectorAll('.rt-scene-group');
    allSceneGroups.forEach((group) => {
        const pathAttr = group.getAttribute('data-path');
        if (!pathAttr) return;
        if (!search.hits.has(decodeURIComponent(pathAttr))) return;

        const scenePath = group.querySelector('.rt-scene-path');
        const sceneId = scenePath?.id;
        if (!sceneId) return;

        const escapedSceneId = cssEscape(sceneId);
        const numberSquare = svg.querySelector(`.rt-number-square[data-scene-id="${escapedSceneId}"]`);
        const numberText = svg.querySelector(`.rt-number-text[data-scene-id="${escapedSceneId}"]`);
        if (numberSquare) numberSquare.classList.add('rt-search-result');
        if (numberText) numberText.classList.add('rt-search-result');
    });
}
