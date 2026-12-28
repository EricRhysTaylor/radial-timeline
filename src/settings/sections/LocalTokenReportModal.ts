import { Notice, Setting } from 'obsidian';
import { ErtModal } from '../../ui/ErtModal';
import type RadialTimelinePlugin from '../../main';
import { clearTokenReport, previewTokenReport } from '../../ai/localLlm/tokenReport';
import { t } from '../../i18n';

export class LocalTokenReportModal extends ErtModal {
    constructor(private plugin: RadialTimelinePlugin) {
        super(plugin.app);
    }

    onOpen(): void {
        this.applyShell({ size: 'md' });
        this.renderReport(!previewTokenReport(this.plugin) && !!previewTokenReport(this.plugin, 'search'));
    }

    private renderReport(search: boolean): void {
        this.contentEl.empty();
        this.mountHeader({ title: t('settings.ai.localLlmConfig.tokenReport') });
        const source = search ? 'search' : 'generation';
        const report = previewTokenReport(this.plugin, source);
        if (!report) {
            this.contentEl.createEl('p', { text: t('settings.ai.localLlmConfig.reportEmpty') });
            return;
        }
        const heading = new Setting(this.contentEl).setName(t(search
            ? 'settings.ai.localLlmConfig.searchResult' : 'settings.ai.localLlmConfig.generationResult'));
        if (previewTokenReport(this.plugin, search ? 'generation' : 'search')) {
            heading.addButton(button => button.setButtonText(t(search
                ? 'settings.ai.localLlmConfig.showGeneration' : 'settings.ai.localLlmConfig.showSearch'))
                .onClick(() => this.renderReport(!search)));
        }
        if (search) heading.setDesc(t('settings.ai.localLlmConfig.searchCounts'));
        this.contentEl.createEl('p', { text: t('settings.ai.localLlmConfig.reportHelp') });
        new Setting(this.contentEl)
            .addButton(button => button.setButtonText(t('settings.ai.localLlmConfig.reportClear')).onClick(() => {
                clearTokenReport(this.plugin, source);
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
        this.contentEl.createEl('pre', { cls: 'ert-local-token-report', text: report });
    }

    onClose(): void { this.contentEl.empty(); }
}
