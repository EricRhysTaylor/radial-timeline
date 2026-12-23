import { hasSearchHits, type TimelineSearchState } from '../../services/searchState';

/** Update only search state. Grades, open files, edits and hover have separate owners. */
export function addHighlightRectangles(svg: SVGSVGElement, search: TimelineSearchState): void {
    // A shared search from another tab must not light scene numbers in Gossamer.
    if (!hasSearchHits(search) || svg.getAttribute('data-mode') === 'gossamer') {
        svg.querySelectorAll('.rt-search-result').forEach(node => node.classList.remove('rt-search-result'));
        svg.removeAttribute('data-search-active');
        return;
    }

    // Each subplot membership has its own path element ID. Number elements live
    // outside the groups, so join by ID in two passes even when every scene hits.
    const hits = new Set<string>();
    svg.querySelectorAll('.rt-scene-group').forEach(group => {
        const path = group.getAttribute('data-path');
        if (!path || !search.hits.has(decodeURIComponent(path))) return;
        const id = group.querySelector('.rt-scene-path')?.id;
        if (id) hits.add(id);
    });

    let lit = false;
    svg.querySelectorAll('.rt-number-square, .rt-number-text').forEach(node => {
        const id = node.getAttribute('data-scene-id');
        const match = !!id && hits.has(id);
        node.classList.toggle('rt-search-result', match);
        if (match && node.classList.contains('rt-number-square')) lit = true;
    });

    // Matches on beats, backdrops or another book must not dim the wheel.
    if (!lit) svg.removeAttribute('data-search-active');
    else if (svg.getAttribute('data-search-active') !== 'true') svg.setAttribute('data-search-active', 'true');
}
