/*
 * Empty rings on the timeline start a subplot.
 *
 * The renderer pads a timeline to three rings with placeholders (see
 * renderer/components/PlaceholderRings). Here each one becomes a control:
 * hover or keyboard focus highlights the ring and shows a plus, a click, tap,
 * Enter or Space opens Create subplot, and a right-click offers the same from
 * a menu. The plus is view chrome added to the live SVG, so an exported image
 * keeps plain rings.
 *
 * A subplot exists only while a scene lists it, so a ring that loses its last
 * scene is drawn again as a placeholder on the next render and passes through
 * here like any other.
 */

import { Menu } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { t } from '../../i18n';
import { ensureActiveBookFolder } from '../../modals/EnsureFirstBookModal';
import { openCreateSubplotDialog } from '../../modals/CreateSubplotModal';
import { getTimelineScope } from '../../utils/books';
import { formatNumber } from '../../utils/svg';
import { setSvgAccessibleName } from '../../utils/tooltip';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The plus's disc, as a share of the ring's width, and its largest radius in timeline units. */
const PLUS_WIDTH_RATIO = 0.3;
const PLUS_MAX_RADIUS = 22;

export interface PlaceholderRingViewAdapter {
    plugin: RadialTimelinePlugin;
    renderScope: {
        registerDomEvent: (el: HTMLElement, event: string, handler: (ev: Event) => void) => void;
    };
}

/** A plus in a disc at the top of the ring (12 o'clock), sized to the ring. */
function appendPlus(ring: SVGGElement): void {
    const innerR = Number(ring.getAttribute('data-inner-r'));
    const outerR = Number(ring.getAttribute('data-outer-r'));
    if (!Number.isFinite(innerR) || !Number.isFinite(outerR) || outerR <= innerR) return;
    const radius = Math.min(PLUS_MAX_RADIUS, (outerR - innerR) * PLUS_WIDTH_RATIO);
    const arm = radius * 0.5;
    const doc = ring.ownerDocument;
    const plus = doc.createElementNS(SVG_NS, 'g');
    plus.classList.add('ert-placeholder-ring-plus');
    plus.setAttribute('transform', `translate(0 ${formatNumber(-(innerR + outerR) / 2)})`);
    const disc = doc.createElementNS(SVG_NS, 'circle');
    disc.setAttribute('r', formatNumber(radius));
    const cross = doc.createElementNS(SVG_NS, 'path');
    cross.setAttribute('d', `M ${formatNumber(-arm)} 0 H ${formatNumber(arm)} M 0 ${formatNumber(-arm)} V ${formatNumber(arm)}`);
    plus.append(disc, cross);
    ring.appendChild(plus);
}

/** True from a ring's click until its dialog is up, so a double-click opens one dialog. */
let opening = false;

/** Create subplot for the active book, asking for the book's folder first if it has none. */
async function createSubplotForBook(plugin: RadialTimelinePlugin): Promise<void> {
    if (opening) return;
    opening = true;
    try {
        if (!await ensureActiveBookFolder(plugin)) return;
        await openCreateSubplotDialog(plugin, { onChanged: () => plugin.refreshTimelineIfNeeded(null, 100) });
    } finally {
        opening = false;
    }
}

/**
 * Make the timeline's placeholder rings open Create subplot. A saga timeline
 * spans books and is left out, as for the subplot drags.
 */
export function setupPlaceholderRingCreation(view: PlaceholderRingViewAdapter, svg: SVGSVGElement): void {
    if (getTimelineScope(view.plugin.settings) === 'saga') return;
    const host = svg.querySelector('.ert-placeholder-rings');
    const rings = host ? Array.from(host.querySelectorAll<SVGGElement>('.ert-placeholder-ring')) : [];
    if (!host || rings.length === 0) return;

    host.removeAttribute('pointer-events');
    host.removeAttribute('aria-hidden');
    host.classList.add('is-interactive');
    const open = (): void => {
        void createSubplotForBook(view.plugin).catch((error: unknown) => {
            console.error('[PlaceholderRing] Could not open Create subplot:', error);
        });
    };
    for (const ring of rings) {
        ring.setAttribute('tabindex', '0');
        ring.setAttribute('role', 'button');
        setSvgAccessibleName(ring, t('ui.createSubplot.emptyRingLabel'));
        appendPlus(ring);
        const target = ring as unknown as HTMLElement;
        view.renderScope.registerDomEvent(target, 'click', (event: Event) => {
            event.stopPropagation();
            open();
        });
        view.renderScope.registerDomEvent(target, 'keydown', (event: Event) => {
            const key = (event as KeyboardEvent).key;
            if (key !== 'Enter' && key !== ' ') return;
            event.preventDefault();
            open();
        });
        view.renderScope.registerDomEvent(target, 'contextmenu', (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            const menu = new Menu();
            menu.addItem(item => {
                item.setIcon('plus');
                item.setTitle(t('ui.createSubplot.menuItem'));
                item.onClick(open);
            });
            menu.showAtMouseEvent(event as MouseEvent);
        });
    }
}
