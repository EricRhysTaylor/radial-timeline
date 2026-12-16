import { FuzzySuggestModal, Notice } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { summarizePerfMeasurements, resetPerfMeasurements } from '../renderer/utils/Performance';
import { TimelineImageExportModal } from '../modals/TimelineImageExportModal';
import { TimelineExportService } from './export/TimelineExportService';

type DevTool = 'copyPerformanceReport' | 'inquiryOmnibusPass' | 'exportTimelineImage';

export class DevToolsPicker extends FuzzySuggestModal<DevTool> {
    constructor(private readonly plugin: RadialTimelinePlugin) {
        super(plugin.app);
        this.setPlaceholder(t('commands.devTools'));
    }

    getItems(): DevTool[] {
        return ['copyPerformanceReport', 'inquiryOmnibusPass', 'exportTimelineImage'];
    }

    getItemText(tool: DevTool): string {
        return t(`commands.${tool}`);
    }

    onChooseItem(tool: DevTool): void {
        void this.run(tool);
    }

    private async run(tool: DevTool): Promise<void> {
        try {
            if (tool === 'inquiryOmnibusPass') {
                await this.plugin.getInquiryService().runOmnibusPass();
            } else if (tool === 'exportTimelineImage') {
                const service = new TimelineExportService(this.plugin, this.app);
                // The format is chosen after the picker closes.
                new TimelineImageExportModal(this.app, choice =>
                    service.exportImage(choice.format, choice.scale).catch(error => this.reportFailure(tool, error))
                ).open();
            } else {
                await this.copyPerformanceReport();
            }
        } catch (error) {
            this.reportFailure(tool, error);
        }
    }

    private reportFailure(tool: DevTool, error: unknown): void {
        const message = error instanceof Error ? error.message : String(error);
        new Notice(t('ui.commandRegistrar.devToolFailed', { tool: this.getItemText(tool), message }));
    }

    private async copyPerformanceReport(): Promise<void> {
        const rows = summarizePerfMeasurements(this.plugin);
        const view = this.plugin.getTimelineViews()[0];
        const svg = view?.contentEl.querySelector<SVGSVGElement>('.radial-timeline-svg') ?? null;
        const lines: string[] = ['# Radial Timeline performance report', `- generated: ${new Date().toISOString()}`];
        if (view) {
            lines.push(`- mode: ${view.currentMode}`);
            lines.push(`- timeline items: ${view.sceneData?.length ?? 0}`); // SAFE: diagnostic report line — no scene data loaded reads as 0 items
        }
        lines.push('', '## Timings (ms) — *.js = handler cost, *.frame = through the paint after the mutation');
        if (rows.length === 0) {
            lines.push('No samples yet — hover scenes on the timeline, then run this again.');
        } else {
            lines.push('| label | count | median | p95 | max |', '| --- | ---: | ---: | ---: | ---: |');
            rows.forEach(r => lines.push(`| ${r.label} | ${r.count} | ${r.median.toFixed(1)} | ${r.p95.toFixed(1)} | ${r.max.toFixed(1)} |`));
        }
        if (svg) {
            const count = (selector: string) => svg.querySelectorAll(selector).length;
            lines.push('', '## DOM census (active timeline SVG)');
            lines.push(`- total elements: ${svg.getElementsByTagName('*').length}`);
            lines.push(`- scene groups: ${count('.rt-scene-group')}`);
            lines.push(`- scene paths: ${count('.rt-scene-path')}`);
            lines.push(`- scene titles: ${count('.rt-scene-title')}`);
            lines.push(`- curved text (textPath): ${count('textPath')}`);
            lines.push(`- number squares: ${count('.rt-number-square')}`);
            lines.push(`- number texts: ${count('.rt-number-text')}`);
            lines.push(`- details panels: ${view.contentEl.querySelectorAll('.ert-scene-details').length}`);
        }
        await navigator.clipboard.writeText(lines.join('\n'));
        resetPerfMeasurements(this.plugin);
        new Notice(t('ui.commandRegistrar.perfReportCopied'));
    }
}
