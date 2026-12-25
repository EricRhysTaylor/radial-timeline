/** What "nothing overlaps and nothing falls off" means, in the browser's own measurements. */

export interface Control { el: Element; name: string }
/** `panel` is the folded panel a problem was seen in, so a picture can open it again. */
export interface Problem { what: string; where?: string; width?: number; panel?: string }

/** Browsers place edges on fractions of a point; less than this is not an overlap anyone could see. */
const SLACK = 0.75;

const CONTROLS = 'button, select, input, textarea, a[href], [role="button"], .ert-timeline-book__icon';
/** Pop-ups hang over the bar on purpose, and are measured where they open. */
const POPUPS = '.ert-timeline-legend, .ert-timeline-search-panel';

const drawn = (el: Element) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });

/** Drawn, and with a size: the browser calls a control visible even when it is squeezed to nothing. */
export function shown(el: Element): boolean {
    const { width, height } = el.getBoundingClientRect();
    return drawn(el) && width > 0 && height > 0;
}

/** What the author must be able to reach and cannot: gone, hidden, or squeezed to nothing. */
export function missing(controls: Control[], mustShow: Array<[string, string]>): Problem[] {
    return mustShow
        .filter(([, selector]) => !controls.some(({ el }) => el.matches(selector) && shown(el)))
        .map(([control]) => ({ what: `${control} is not shown` }));
}

/** Every control the author can see inside a region, whatever it is and whoever added it. */
export function visibleControls(region: Element, scrolls = false): Control[] {
    return Array.from(region.querySelectorAll(CONTROLS))
        .filter(el => !el.closest(POPUPS))
        .filter(drawn)
        .filter(el => el.getBoundingClientRect().width > 0 || !scrolls)
        .map(el => ({ el, name: nameOf(el) }));
}

function nameOf(el: Element): string {
    const labelledBy = el.getAttribute('aria-labelledby');
    const label = (labelledBy && document.getElementById(labelledBy)?.textContent) || el.getAttribute('aria-label');
    const kind = Array.from(el.classList).find(name => name.startsWith('ert-')) ?? el.tagName.toLowerCase();
    const words = (label || el.textContent || '').trim().slice(0, 48);
    return words ? `"${words}" (${kind})` : kind;
}

const SEARCH_ICON = '.ert-timeline-search__button';
const SEARCH_FIELD = '.ert-timeline-search__input';

/** The icon sits inside the search field by design: it may cover the field, and must not leave it. */
export function searchIconOutsideField(controls: Control[]): Problem[] {
    const icon = controls.find(({ el }) => el.matches(SEARCH_ICON));
    const field = controls.find(({ el }) => el.matches(SEARCH_FIELD));
    return icon && field ? outside([icon], field.el, 'the search field') : [];
}
const isSearchPair = (a: Element, b: Element) => [[a, b], [b, a]].some(([icon, field]) => icon.matches(SEARCH_ICON) && field.matches(SEARCH_FIELD));

function beyond(inner: DOMRect, outer: DOMRect, sidesOnly = false): string[] {
    const past: Array<[string, number]> = [
        ['left', outer.left - inner.left], ['right', inner.right - outer.right],
        ...(sidesOnly ? [] : [['top', outer.top - inner.top], ['bottom', inner.bottom - outer.bottom]] as Array<[string, number]>),
    ];
    return past.filter(([, by]) => by > SLACK).map(([side, by]) => `${by.toFixed(1)} past the ${side}`);
}

/** Controls that stick out of their region. */
export function outside(controls: Control[], region: Element, regionName: string, edges: 'all' | 'sides' = 'all'): Problem[] {
    const outer = region.getBoundingClientRect();
    return controls.flatMap(({ el, name }) => {
        const past = beyond(el.getBoundingClientRect(), outer, edges === 'sides');
        return past.length ? [{ what: `${name} leaves ${regionName}: ${past.join(', ')}` }] : [];
    });
}

/** Pairs of controls that cover each other. */
export function overlaps(controls: Control[]): Problem[] {
    const boxes = controls.map(control => ({ ...control, box: control.el.getBoundingClientRect() }));
    const found: Problem[] = [];
    boxes.forEach((a, index) => {
        for (const b of boxes.slice(index + 1)) {
            const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
            const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
            if (across <= SLACK || down <= SLACK) continue;
            if (a.el.contains(b.el) || b.el.contains(a.el) || isSearchPair(a.el, b.el)) continue;
            found.push({ what: `${a.name} and ${b.name} overlap by ${across.toFixed(1)} × ${down.toFixed(1)}` });
        }
    });
    return found;
}
