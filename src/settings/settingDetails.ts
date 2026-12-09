import { t } from '../i18n';

/**
 * A setting's longer help, folded behind "More" under its one-line
 * description. Keeps a settings row one or two lines tall until the author
 * asks for the rest. Native <details>: keyboard and screen readers work as is.
 */
export function addSettingDetails(descEl: HTMLElement, details: string): HTMLDetailsElement {
    const el = descEl.createEl('details', { cls: 'ert-setting-details' });
    el.createEl('summary', { text: t('common.more') });
    el.createDiv({ cls: 'ert-setting-details-body', text: details });
    return el;
}
