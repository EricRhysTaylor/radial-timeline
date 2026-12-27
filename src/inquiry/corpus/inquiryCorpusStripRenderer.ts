import type { SceneInclusion } from '../../types/settings';
import { t } from '../../i18n';
import { addTooltipData } from '../../utils/tooltip';
import { pagerSize } from '../inquiryPaneLayout';
import { createInquiryPager, updateInquiryPager, type InquiryPager } from '../dom/inquiryPager';
import {
    CC_HEADER_ICON_GAP,
    CC_HEADER_ICON_OFFSET,
    CC_HEADER_ICON_SIZE,
    CC_PAGE_BASE_SIZE
} from '../constants/inquiryLayout';
import type { InquiryPaneLayout } from '../inquiryPaneLayout';
import { createSvgElement, createSvgGroup, createSvgText } from '../minimap/svgUtils';
import type {
    CorpusCcEntry,
    CorpusCcGroup,
    CorpusCcHeader,
    CorpusCcSlot
} from '../types/inquiryViewTypes';
import { buildCorpusStripLayout, findCorpusStripPage } from './inquiryCorpusStripLayout';
import {
    CORPUS_PAGE_ASPECT,
    createCorpusPageGlyph,
    setCorpusPageLowSubstance,
    sizeCorpusPageGlyph
} from './inquiryCorpusPageGlyph';

export type InquiryCorpusStripRefs = {
    ccGroup?: SVGGElement;
    ccLabelGroup?: SVGGElement;
    ccLabelHit?: SVGRectElement;
    ccLabel?: SVGTextElement;
    ccCorpusLabel?: SVGTextElement;
    ccCorpusUnderline?: SVGLineElement;
    ccLegendTrigger?: SVGGElement;
    ccLegendPanel?: SVGGElement;
    ccLabelHint?: SVGGElement;
    ccLabelHintIcon?: SVGUseElement;
    ccPager?: InquiryPager;
    ccClassLabels: CorpusCcHeader[];
    ccCells?: SVGGElement;
    ccSlots: CorpusCcSlot[];
};

export type InquiryCorpusStripRenderResult = InquiryCorpusStripRefs & {
    visibleEntries: CorpusCcEntry[];
    page: number;
};

type InquiryCorpusStripModeMeta = {
    isActive: boolean;
};

// ── Legend panel builder ────────────────────────────────────────────

const LEGEND_PANEL_MIN_WIDTH = 324;
const LEGEND_PANEL_PADDING = 14;
const LEGEND_BORDER_INSET = 2;
const LEGEND_TOP = 14;
const LEGEND_SMALLEST_TEXT = 12;
const LEGEND_KEY_GAP = 5;
const LEGEND_PANE_MARGIN = 10;
const HEADING_LINE_GAP = 28;

function fitCorpusLegendWidth(panel: SVGGElement): void {
    const bg = panel.querySelector<SVGRectElement>('.ert-inquiry-cc-legend-bg');
    const border = panel.querySelector<SVGRectElement>('.ert-inquiry-cc-legend-border');
    if (!bg || !border) return;
    let textRight = 0;
    panel.querySelectorAll<SVGTextElement>('.ert-inquiry-cc-legend-label, .ert-inquiry-cc-legend-section-title').forEach(label => {
        const bounds = label.getBBox();
        textRight = Math.max(textRight, bounds.x + bounds.width);
    });
    const width = Math.max(LEGEND_PANEL_MIN_WIDTH, Math.ceil(textRight + LEGEND_PANEL_PADDING));
    bg.setAttribute('width', String(width));
    border.setAttribute('width', String(width - LEGEND_BORDER_INSET * 2));
}

type LegendAnchor = { x: number; y: number; pane: InquiryPaneLayout };
const legendAnchors = new WeakMap<SVGGElement, LegendAnchor>();

/** Beside its key, enlarged so its smallest text stays readable, and always inside the pane. */
function placeCorpusLegend(panel: SVGGElement): void {
    const bg = panel.querySelector<SVGRectElement>('.ert-inquiry-cc-legend-bg');
    const anchor = legendAnchors.get(panel);
    if (!bg || !anchor) return;
    const { viewBox, textFloor } = anchor.pane;
    const width = bg.width.baseVal.value;
    const height = bg.height.baseVal.value;
    const scale = Math.min(
        Math.max(1, textFloor / LEGEND_SMALLEST_TEXT),
        (viewBox.width - 2 * LEGEND_PANE_MARGIN) / width,
        (viewBox.height - 2 * LEGEND_PANE_MARGIN) / height
    );
    const x = Math.max(viewBox.x + LEGEND_PANE_MARGIN, anchor.x - LEGEND_KEY_GAP - width * scale);
    const y = Math.max(
        viewBox.y + LEGEND_PANE_MARGIN,
        Math.min(anchor.y, viewBox.y + viewBox.height - LEGEND_PANE_MARGIN - height * scale)
    );
    panel.setAttribute('transform', `translate(${Math.round(x)} ${Math.round(y - LEGEND_TOP * scale)}) scale(${scale.toFixed(3)})`);
}

type LegendRow = {
    label: string;
    buildIcon: (group: SVGGElement, cx: number, cy: number, size: number) => void;
};

function buildCorpusLegendPanel(
    panel: SVGGElement,
    createIconUse: (iconName: string, x: number, y: number, size: number) => SVGUseElement
): void {
    // All sizes in SVG viewbox units (1600-unit space).
    // At ~600px container width, 1 SVG unit ≈ 0.375 real px.
    const rowHeight = 32;
    const iconColX = 24;
    const labelColX = 48;
    // Legend pages are corpus pages at the base cell size, styled by the same state classes.
    const legendPageW = CC_PAGE_BASE_SIZE;
    const legendPageH = Math.round(legendPageW * CORPUS_PAGE_ASPECT);
    const buildLegendPage = (g: SVGGElement, cx: number, cy: number, stateClasses: string, lowSubstance = false): void => {
        const pageGroup = createSvgGroup(g, `ert-inquiry-cc-page ${stateClasses}`, cx - legendPageW / 2, cy - legendPageH / 2);
        const page = createCorpusPageGlyph(pageGroup);
        sizeCorpusPageGlyph(page, legendPageW);
        setCorpusPageLowSubstance(page, lowSubstance);
    };
    const padding = LEGEND_PANEL_PADDING;
    const questionR = 9;
    const questionZone = 'var(--ert-inquiry-zone-setup)';
    const questionMutedStroke = `color-mix(in srgb, ${questionZone} 30%, transparent)`;
    const questionMutedText = `color-mix(in srgb, ${questionZone} 35%, transparent)`;

    const clickIconSize = 22;
    const buildQuestionDot = (
        g: SVGGElement,
        cx: number,
        cy: number,
        options: {
            label: string;
            stroke: string;
            text: string;
            dasharray?: string;
        }
    ): void => {
        const circle = createSvgElement('circle');
        circle.setAttribute('cx', String(cx));
        circle.setAttribute('cy', String(cy));
        circle.setAttribute('r', String(questionR));
        circle.classList.add('ert-inquiry-cc-legend-question-ring');
        circle.style.stroke = options.stroke;
        if (options.dasharray) {
            circle.style.strokeDasharray = options.dasharray;
        }
        g.appendChild(circle);

        const text = createSvgElement('text');
        text.setAttribute('x', String(cx));
        text.setAttribute('y', String(cy));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('dominant-baseline', 'central');
        text.setAttribute('alignment-baseline', 'central');
        text.setAttribute('font-size', '12');
        text.style.fill = options.text;
        text.classList.add('ert-inquiry-cc-legend-row-label');
        text.textContent = options.label;
        g.appendChild(text);
    };

    const sections: { title: string; rows: LegendRow[] }[] = [
        {
            title: t('inquiry.corpus.legendClickKeysTitle'),
            rows: [
                {
                    label: t('inquiry.corpus.legendClickCycle'),
                    buildIcon: (g, cx, cy) => {
                        const icon = createIconUse('mouse-pointer-click', cx - clickIconSize / 2, cy - clickIconSize / 2, clickIconSize);
                        icon.classList.add('ert-inquiry-cc-legend-click-icon');
                        g.appendChild(icon);
                    }
                },
                {
                    label: t('inquiry.corpus.legendShiftClickToggle'),
                    buildIcon: (g, cx, cy) => {
                        const icon = createIconUse('arrow-big-up-dash', cx - clickIconSize / 2, cy - clickIconSize / 2, clickIconSize);
                        icon.classList.add('ert-inquiry-cc-legend-click-icon');
                        g.appendChild(icon);
                    }
                },
                {
                    label: t('inquiry.corpus.legendRightClickMenu'),
                    buildIcon: (g, cx, cy) => {
                        const mouseW = clickIconSize * 0.5;
                        const mouseH = clickIconSize * 0.72;
                        const mouseX = cx - mouseW / 2;
                        const mouseY = cy - mouseH / 2;
                        const radius = Math.max(2, clickIconSize * 0.14);

                        const body = createSvgElement('rect');
                        body.setAttribute('x', String(mouseX));
                        body.setAttribute('y', String(mouseY));
                        body.setAttribute('width', String(mouseW));
                        body.setAttribute('height', String(mouseH));
                        body.setAttribute('rx', String(radius));
                        body.setAttribute('ry', String(radius));
                        body.classList.add('ert-inquiry-cc-legend-mouse-body');
                        g.appendChild(body);

                        const divider = createSvgElement('line');
                        divider.setAttribute('x1', String(cx));
                        divider.setAttribute('y1', String(mouseY + 2));
                        divider.setAttribute('x2', String(cx));
                        divider.setAttribute('y2', String(mouseY + mouseH * 0.42));
                        divider.classList.add('ert-inquiry-cc-legend-mouse-divider');
                        g.appendChild(divider);

                        const rightButton = createSvgElement('path');
                        rightButton.setAttribute(
                            'd',
                            [
                                `M ${cx} ${mouseY + 1.2}`,
                                `L ${mouseX + mouseW - radius} ${mouseY + 1.2}`,
                                `Q ${mouseX + mouseW} ${mouseY + 1.2} ${mouseX + mouseW} ${mouseY + radius + 0.5}`,
                                `L ${mouseX + mouseW} ${mouseY + mouseH * 0.42}`,
                                `L ${cx} ${mouseY + mouseH * 0.42}`,
                                'Z'
                            ].join(' ')
                        );
                        rightButton.classList.add('ert-inquiry-cc-legend-mouse-button');
                        g.appendChild(rightButton);
                    }
                }
            ]
        },
        {
            title: t('inquiry.corpus.legendModeTitle'),
            rows: [
                {
                    label: t('inquiry.corpus.legendModeFull'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-mode-full is-tier-substantive')
                },
                {
                    label: t('inquiry.corpus.legendModeSummary'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-mode-summary is-tier-substantive')
                },
                {
                    label: t('inquiry.corpus.legendModeExclude'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-mode-excluded is-tier-substantive')
                }
            ]
        },
        {
            title: t('inquiry.corpus.legendStatusTitle'),
            rows: [
                {
                    label: t('inquiry.corpus.legendStatusComplete'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-substantive is-status-complete')
                },
                {
                    label: t('inquiry.corpus.legendStatusWorking'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-substantive is-status-working')
                },
                {
                    label: t('inquiry.corpus.legendStatusTodo'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-substantive is-status-todo')
                },
                {
                    label: t('inquiry.corpus.legendStatusOverdue'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-substantive is-status-overdue')
                }
            ]
        },
        {
            title: t('inquiry.corpus.legendTierTitle'),
            rows: [
                {
                    label: t('inquiry.corpus.legendTierSubstantive'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-substantive')
                },
                {
                    label: t('inquiry.corpus.legendTierMedium'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-medium')
                },
                {
                    label: t('inquiry.corpus.legendTierSketchy'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-sketchy')
                },
                {
                    label: t('inquiry.corpus.legendTierEmpty'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-empty')
                }
            ]
        },
        {
            title: t('inquiry.corpus.legendAlertsTitle'),
            rows: [
                {
                    label: t('inquiry.corpus.legendAlertLowSubstance'),
                    buildIcon: (g, cx, cy) => buildLegendPage(g, cx, cy, 'is-tier-empty is-low-substance', true)
                }
            ]
        },
        {
            title: t('inquiry.corpus.legendQuestionTitle'),
            rows: [
                {
                    label: t('inquiry.corpus.legendQuestionReady'),
                    buildIcon: (g, cx, cy) => buildQuestionDot(g, cx, cy, {
                        label: '1',
                        stroke: questionZone,
                        text: questionZone
                    })
                },
                {
                    label: t('inquiry.corpus.legendQuestionRun'),
                    buildIcon: (g, cx, cy) => buildQuestionDot(g, cx, cy, {
                        label: '1',
                        stroke: questionMutedStroke,
                        text: questionMutedText
                    })
                },
                {
                    label: t('inquiry.corpus.legendQuestionStale'),
                    buildIcon: (g, cx, cy) => buildQuestionDot(g, cx, cy, {
                        label: '1',
                        stroke: questionMutedStroke,
                        text: questionMutedText,
                        dasharray: '3 2'
                    })
                },
                {
                    label: t('inquiry.corpus.legendQuestionError'),
                    buildIcon: (g, cx, cy) => buildQuestionDot(g, cx, cy, {
                        label: 'X',
                        stroke: 'var(--ert-inquiry-ai-error)',
                        text: 'var(--ert-inquiry-ai-error)'
                    })
                }
            ]
        }
    ];

    // Calculate total height
    let totalRows = 0;
    const sectionGap = 10;
    const titleHeight = 24;
    for (const section of sections) {
        totalRows += section.rows.length;
    }
    const panelHeight = (sections.length * (titleHeight + sectionGap)) + (totalRows * rowHeight) + padding * 2;

    const panelWidth = LEGEND_PANEL_MIN_WIDTH;
    const panelLeft = 0;

    // Background — fully opaque, matches viewbox bg
    const bg = createSvgElement('rect');
    bg.classList.add('ert-inquiry-cc-legend-bg');
    bg.setAttribute('x', String(panelLeft));
    bg.setAttribute('y', String(LEGEND_TOP));
    bg.setAttribute('width', String(panelWidth));
    bg.setAttribute('height', String(panelHeight));
    bg.setAttribute('rx', '5');
    bg.setAttribute('ry', '5');
    panel.appendChild(bg);
    // Inset dashed border — drawn on top of bg so dash gaps show bg, not scene behind
    const inset = LEGEND_BORDER_INSET;
    const border = createSvgElement('rect');
    border.classList.add('ert-inquiry-cc-legend-border');
    border.setAttribute('x', String(panelLeft + inset));
    border.setAttribute('y', String(LEGEND_TOP + inset));
    border.setAttribute('width', String(panelWidth - inset * 2));
    border.setAttribute('height', String(panelHeight - inset * 2));
    border.setAttribute('rx', '4');
    border.setAttribute('ry', '4');
    panel.appendChild(border);

    let currentY = LEGEND_TOP + padding + titleHeight / 2;
    for (const section of sections) {
        // Section title
        const title = createSvgText(panel, 'ert-inquiry-cc-legend-section-title', section.title, panelLeft + padding, currentY);
        title.setAttribute('dominant-baseline', 'middle');
        currentY += titleHeight;

        for (const row of section.rows) {
            const rowGroup = createSvgGroup(panel, '', 0, 0);
            const iconCx = panelLeft + iconColX;
            const iconCy = currentY;
            row.buildIcon(rowGroup, iconCx, iconCy, 0);
            const label = createSvgText(rowGroup, 'ert-inquiry-cc-legend-label', row.label, panelLeft + labelColX, iconCy);
            label.setAttribute('dominant-baseline', 'central');
            currentY += rowHeight;
        }
        currentY += sectionGap;
    }
}

/** Dims the trailing count of a label such as S89. */
function setClassLabelText(text: SVGTextElement, label: string): void {
    text.textContent = label;
    const digitMatch = label.match(/^([A-Za-zΣ]+)(\d+)$/);
    if (!digitMatch) return;
    text.textContent = '';
    const letters = createSvgElement('tspan');
    letters.textContent = digitMatch[1];
    const count = createSvgElement('tspan');
    count.textContent = digitMatch[2];
    count.classList.add('ert-inquiry-cc-class-label-count');
    text.append(letters, count);
}

export function renderInquiryCorpusStrip(args: {
    rootSvg: SVGSVGElement;
    refs: InquiryCorpusStripRefs;
    classGroups: CorpusCcGroup[];
    pane: InquiryPaneLayout;
    page: number;
    /** Show the page this entry is on, wherever a new layout has put it. */
    keepEntryKey?: string;
    onPageStep: (delta: number) => void;
    createIconUse: (iconName: string, x: number, y: number, size: number) => SVGUseElement;
    registerDomEvent: (element: HTMLElement, event: 'click', handler: () => void) => void;
    registerSvgEvent: (el: Element | null | undefined, type: string, handler: (event: MouseEvent) => void) => void;
    getScopeLabel: () => string;
    getModeMeta: (mode: SceneInclusion) => InquiryCorpusStripModeMeta;
    getHeaderLabel: (className: string, count: number, overrideLabel?: string) => string;
    getHeaderTooltip: (
        className: string,
        mode: SceneInclusion,
        count: number,
        overrideLabel?: string
    ) => string;
    onGlobalToggle: () => void;
    onGlobalContextMenu: (event: MouseEvent) => void;
    onGroupToggle: (groupKey: string) => void;
    onItemToggle: (entryKey: string) => void;
    onItemShiftAction: (entryKey: string, filePath: string, event: MouseEvent) => void;
    onItemContextMenu: (entryKey: string, filePath: string, event: MouseEvent) => void;
    onItemHover: (entryKey: string) => void;
    onItemLeave: () => void;
    openEntryPath: (filePath: string) => void;
    onCorpusTitleClick: () => void;
}): InquiryCorpusStripRenderResult {
    const refs = args.refs;

    if (args.classGroups.length === 0) {
        refs.ccGroup?.classList.add('ert-hidden');
        return {
            ...refs,
            visibleEntries: [],
            page: 0
        };
    }

    if (!refs.ccGroup) {
        refs.ccGroup = createSvgGroup(args.rootSvg, 'ert-inquiry-cc');
    } else {
        refs.ccGroup.classList.remove('ert-hidden');
    }

    const layoutArgs = {
        classGroups: args.classGroups,
        region: args.pane.corpus,
        textFloor: args.pane.textFloor,
        getLabel: (group: CorpusCcGroup) => args.getHeaderLabel(group.className, group.count, group.headerLabel),
        requestedPage: args.page
    };
    const layout = buildCorpusStripLayout(args.keepEntryKey
        ? { ...layoutArgs, requestedPage: findCorpusStripPage(layoutArgs, args.keepEntryKey) }
        : layoutArgs);

    if (!refs.ccLabelGroup) {
        refs.ccLabelGroup = createSvgGroup(refs.ccGroup, 'ert-inquiry-cc-label-group', 0, 0);
        refs.ccLabelHit = createSvgElement('rect');
        refs.ccLabelHit.classList.add('ert-inquiry-cc-label-hit');
        refs.ccLabelGroup.appendChild(refs.ccLabelHit);
        args.registerSvgEvent(refs.ccLabelGroup, 'click', () => {
            args.onGlobalToggle();
        });
        args.registerSvgEvent(refs.ccLabelGroup, 'contextmenu', (event: MouseEvent) => {
            args.onGlobalContextMenu(event);
        });
    }

    // ── "CORPUS" title line (clickable → opens Inquiry Sources settings) ──
    if (!refs.ccCorpusLabel) {
        refs.ccCorpusLabel = createSvgText(refs.ccGroup, 'ert-inquiry-cc-corpus-title', t('ui.inquiryCorpusStripRenderer.corpusTitle'), 0, 0);
        // Use text-anchor: start and manually center — avoids browser inconsistencies
        // between text-anchor: middle and CSS letter-spacing when computing anchor offsets.
        refs.ccCorpusLabel.setAttribute('text-anchor', 'start');
        refs.ccCorpusLabel.setAttribute('dominant-baseline', 'middle');
        args.registerSvgEvent(refs.ccCorpusLabel, 'click', () => {
            args.onCorpusTitleClick();
        });
        // Dashed underline — SVG text does not support text-decoration-style: dashed.
        // Uses shape-rendering: crispEdges for pixel-perfect rendering.
        refs.ccCorpusUnderline = createSvgElement('line');
        refs.ccCorpusUnderline.classList.add('ert-inquiry-cc-corpus-underline');
        refs.ccGroup.appendChild(refs.ccCorpusUnderline);
    }

    // ── "?" legend trigger — page-shaped icon matching corpus cells ──
    if (!refs.ccLegendTrigger) {
        refs.ccLegendTrigger = createSvgGroup(refs.ccGroup, 'ert-inquiry-cc-legend-trigger', 0, 0);
        const qW = layout.pageWidth;
        const qH = layout.pageHeight;
        const qCorner = Math.max(2, Math.round(qW * 0.125));
        const qBorder = createSvgElement('rect');
        qBorder.classList.add('ert-inquiry-cc-legend-trigger-border');
        qBorder.setAttribute('x', String(-qW / 2));
        qBorder.setAttribute('y', String(-qH / 2));
        qBorder.setAttribute('width', String(qW));
        qBorder.setAttribute('height', String(qH));
        qBorder.setAttribute('rx', String(qCorner));
        qBorder.setAttribute('ry', String(qCorner));
        refs.ccLegendTrigger.appendChild(qBorder);
        const qIconSize = Math.round(Math.min(qW, qH) * 1.4);
        const qIcon = args.createIconUse('asterisk', -qIconSize / 2, -qIconSize / 2, qIconSize);
        qIcon.classList.add('ert-inquiry-cc-legend-trigger-icon');
        refs.ccLegendTrigger.appendChild(qIcon);
        // Invisible hit rect for larger hover target
        const qHit = createSvgElement('rect');
        qHit.classList.add('ert-inquiry-cc-hint-hit');
        qHit.setAttribute('x', String(-qW));
        qHit.setAttribute('y', String(-qH));
        qHit.setAttribute('width', String(qW * 2));
        qHit.setAttribute('height', String(qH * 2));
        refs.ccLegendTrigger.appendChild(qHit);
    }

    // ── Legend panel (child of ccGroup, not the trigger — avoids clipping) ──
    if (!refs.ccLegendPanel) {
        refs.ccLegendPanel = createSvgGroup(refs.ccGroup, 'ert-inquiry-cc-legend-panel', 0, 0);
        buildCorpusLegendPanel(refs.ccLegendPanel, args.createIconUse);
        // JS hover: toggle visibility class since panel is a sibling, not child, of trigger
        const legendPanel = refs.ccLegendPanel;
        const legendTrigger = refs.ccLegendTrigger;
        args.registerSvgEvent(legendTrigger, 'mouseenter', () => {
            fitCorpusLegendWidth(legendPanel);
            placeCorpusLegend(legendPanel);
            legendPanel.classList.add('is-legend-visible');
        });
        args.registerSvgEvent(legendTrigger, 'mouseleave', () => {
            // Short delay so user can move mouse to the panel itself
            window.setTimeout(() => {
                if (!legendPanel.matches(':hover')) {
                    legendPanel.classList.remove('is-legend-visible');
                }
            }, 80);
        });
        args.registerSvgEvent(legendPanel, 'mouseleave', () => legendPanel.classList.remove('is-legend-visible'));
    }

    // ── Scope label line (e.g. "BOOK B1") — clickable ──
    if (!refs.ccLabel) {
        refs.ccLabel = createSvgText(refs.ccLabelGroup ?? refs.ccGroup, 'ert-inquiry-cc-label', '', 0, 0);
        refs.ccLabel.setAttribute('text-anchor', 'middle');
        refs.ccLabel.setAttribute('dominant-baseline', 'middle');
        refs.ccLabel.classList.add('is-actionable');
    }

    // Arrow hint no longer rendered in subheader — moved into legend panel

    const { heading } = layout;
    const headingGroup = heading.arrangement === 'line' ? heading.group : undefined;
    const classLabelCount = headingGroup ? 1 : layout.classLayouts.length;
    while (refs.ccClassLabels.length < classLabelCount) {
        const headerGroup = createSvgGroup(refs.ccGroup, 'ert-inquiry-cc-class');
        const hit = createSvgElement('rect');
        hit.classList.add('ert-inquiry-cc-class-hit');
        headerGroup.appendChild(hit);
        const icon = createSvgGroup(headerGroup, 'ert-inquiry-cc-class-icon');
        const iconOuter = createSvgElement('circle');
        iconOuter.classList.add('ert-inquiry-cc-class-icon-outer');
        const iconInner = createSvgElement('circle');
        iconInner.classList.add('ert-inquiry-cc-class-icon-inner');
        icon.appendChild(iconOuter);
        icon.appendChild(iconInner);
        const label = createSvgText(headerGroup, 'ert-inquiry-cc-class-label', '', 0, 0);
        label.setAttribute('text-anchor', 'start');
        label.setAttribute('dominant-baseline', 'middle');
        headerGroup.appendChild(label);
        args.registerSvgEvent(headerGroup, 'click', () => {
            const groupKey = headerGroup.getAttribute('data-group-key') ?? headerGroup.getAttribute('data-class');
            if (groupKey) {
                args.onGroupToggle(groupKey);
            }
        });
        refs.ccClassLabels.push({ group: headerGroup, hit, icon, iconOuter, iconInner, text: label });
    }

    // A hidden header measures zero wide, so show the ones in use before measuring them.
    refs.ccClassLabels.forEach((header, index) => header.group.classList.toggle('ert-hidden', index >= classLabelCount));

    // ── Position labels ──
    refs.ccLabel.textContent = args.getScopeLabel();
    // Letter spacing adds a trailing gap that text-anchor: middle counts, so the title is centered by hand.
    const titleWidth = refs.ccCorpusLabel.getComputedTextLength();
    const scopeWidth = refs.ccLabel.getComputedTextLength();
    let titleX: number;
    let titleY: number;
    let scopeCenterX: number;
    let scopeY: number;
    let lineClassX = 0;
    let legendAnchor: LegendAnchor;
    if (heading.arrangement === 'stacked') {
        titleX = heading.centerX - titleWidth / 2;
        titleY = heading.titleY;
        scopeCenterX = heading.centerX;
        scopeY = heading.scopeY;
        // A narrow column of icons can sit closer to the edge than its heading is wide.
        const paneRight = args.pane.viewBox.x + args.pane.viewBox.width - LEGEND_PANE_MARGIN;
        titleX = Math.min(titleX, paneRight - titleWidth);
        scopeCenterX = Math.min(scopeCenterX, paneRight - scopeWidth / 2);
        legendAnchor = { x: heading.legendX - layout.pageWidth / 2, y: heading.legendY - layout.pageHeight / 2, pane: args.pane };
        refs.ccLegendTrigger.setAttribute('transform', `translate(${Math.round(heading.legendX)} ${Math.round(heading.legendY)})`);
    } else {
        let classWidth = 0;
        if (headingGroup) {
            const { text } = refs.ccClassLabels[0];
            setClassLabelText(text, args.getHeaderLabel(headingGroup.className, headingGroup.count, headingGroup.headerLabel));
            classWidth = CC_HEADER_ICON_SIZE + CC_HEADER_ICON_GAP + text.getComputedTextLength() + HEADING_LINE_GAP;
        }
        const legendWidth = layout.pageWidth;
        const lineWidth = titleWidth + HEADING_LINE_GAP + scopeWidth + HEADING_LINE_GAP + classWidth + legendWidth;
        titleX = -lineWidth / 2;
        titleY = heading.y;
        scopeCenterX = titleX + titleWidth + HEADING_LINE_GAP + scopeWidth / 2;
        scopeY = heading.y;
        lineClassX = scopeCenterX + scopeWidth / 2 + HEADING_LINE_GAP;
        const legendX = lineWidth / 2 - legendWidth / 2;
        legendAnchor = { x: legendX - layout.pageWidth / 2, y: heading.y - layout.pageHeight / 2, pane: args.pane };
        refs.ccLegendTrigger.setAttribute('transform', `translate(${Math.round(legendX)} ${Math.round(heading.y)})`);
    }
    legendAnchors.set(refs.ccLegendPanel, legendAnchor);
    placeCorpusLegend(refs.ccLegendPanel);
    const corpusTextX = Math.round(titleX);
    refs.ccCorpusLabel.setAttribute('x', String(corpusTextX));
    refs.ccCorpusLabel.setAttribute('y', String(Math.round(titleY)));
    if (refs.ccCorpusUnderline) {
        const underlineY = Math.round(titleY + Math.max(7, args.pane.textFloor * 0.55));
        refs.ccCorpusUnderline.setAttribute('x1', String(corpusTextX));
        refs.ccCorpusUnderline.setAttribute('x2', String(Math.round(corpusTextX + titleWidth)));
        refs.ccCorpusUnderline.setAttribute('y1', String(underlineY));
        refs.ccCorpusUnderline.setAttribute('y2', String(underlineY));
    }

    refs.ccLabelGroup?.setAttribute('transform', `translate(0 ${Math.round(scopeY)})`);
    refs.ccLabel.setAttribute('x', String(Math.round(scopeCenterX)));
    refs.ccLabel.setAttribute('y', '0');
    if (refs.ccLabelGroup) {
        addTooltipData(refs.ccLabelGroup, t('ui.inquiryCorpusStripRenderer.cycleAllScopesTooltip'), 'top');
    }
    if (refs.ccLabelHit) {
        const hitPaddingX = 6;
        const hitHeight = Math.max(20, args.pane.textFloor * 1.3);
        refs.ccLabelHit.setAttribute('x', String(Math.round(scopeCenterX - scopeWidth / 2 - hitPaddingX)));
        refs.ccLabelHit.setAttribute('y', String(-Math.round(hitHeight / 2)));
        refs.ccLabelHit.setAttribute('width', String(Math.max(0, Math.round(scopeWidth + hitPaddingX * 2))));
        refs.ccLabelHit.setAttribute('height', String(Math.round(hitHeight)));
    }

    if (layout.pageCount > 1 && !refs.ccPager) {
        refs.ccPager = createInquiryPager(refs.ccGroup, 'ert-inquiry-cc-pager-frame', {
            previous: t('ui.inquiryCorpusStripRenderer.previousPage'),
            next: t('ui.inquiryCorpusStripRenderer.nextPage')
        }, args.onPageStep, args.registerDomEvent);
    }
    if (refs.ccPager) {
        const paneRight = args.pane.viewBox.x + args.pane.viewBox.width;
        const { width } = pagerSize(args.pane.textFloor);
        const pagerX = Math.min(layout.pagerX - width / 2, paneRight - width);
        updateInquiryPager(refs.ccPager, layout.page, layout.pageCount, pagerX, layout.pagerY, args.pane.textFloor);
    }

    const classLayouts = headingGroup
        ? [{ group: headingGroup, x: lineClassX, y: scopeY, align: 'start' as const }]
        : layout.classLayouts;
    classLayouts.forEach((classLayout, index) => {
        const header = refs.ccClassLabels[index];
        const { group } = classLayout;
        const modeMeta = args.getModeMeta(group.mode);
        header.group.setAttribute('data-group-key', group.key);
        header.group.setAttribute('data-class', group.className);
        header.group.classList.toggle('is-excluded', !modeMeta.isActive);
        header.group.classList.toggle('is-active', modeMeta.isActive);
        header.group.classList.remove('is-mode-excluded', 'is-mode-summary', 'is-mode-full');
        if (group.mode === 'summary') {
            header.group.classList.add('is-mode-summary');
        } else if (group.mode === 'full') {
            header.group.classList.add('is-mode-full');
        } else {
            header.group.classList.add('is-mode-excluded');
        }

        setClassLabelText(header.text, args.getHeaderLabel(group.className, group.count, group.headerLabel));
        const textWidth = header.text.getComputedTextLength();
        const totalWidth = CC_HEADER_ICON_SIZE + CC_HEADER_ICON_GAP + textWidth;
        const startX = classLayout.align === 'start' ? classLayout.x : classLayout.x - (totalWidth / 2);
        const iconCenterX = startX + (CC_HEADER_ICON_SIZE / 2);
        const iconCenterY = classLayout.y - CC_HEADER_ICON_OFFSET;
        const outerRadius = Math.max(3, Math.round(CC_HEADER_ICON_SIZE * 0.45 * 10) / 10);
        const innerRadius = Math.max(1.2, Math.round(outerRadius * 0.35 * 10) / 10);
        header.icon.setAttribute('transform', `translate(${Math.round(iconCenterX)} ${Math.round(iconCenterY)})`);
        header.iconOuter.setAttribute('cx', '0');
        header.iconOuter.setAttribute('cy', '0');
        header.iconOuter.setAttribute('r', String(outerRadius));
        header.iconInner.setAttribute('cx', '0');
        header.iconInner.setAttribute('cy', '0');
        header.iconInner.setAttribute('r', String(innerRadius));
        header.text.setAttribute('x', String(Math.round(startX + CC_HEADER_ICON_SIZE + CC_HEADER_ICON_GAP)));
        header.text.setAttribute('y', String(Math.round(classLayout.y)));
        const hitPaddingX = 4;
        const hitHeight = Math.max(CC_HEADER_ICON_SIZE, args.pane.textFloor) + 8;
        header.hit.setAttribute('x', String(Math.round(startX - hitPaddingX)));
        header.hit.setAttribute('y', String(Math.round(classLayout.y - (hitHeight / 2))));
        header.hit.setAttribute('width', String(Math.round(totalWidth + (hitPaddingX * 2))));
        header.hit.setAttribute('height', String(Math.round(hitHeight)));
        addTooltipData(
            header.group,
            args.getHeaderTooltip(group.className, group.mode, group.count, group.headerTooltipLabel),
            'top'
        );
    });

    refs.ccCells ??= createSvgGroup(refs.ccGroup, 'ert-inquiry-cc-cells');
    while (refs.ccSlots.length < layout.placements.length) {
        const group = createSvgGroup(refs.ccCells, 'ert-inquiry-cc-cell ert-inquiry-cc-page');
        const hit = createSvgElement('rect');
        hit.classList.add('ert-inquiry-cc-cell-hit');
        group.appendChild(hit);
        const page = createCorpusPageGlyph(group);
        args.registerSvgEvent(group, 'click', (event: MouseEvent) => {
            const entryKey = group.getAttribute('data-entry-key');
            if (!entryKey) return;
            const filePath = group.getAttribute('data-file-path') || '';
            if (event.shiftKey) {
                args.onItemShiftAction(entryKey, filePath, event);
                return;
            }
            args.onItemToggle(entryKey);
        });
        args.registerSvgEvent(group, 'contextmenu', (event: MouseEvent) => {
            const entryKey = group.getAttribute('data-entry-key');
            if (!entryKey) return;
            const filePath = group.getAttribute('data-file-path') || '';
            args.onItemContextMenu(entryKey, filePath, event);
        });
        args.registerSvgEvent(group, 'pointerenter', () => {
            const entryKey = group.getAttribute('data-entry-key');
            if (!entryKey) return;
            args.onItemHover(entryKey);
        });
        args.registerSvgEvent(group, 'pointerleave', () => {
            args.onItemLeave();
        });
        refs.ccSlots.push({ group, hit, page });
    }

    refs.ccSlots.forEach((slot, index) => {
        if (index >= layout.placements.length) {
            slot.group.classList.add('ert-hidden');
            slot.group.removeAttribute('data-entry-key');
            slot.group.removeAttribute('data-file-path');
            slot.group.removeAttribute('data-scene-id');
            return;
        }

        const placement = layout.placements[index];
        slot.group.classList.remove('ert-hidden');
        slot.group.setAttribute('data-class', placement.entry.className);
        slot.group.setAttribute('data-entry-key', placement.entry.entryKey);
        slot.group.setAttribute('data-file-path', placement.entry.filePath);
        if (placement.entry.sceneId) {
            slot.group.setAttribute('data-scene-id', placement.entry.sceneId);
        } else {
            slot.group.removeAttribute('data-scene-id');
        }
        slot.group.setAttribute('transform', `translate(${placement.x} ${placement.y})`);
        slot.group.classList.toggle('is-target', placement.entry.isTarget);
        slot.hit.setAttribute('width', String(layout.pageWidth));
        slot.hit.setAttribute('height', String(layout.pageHeight));
        sizeCorpusPageGlyph(slot.page, layout.pageWidth);
    });

    // Ensure legend panel paints on top of corpus cells (SVG z-order = DOM order)
    if (refs.ccGroup.lastElementChild !== refs.ccLegendPanel) {
        refs.ccGroup.appendChild(refs.ccLegendPanel);
    }

    return {
        ...refs,
        visibleEntries: layout.placements.map(({ entry }) => entry),
        page: layout.page
    };
}
