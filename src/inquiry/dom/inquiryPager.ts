import { setAccessibleLabel } from '../../utils/domTooltip';
import { t } from '../../i18n';
import { pagerSize } from '../inquiryPaneLayout';
import { createSvgElement } from '../minimap/svgUtils';

export type InquiryPager = {
    frame: SVGForeignObjectElement;
    previous: HTMLButtonElement;
    next: HTMLButtonElement;
    counter: HTMLSpanElement;
};

export function createInquiryPager(
    parent: SVGGElement,
    partClass: string,
    labels: { previous: string; next: string },
    onStep: (delta: number) => void,
    registerDomEvent: (element: HTMLElement, event: 'click', handler: () => void) => void
): InquiryPager {
    const frame = createSvgElement('foreignObject');
    frame.classList.add('ert-inquiry-pager-frame', partClass);
    const controls = parent.ownerDocument.win.createDiv({ cls: 'ert-inquiry-pager' });
    const previous = controls.createEl('button', { text: '‹', attr: { type: 'button' } });
    const counter = controls.createSpan({ attr: { 'aria-live': 'polite' } });
    const next = controls.createEl('button', { text: '›', attr: { type: 'button' } });
    setAccessibleLabel(previous, labels.previous);
    setAccessibleLabel(next, labels.next);
    registerDomEvent(previous, 'click', () => onStep(-1));
    registerDomEvent(next, 'click', () => onStep(1));
    frame.appendChild(controls);
    parent.appendChild(frame);
    return { frame, previous, counter, next };
}

export function updateInquiryPager(pager: InquiryPager, page: number, pageCount: number, x: number, y: number, textFloor: number): void {
    const { frame, previous, next, counter } = pager;
    frame.classList.toggle('ert-hidden', pageCount <= 1);
    frame.setAttribute('x', String(x));
    frame.setAttribute('y', String(y));
    const { width, height } = pagerSize(textFloor);
    frame.setAttribute('width', String(width));
    frame.setAttribute('height', String(height));
    counter.textContent = t('ui.inquiryCorpusStripRenderer.pageNumber', { current: page + 1, total: pageCount });
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pageCount;
}
