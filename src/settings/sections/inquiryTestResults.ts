import { t } from '../../i18n';
import { getModelDisplayName } from '../../utils/modelResolver';
import { inquiryResults } from '../../ai/certification/inquiryResults';

/** Reading these sample results never requires a key or an open manuscript. */
export function renderInquiryChecks(parent: HTMLElement): void {
    parent.createDiv({ cls: 'setting-item-description', text: t('settings.ai.panel.inquiryTestIntro') });
    const table = parent.createEl('table', { cls: 'ert-ai-inquiry-tests',
        attr: { 'aria-label': t('settings.ai.panel.inquiryTests') } });
    const header = table.createEl('thead').createEl('tr');
    for (const text of [t('settings.ai.modelOverride.name'), t('settings.ai.panel.inquiryTestThreads'),
        t('settings.ai.panel.inquiryTestDate'), t('settings.ai.panel.inquiryTestCost')]) {
        header.createEl('th', { text, attr: { scope: 'col' } });
    }

    const body = table.createEl('tbody');
    for (const { model, threads, continuity } of inquiryResults) {
        const row = body.createEl('tr');
        row.createEl('th', { text: getModelDisplayName(model), attr: { scope: 'row' } });
        row.createEl('td', { text: threads === null ? t('settings.ai.panel.inquiryTestUntested')
            : threads.found === null ? t('settings.ai.panel.inquiryTestIncomplete')
            : t('settings.ai.panel.inquiryTestCount', { count: threads.found }) });
        row.createEl('td', { text: continuity === null ? t('settings.ai.panel.inquiryTestUntested')
            : continuity.found === null ? t('settings.ai.panel.inquiryTestIncomplete')
            : continuity.found ? t('settings.ai.panel.inquiryTestFound') : t('settings.ai.panel.inquiryTestMissed') });
        const spent = (threads?.cost ?? 0) + (continuity?.cost ?? 0);
        row.createEl('td', { text: threads || continuity ? `$${spent.toFixed(2)}` : '—' });
    }
    parent.createDiv({ cls: 'ert-ai-cost-footnote', text: t('settings.ai.panel.inquiryTestNote') });
}
