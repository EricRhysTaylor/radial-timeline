import { sceneArcPath } from '../../renderer/components/SceneArcs';
import { wheelIndex } from '../../renderer/dom/SceneDOMIndex';

type Side = 'left' | 'right' | 'pinned' | undefined;
const TURN = 2 * Math.PI;
let clipNumber = 0;

/**
 * On a dense wheel the thousands of muted wedges form one solid
 * annulus. Paint it once, leaving holes over the lit paths. The real wedges
 * continue to own pointer hits, title geometry, drag handles and dates.
 */
export class SceneHoverShade {
    static create(svg: SVGSVGElement): SceneHoverShade | undefined {
        const mode = svg.getAttribute('data-mode');
        const calendar = mode === 'chronologue';
        if (!calendar && mode !== 'narrative' && mode !== 'progress') return;
        if (!svg.getAttribute('data-ert-density') || svg.hasAttribute('data-runtime-view')) return;
        if (mode !== 'progress' && svg.getAttribute('data-ert-density') !== 'overview') return;
        // Progress measures each subplot independently. Compact and overview
        // both hide resting titles. A full-size section still needs cell shading.
        if (svg.querySelector('.rt-backdrop-ring, .rt-backdrop-micro-rings, .rt-void-cell, .ert-placeholder-ring-outline, ' +
            '.rt-scene-group:not([data-ert-detail]), .rt-scene-group[data-aligned="true"]')) return;
        if (calendar && svg.querySelector('.rt-scene-group[data-ert-detail="compact"]')) return;
        // Leave the act spokes and chapter markers above the shade.
        const markers = svg.querySelector(calendar ? '#timeline-scene-layer > .ert-reference-markers' : '#timeline-scene-layer > .subplot-labels-fixed');
        const root = svg.querySelector('#timeline-root');
        if (!markers || !root) return;
        let inner = Infinity, outer = 0;
        for (const { group } of wheelIndex(svg).byId.values()) {
            inner = Math.min(inner, Number(group.getAttribute('data-inner-r')));
            outer = Math.max(outer, Number(group.getAttribute('data-outer-r')));
        }
        if (!(inner > 0 && outer > inner)) return;
        return new SceneHoverShade(svg, markers, root, inner, outer, calendar);
    }

    private readonly layer: SVGGElement;
    private readonly base: SVGPathElement;
    private readonly dim: SVGPathElement;
    private readonly rim?: SVGPathElement;
    private readonly lens = new Set<Element>();
    private readonly half: SVGRectElement;
    private readonly band: string;
    private readonly decorations: NodeListOf<Element>;
    private readonly spokes: NodeListOf<Element>;
    private readonly regularBadges: Element[];
    private badges: Element[] = [];
    private readonly obscured = new Set<Element>();
    private readonly lanes: Element | null;
    private readonly hasDetailedMarks: boolean;
    private readonly marks: Element | null;
    private warnings: Element[] = [];
    private readonly titles = new Map<string, Element>();
    private readonly selected = new Set<Element>();
    private active = false;
    private side: Side;

    private constructor(private readonly svg: SVGSVGElement, markers: Element, root: Element, inner: number, private readonly outer: number, private readonly calendar: boolean) {
        const doc = svg.ownerDocument.win;
        for (const title of svg.querySelectorAll('.rt-scene-title-use[data-scene-id]')) {
            this.titles.set(title.getAttribute('data-scene-id') ?? '', title);
        }
        svg.classList.add('ert-shaded-wheel');
        // Cover the antialiased edge of the original coloured wedges.
        this.band = sceneArcPath(inner, outer + 1, 0, TURN);
        const layer = doc.createSvg('g', { attr: { 'pointer-events': 'none', 'aria-hidden': 'true', 'fill-rule': 'evenodd' } });
        const id = 'ert-scene-half-' + ++clipNumber;
        const clip = layer.appendChild(doc.createSvg('clipPath', { attr: { id } }));
        this.half = clip.appendChild(doc.createSvg('rect', { attr: { y: -outer, width: outer, height: outer * 2 } }));
        this.base = layer.appendChild(doc.createSvg('path', { attr: { fill: 'var(--background-secondary)' } }));
        this.dim = layer.appendChild(doc.createSvg('path', { attr: {
            fill: 'var(--background-primary)', opacity: 0.87, 'clip-path': 'url(#' + id + ')'
        } }));
        this.layer = layer;
        markers.before(layer);
        // The calendar is drawn above the scenes. Shade its half separately
        // so it stays fixed while the lens redistributes the scene paths.
        if (calendar) {
            this.rim = doc.createSvg('path', { attr: {
                'pointer-events': 'none', 'aria-hidden': 'true', fill: 'var(--background-primary)', opacity: 0.87
            } });
            root.appendChild(this.rim);
        }
        // The label layer can paint through a hole in the shade, obscuring the title.
        this.decorations = svg.querySelectorAll('.ert-density-rail, .rt-subplot-dominance-flags, .rt-subplot-ring-label-text, .ert-lane-runs, .ert-character-lane-names');
        this.spokes = svg.querySelectorAll('.act-border, .rt-month-spoke-line');
        this.regularBadges = Array.from(svg.querySelectorAll('.rt-number-square:not(.ert-number-thinned)')).flatMap(
            el => el.parentElement ? [el.parentElement] : []);
        this.lanes = svg.querySelector('.ert-character-lanes');
        this.hasDetailedMarks = !!this.lanes && !!svg.querySelector('.ert-character-lane-mark:not(.ert-lane-detail)');
        this.marks = svg.querySelector('.ert-scene-marks');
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
            this.rim?.setAttribute('d', sceneArcPath(this.outer, this.outer * 1.12, start, start + Math.PI));
        } else {
            this.rim?.removeAttribute('d');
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
        // The key mounts beside the SVG. Only touch the panel, keeping scene styles stable.
        const key = this.svg.parentElement?.querySelector('.ert-timeline-subplot-key');
        if (on) key?.setAttribute('data-ert-key-muted', 'true');
        else key?.removeAttribute('data-ert-key-muted');
        this.decorations.forEach(el => el.classList.toggle('ert-hover-hidden', on));
        this.spokes.forEach(el => el.classList.toggle('ert-hover-spoke', on));
        // Muted marks and their track use the same ink. On a fully simplified
        // wheel let the track show through the transparent targets instead of
        // restyling thousands of paths. The key exposes the individual marks.
        this.lanes?.classList.toggle('ert-hover-tracks', on);
        this.lanes?.classList.toggle('ert-hover-lanes', on && (this.hasDetailedMarks || this.svg.classList.contains('ert-show-lane-names')));
        this.marks?.classList.toggle('ert-hover-marks', on);
        if (on) {
            // Status edits, open notes and search results can change between visits.
            this.warnings = Array.from(this.marks?.querySelectorAll('.ert-mark-missing-when') ?? []);
            const extra = this.svg.querySelectorAll('.rt-number-square.ert-number-thinned:is(.rt-scene-is-open, .rt-search-result)');
            this.badges = [...this.regularBadges];
            for (const el of extra) if (el.parentElement) this.badges.push(el.parentElement);
        }
        for (const badge of this.badges) badge.classList.toggle('ert-hover-badge', on);
        this.updateBadges();
    }

    // The leading number sits on the edge of the expanded window. A
    // resting badge just outside it can still overlap, even across a spoke.
    // Compare SVG coordinates, without forcing a browser layout.
    clearBadgeOverlap() {
        for (const badge of this.obscured) badge.classList.remove('ert-hover-hidden');
        this.obscured.clear();
    }

    reserveBadgeSpace(first: Element, angle: number, radius: number) {
        if (first.getAttribute('data-outer-ring') !== 'true') return;
        this.clearBadgeOverlap();
        const rect = first.firstElementChild;
        if (!rect) return;
        const x = radius * Math.cos(angle), y = radius * Math.sin(angle);
        const width = Number(rect.getAttribute('width')), height = Number(rect.getAttribute('height'));
        for (const badge of this.badges) {
            if (badge.getAttribute('data-outer-ring') !== 'true' || badge.classList.contains('ert-number-in-lens')) continue;
            const at = Number(badge.getAttribute('data-start-angle'));
            const other = badge.firstElementChild;
            if (!other || Math.abs(x - radius * Math.cos(at)) > (width + Number(other.getAttribute('width'))) / 2 + 2 ||
                Math.abs(y - radius * Math.sin(at)) > (height + Number(other.getAttribute('height'))) / 2 + 2) continue;
            badge.classList.add('ert-hover-hidden');
            this.obscured.add(badge);
        }
    }

    title(member: Element) {
        return this.titles.get(member.querySelector('.rt-scene-path')?.id ?? '') ?? null;
    }

    select(group: Element, pinned: boolean) {
        this.clearSelected();
        this.setActive(true);
        const path = group.getAttribute('data-path');
        if (!path) return;
        for (const { arc, numbers, title: inline } of wheelIndex(this.svg).byPath.get(decodeURIComponent(path)) ?? []) {
            const badge = numbers[0]?.parentElement;
            if (badge) {
                badge.classList.add('ert-hover-focus');
                this.selected.add(badge);
            }
            const title = this.calendar ? this.titles.get(arc?.id ?? '') : inline;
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

    // Narrative and Progress draw titles inside the scene groups. Reveal
    // those five cells per ring, muting only the neighbours. Chronologue
    // already paints a separate foreground copy of every title.
    setLensMember(member: Element, visible: boolean) {
        if (this.calendar) return;
        if (visible) this.lens.add(member);
        else if (this.lens.delete(member)) member.classList.remove('ert-hover-neighbor');
    }

    draw(group: Element, pin: string | undefined, anchors: Map<SVGPathElement, SVGPathElement>) {
        // A pointer can resume moving inside the exact same cell after P.
        if (!this.active) this.select(group, !!pin);
        const paths = new Set([decodeURIComponent(group.getAttribute('data-path') ?? '')]);
        if (pin) paths.add(pin);
        const openings = new Set<Element>();
        for (const path of paths) {
            for (const { arc } of wheelIndex(this.svg).byPath.get(path) ?? []) {
                if (arc) openings.add(arc);
            }
        }
        for (const member of this.lens) {
            const arc = member.querySelector('.rt-scene-path');
            if (!arc) continue;
            member.classList.toggle('ert-hover-neighbor', !openings.has(arc));
            openings.add(arc);
        }
        let d = this.band;
        for (const arc of openings) {
            if (arc.getAttribute('display') === 'none') continue;
            d += ' ' + ((anchors.get(arc as SVGPathElement) ?? arc).getAttribute('d') ?? '');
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

    dispose(): void {
        this.clear();
        this.layer.remove();
        this.rim?.remove();
        this.svg.classList.remove('ert-shaded-wheel');
    }

    clear() {
        this.clearSelected();
        for (const member of this.lens) this.setLensMember(member, false);
        this.clearBadgeOverlap();
        this.setActive(false);
        this.base.removeAttribute('d');
        this.dim.removeAttribute('d');
        this.rim?.removeAttribute('d');
        this.side = undefined;
    }
}
