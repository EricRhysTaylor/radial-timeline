import { ButtonComponent, Notice, Setting, TFile } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import { setTooltip } from '../utils/domTooltip';
import { parseDuration } from '../utils/date';
import { cueDescription, cueState, elapsedLabel } from './model';
import { renderCueForm } from './cueForm';
import type { SceneTimeService } from './SceneTimeService';
import { t } from '../i18n';

/**
 * Every time phrase in a scene, for review: a one-line total, Confirm all when it applies, then one card per phrase.
 * A time mark's own click opens the smaller popover (SceneTimePopover); this window opens from Check timing in the title
 * bar and from the popover's "Review all".
 */
export class SceneTimeModal extends ErtModal {
    constructor(private readonly service: SceneTimeService, private readonly file: TFile,
        private readonly source: () => string, private readonly selectedKey?: string) { super(service.plugin.app); }

    onOpen(): void {
        this.applyShell({ width: 'min(860px, 96vw)', containerClasses: ['ert-manuscript-surface', 'ert-scene-time-modal'] });
        this.render();
    }

    private render(focusKey = this.selectedKey): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass('ert-stack');
        this.titleEl.empty();
        this.mountHeader({ title: t('sceneTime.modal.title'), subtitle: t('sceneTime.modal.subtitle'), badge: { text: this.file.basename } });
        const snapshot = this.service.snapshot(this.file, this.source());
        if (!snapshot) {
            contentEl.createEl('p', { text: t('sceneTime.errors.notScene') });
            const actions = this.mountActions();
            new ButtonComponent(actions)
                .setButtonText(t('common.close'))
                .onClick(() => this.close());
            return;
        }
        const metadata = this.service.metadata(this.file)!;
        const planned = typeof metadata.Duration === 'string' ? parseDuration(metadata.Duration) : null;
        const body = contentEl.createDiv({ cls: 'ert-card-stack' });

        const summary = body.createDiv({ cls: 'ert-glass-card ert-sub-card ert-stack' });
        const totals = summary.createDiv({ cls: 'ert-time-summary' });
        const estimate = snapshot.estimated !== snapshot.elapsed ? ` · ${t('sceneTime.modal.summaryEstimated', { estimated: elapsedLabel(snapshot.estimated) })}` : '';
        totals.createEl('strong', { text: `${t('sceneTime.modal.summaryConfirmed', { elapsed: elapsedLabel(snapshot.elapsed) })}${estimate}` });
        const eligible = snapshot.cues.filter(cue => !cue.decision && cue.suggestedMinutes !== null
            && (cue.kind === 'advance' || cue.kind === 'checkpoint'));
        if (eligible.length) {
            const confirmAll = new ButtonComponent(totals).setButtonText(t('sceneTime.modal.confirmAllButton', { count: eligible.length })).setDisabled(!!this.service.error);
            setTooltip(confirmAll.buttonEl, t('sceneTime.modal.confirmAllTip'));
            confirmAll.onClick(async () => {
                confirmAll.setDisabled(true);
                try { await this.service.confirmAll(this.file, eligible.map(cue => cue.key)); this.render(); }
                catch (error) { new Notice(String(error)); confirmAll.setDisabled(false); }
            });
        }
        if (planned !== null && snapshot.confirmed) {
            const remaining = planned / 60000 - snapshot.elapsed;
            summary.createDiv({ cls: remaining < 0 ? 'ert-time-over' : '', text: remaining < 0
                ? t('sceneTime.modal.overDuration', { over: elapsedLabel(-remaining), duration: elapsedLabel(planned / 60000) })
                : t('sceneTime.modal.remainingDuration', { duration: elapsedLabel(planned / 60000), remaining: elapsedLabel(remaining) }) });
        }
        if (snapshot.conflict) summary.createDiv({ cls: 'ert-time-over', text: snapshot.journey?.issue ?? t('sceneTime.modal.conflict') });
        const help = summary.createEl('details', { cls: 'ert-time-help' });
        help.createEl('summary', { text: t('sceneTime.modal.howCountedSummary') });
        help.createEl('p', { text: t('sceneTime.modal.howCountedBody') });

        if (this.service.error) contentEl.createEl('p', { cls: 'ert-time-over', text: this.service.error });
        if (!snapshot.cues.length) contentEl.createEl('p', { text: t('sceneTime.modal.noCues') });
        for (const entry of this.service.detachedManualTimes(this.file, this.source())) {
            new Setting(body).setName(t('sceneTime.modal.unmatchedName', { quote: entry.quote, duration: elapsedLabel(entry.minutes) }))
                .setDesc(t('sceneTime.modal.unmatchedDesc'))
                .addButton(button => button.setButtonText(t('sceneTime.modal.remove')).onClick(async () => {
                    try { await this.service.removeManualTime(this.file, entry.key); this.render(); }
                    catch (error) { new Notice(String(error)); }
                }));
        }
        for (const [index, cue] of snapshot.cues.entries()) {
            const card = body.createDiv({ cls: `ert-glass-card ert-sub-card ert-stack ert-time-cue ert-time-${cueState(cue)}` });
            const heading = card.createDiv({ cls: 'ert-time-cue-heading' });
            heading.createEl('strong', { text: `“${cue.quote.trim()}”` });
            heading.createSpan({ cls: 'ert-time-cue-meta', text: cueDescription(cue, false) });
            if (cue.key === focusKey) card.addClass('ert-time-selected');
            const context = card.createEl('details', { cls: 'ert-time-cue-context' });
            context.open = cue.key === focusKey;
            context.createEl('summary', { text: t('sceneTime.modal.showParagraph') });
            const paragraph = context.createEl('p');
            paragraph.createSpan({ text: cue.context.slice(0, cue.contextOffset) });
            paragraph.createSpan({ cls: 'ert-time-context-match', text: cue.context.slice(cue.contextOffset, cue.contextOffset + cue.quote.length) });
            paragraph.createSpan({ text: cue.context.slice(cue.contextOffset + cue.quote.length) });
            renderCueForm(card, this.service, this.file, cue, `ert-time-entry-${index}`, key => this.render(key));
        }
        contentEl.querySelector('.ert-time-selected')?.scrollIntoView({ block: 'nearest' });
        const actions = this.mountActions();
        new ButtonComponent(actions)
            .setButtonText(t('common.close'))
            .onClick(() => this.close());
    }
}
