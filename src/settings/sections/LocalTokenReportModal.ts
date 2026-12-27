import { Modal, Notice, Setting } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { clearTokenReport, previewTokenReport } from '../../ai/localLlm/tokenReport';
import { t } from '../../i18n';

export class LocalTokenReportModal extends Modal {
    constructor(private plugin: RadialTimelinePlugin) {
        super(plugin.app);
    }

    onOpen(): void {
        this.modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--md');
        this.contentEl.addClass('ert-modal-container', 'ert-stack');
        this.setTitle(t('settings.ai.localLlmConfig.tokenReport'));
        const report = previewTokenReport(this.plugin);
        if (!report) {
            this.contentEl.createEl('p', { text: t('settings.ai.localLlmConfig.reportEmpty') });
            return;
        }
        this.contentEl.createEl('p', { text: t('settings.ai.localLlmConfig.reportHelp') });
        this.contentEl.createEl('pre', { text: report });
        new Setting(this.contentEl)
            .addButton(button => button.setButtonText(t('settings.ai.localLlmConfig.reportClear')).onClick(() => {
                clearTokenReport(this.plugin);
                this.close();
            }))
            .addButton(button => button.setButtonText(t('settings.ai.localLlmConfig.reportCopy')).setCta().onClick(async () => {
                try {
                    await navigator.clipboard.writeText(report);
                    new Notice(t('settings.ai.localLlmConfig.reportCopied'));
                } catch {
                    new Notice(t('settings.ai.localLlmConfig.copyFailed'));
                }
            }));
    }

    onClose(): void { this.contentEl.empty(); }
}
