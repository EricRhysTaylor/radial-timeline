import { sceneArcPath } from '../../renderer/components/SceneArcs';
import { wheelIndex } from '../../renderer/dom/SceneDOMIndex';

type Side = 'left' | 'right' | 'pinned' | undefined;
const TURN = 2 * Math.PI;
let clipNumber = 0;

/**
 * In Chronologue's overview the thousands of muted wedges form one solid
 * annulus. Paint it once, leaving holes over the lit paths. The real wedges
 * continue to own pointer hits, title geometry, drag handles and dates.
 */
export class ChronologueShade {
    static create(svg: SVGSVGElement): ChronologueShade | undefined {
        if (svg.getAttribute('data-mode') !== 'chronologue' || svg.getAttribute('data-ert-density') !== 'overview') return;
        // Separate backdrop bands and incomplete wheels need per-cell shading.
        if (svg.querySelector('.rt-backdrop-ring, .rt-backdrop-micro-rings, .rt-void-cell, .rt-scene-group:not([data-ert-detail="overview"])')) return;
        const markers = svg.querySelector('#timeline-scene-layer > .ert-reference-markers');
        const root = svg.querySelector('#timeline-root');
        if (!markers || !root) return;
        let inner = Infinity, outer = 0;
        for (const { group } of wheelIndex(svg).byId.values()) {
            inner = Math.min(inner, Number(group.getAttribute('data-inner-r')));
            outer = Math.max(outer, Number(group.getAttribute('data-outer-r')));
        }
        if (!(inner > 0 && outer > inner)) return;
        return new ChronologueShade(svg, markers, root, inner, outer);
    }

    private readonly base: SVGPathElement;
    private readonly dim: SVGPathElement;
    private readonly rim: SVGPathElement;
    private readonly half: SVGRectElement;
    private readonly band: string;
    private readonly decorations: NodeListOf<Element>;
    private readonly regularBadges: Element[];
    private badges: Element[] = [];
    private readonly marks: Element | null;
    private readonly warnings: NodeListOf<Element>;
    private readonly titles = new Map<string, Element>();
    private readonly selected = new Set<Element>();
    private active = false;
    private side: Side;

    private constructor(private readonly svg: SVGSVGElement, markers: Element, root: Element, inner: number, private readonly outer: number) {
        const doc = svg.ownerDocument.win;
        for (const title of svg.querySelectorAll('.rt-scene-title-use[data-scene-id]')) {
            this.titles.set(title.getAttribute('data-scene-id') ?? '', title);
        }
        this.band = sceneArcPath(inner, outer, 0, TURN);
        const layer = doc.createSvg('g', { attr: { 'pointer-events': 'none', 'aria-hidden': 'true', 'fill-rule': 'evenodd' } });
        const id = 'ert-chrono-half-' + ++clipNumber;
        const clip = layer.appendChild(doc.createSvg('clipPath', { attr: { id } }));
        this.half = clip.appendChild(doc.createSvg('rect', { attr: { y: -outer, width: outer, height: outer * 2 } }));
        this.base = layer.appendChild(doc.createSvg('path', { attr: { fill: 'var(--background-secondary)' } }));
        this.dim = layer.appendChild(doc.createSvg('path', { attr: {
            fill: 'var(--background-primary)', opacity: 0.87, 'clip-path': 'url(#' + id + ')'
        } }));
        markers.before(layer);
        // The calendar is drawn above the scenes. Shade its half separately
        // so it stays fixed while the lens redistributes the scene paths.
        this.rim = doc.createSvg('path', { attr: {
            'pointer-events': 'none', 'aria-hidden': 'true', fill: 'var(--background-primary)', opacity: 0.87
        } });
        root.appendChild(this.rim);
        // The label layer can paint through a hole in the shade, obscuring the title.
        this.decorations = svg.querySelectorAll('.ert-density-rail, .rt-subplot-dominance-flags, .rt-subplot-ring-label-text');
        this.regularBadges = Array.from(svg.querySelectorAll('.rt-number-square:not(.ert-number-thinned)')).flatMap(
            el => el.parentElement ? [el.parentElement] : []);
        this.marks = svg.querySelector('.ert-scene-marks');
        this.warnings = svg.querySelectorAll('.ert-mark-missing-when');
    }

    preview(side: Side) {
        if (this.side === side) return;
        this.side = side;
        if (side === 'right' || side === 'left') {
            const start = side === 'right' ? -Math.PI / 2 : Math.PI / 2;
            this.half.setAttribute('x', String(side === 'right' ? 0 : -this.outer));
            // Unpinning can restore the selection before the panel picks a side.
            const painted = this.base.getAttribute('d');
            if (painted) this.dim.setAttribute('d', painted);
            this.rim.setAttribute('d', sceneArcPath(this.outer, this.outer * 1.12, start, start + Math.PI));
        } else {
            this.rim.removeAttribute('d');
            this.dim.removeAttribute('d');
        }
        if (this.active) this.updateBadges();
    }

    private updateBadges() {
        for (const el of [...this.badges, ...this.warnings]) {
            el.classList.toggle('ert-preview-muted', this.active && el.getAttribute('data-ert-preview-side') === this.side);
        }
    }

    private setActive(on: boolean) {
        if (on === this.active) return;
        this.active = on;
        this.decorations.forEach(el => el.classList.toggle('ert-hover-hidden', on));
        this.marks?.classList.toggle('ert-hover-marks', on);
        if (on) {
            // Open notes and search results can change between visits.
            const extra = this.svg.querySelectorAll('.rt-number-square.ert-number-thinned:is(.rt-scene-is-open, .rt-search-result)');
            this.badges = [...this.regularBadges];
            for (const el of extra) if (el.parentElement) this.badges.push(el.parentElement);
        }
        for (const badge of this.badges) badge.classList.toggle('ert-hover-badge', on);
        this.updateBadges();
    }

    title(member: Element) {
        return this.titles.get(member.querySelector('.rt-scene-path')?.id ?? '') ?? null;
    }

    select(group: Element, pinned: boolean) {
        this.clearSelected();
        this.setActive(true);
        const path = group.getAttribute('data-path');
        if (!path) return;
        for (const { arc, numbers } of wheelIndex(this.svg).byPath.get(decodeURIComponent(path)) ?? []) {
            const badge = numbers[0]?.parentElement;
            if (badge) {
                badge.classList.add('ert-hover-focus');
                this.selected.add(badge);
            }
            const title = this.titles.get(arc?.id ?? '');
            title?.classList.add('ert-hover-title');
            if (pinned) title?.classList.add('ert-hover-bold');
            for (const el of [arc, ...numbers, title]) {
                if (!el) continue;
                el.classList.remove('rt-non-selected');
                el.classList.add('rt-selected');
                this.selected.add(el);
            }
        }
    }

    draw(group: Element, pin: string | undefined, anchors: Map<SVGPathElement, SVGPathElement>) {
        // A pointer can resume moving inside the exact same cell after P.
        if (!this.active) this.select(group, !!pin);
        const paths = new Set([decodeURIComponent(group.getAttribute('data-path') ?? '')]);
        if (pin) paths.add(pin);
        let d = this.band;
        for (const path of paths) {
            for (const { arc } of wheelIndex(this.svg).byPath.get(path) ?? []) {
                if (!arc || arc.getAttribute('display') === 'none') continue;
                d += ' ' + ((anchors.get(arc as SVGPathElement) ?? arc).getAttribute('d') ?? '');
            }
        }
        this.base.setAttribute('d', d);
        if (this.side === 'left' || this.side === 'right') this.dim.setAttribute('d', d);
    }

    private clearSelected() {
        for (const el of this.selected) {
            el.classList.remove('rt-selected', 'rt-non-selected', 'ert-hover-title', 'ert-hover-bold', 'ert-hover-focus');
        }
        this.selected.clear();
    }

    clear() {
        this.clearSelected();
        this.setActive(false);
        this.base.removeAttribute('d');
        this.dim.removeAttribute('d');
        this.rim.removeAttribute('d');
        this.side = undefined;
    }
}
