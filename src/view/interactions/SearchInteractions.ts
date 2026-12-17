import type { TimelineSearchState } from '../../services/searchState';
import { cssEscape } from './dragGeometry';

export function addHighlightRectangles(svg: SVGSVGElement, search: TimelineSearchState): void {
    svg.querySelectorAll('.rt-search-result').forEach(node => node.classList.remove('rt-search-result'));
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
