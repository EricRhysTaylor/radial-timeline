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
    svg.removeAttribute('data-search-active');
    // Gossamer shows beats only: no scene square lights there, in any tab.
    if (!hasSearchHits(search) || svg.getAttribute('data-mode') === 'gossamer') return;

    let lit = 0;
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
        if (numberSquare) { numberSquare.classList.add('rt-search-result'); lit++; }
        if (numberText) numberText.classList.add('rt-search-result');
    });
    // The other squares recede only when a square on this wheel lit up. A
    // match on a beat or backdrop has no square, and a book switch keeps the
    // old book's matches until the new search lands (Eric, 2026-12-17).
    if (lit > 0) svg.setAttribute('data-search-active', 'true');
}
