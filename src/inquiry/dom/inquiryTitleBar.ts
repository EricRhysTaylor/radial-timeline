import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { INQUIRY_VIEW_DISPLAY_TEXT } from '../constants';
import { setAccessibleLabel } from '../../utils/domTooltip';

export type InquiryTitleBar = {
    element: HTMLDivElement;
    mode: HTMLButtonElement;
    modeLabel: HTMLSpanElement;
    status: HTMLSpanElement;
    scope: HTMLButtonElement;
    scopeIcon: HTMLSpanElement;
    scopeLabel: HTMLSpanElement;
    compactScopeLabel: HTMLSpanElement;
    engine: HTMLButtonElement;
    engineProvider: HTMLSpanElement;
    engineModel: HTMLSpanElement;
    help: HTMLButtonElement;
    briefing: HTMLButtonElement;
    askAll: HTMLButtonElement;
    dispose: () => void;
};

export function createInquiryTitleBar(container: HTMLElement, content: HTMLElement): InquiryTitleBar {
    const doc = content.ownerDocument;
    const header = container.querySelector<HTMLElement>('.view-header');
    const element = doc.win.createDiv({ cls: 'ert-inquiry-titlebar' });
    const title = element.createDiv({ cls: 'ert-inquiry-titlebar-title' });
    title.createSpan({ text: INQUIRY_VIEW_DISPLAY_TEXT });
    title.createSpan({ cls: 'ert-inquiry-titlebar-separator', text: '·', attr: { 'aria-hidden': 'true' } });
    const mode = title.createEl('button', { cls: 'ert-inquiry-titlebar-mode', attr: { type: 'button', 'aria-haspopup': 'menu' } });
    const modeLabel = mode.createSpan();
    setIcon(mode.createSpan({ cls: 'ert-inquiry-titlebar-chevron', attr: { 'aria-hidden': 'true' } }), 'chevron-down');

    const status = element.createSpan({ cls: 'ert-inquiry-titlebar-status' });
    const actions = element.createDiv({ cls: 'ert-inquiry-titlebar-actions' });
    const button = (name: string, icon: string): HTMLButtonElement => {
        const el = actions.createEl('button', { cls: `ert-inquiry-titlebar-button ert-inquiry-titlebar-${name}`, attr: { type: 'button' } });
        setIcon(el.createSpan({ cls: 'ert-inquiry-titlebar-icon', attr: { 'aria-hidden': 'true' } }), icon);
        return el;
    };
    const scope = button('scope', 'book-open');
    scope.setAttribute('aria-haspopup', 'menu');
    const scopeIcon = scope.querySelector<HTMLSpanElement>('span')!;
    const scopeLabel = scope.createSpan({ cls: 'ert-inquiry-titlebar-label' });
    const compactScopeLabel = scope.createSpan({ cls: 'ert-inquiry-titlebar-compact-scope', attr: { 'aria-hidden': 'true' } });
    setIcon(scope.createSpan({ cls: 'ert-inquiry-titlebar-chevron', attr: { 'aria-hidden': 'true' } }), 'chevron-down');

    const engine = button('engine', 'cpu');
    const engineProvider = engine.createSpan({ cls: 'ert-inquiry-titlebar-provider' });
    const engineModel = engine.createSpan({ cls: 'ert-inquiry-titlebar-model' });

    const askAll = button('ask-all', 'list-checks');
    askAll.createSpan({ cls: 'ert-inquiry-titlebar-label', text: t('ui.inquiryGuided.titleBarLabel') });
    setAccessibleLabel(askAll, t('ui.inquiryGuided.titleBarTooltip'));

    const help = button('help', 'help-circle');
    const helpLabel = t('ui.inquiryView.titleBarHelp');
    help.createSpan({ cls: 'ert-inquiry-titlebar-label', text: helpLabel });
    setAccessibleLabel(help, helpLabel);
    const briefing = button('briefing', 'aperture');
    const briefingLabel = t('ui.inquiryView.titleBarBriefing');
    briefing.createSpan({ cls: 'ert-inquiry-titlebar-label', text: briefingLabel });
    setAccessibleLabel(briefing, briefingLabel);

    // Keep the controls available when Obsidian's view header is hidden.
    const mount = (): void => {
        const useHeader = !!header?.offsetHeight;
        content.classList.toggle('has-inquiry-titlebar-in-canvas', !useHeader);
        if (useHeader && element.parentElement !== header) {
            header.classList.add('ert-inquiry-view-header');
            header.insertBefore(element, header.querySelector('.view-actions'));
        } else if (!useHeader && element.parentElement !== content) {
            content.appendChild(element);
        }
    };
    mount();
    const observer = header ? new ResizeObserver(mount) : undefined;
    if (header) observer?.observe(header);

    return {
        element, mode, modeLabel, status, scope, scopeIcon, scopeLabel, compactScopeLabel, engine, engineProvider, engineModel, help, briefing, askAll,
        dispose: () => {
            observer?.disconnect();
            element.remove();
            header?.classList.remove('ert-inquiry-view-header');
            content.classList.remove('has-inquiry-titlebar-in-canvas');
        }
    };
}
