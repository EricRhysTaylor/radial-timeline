import { ButtonComponent, DropdownComponent, Notice, Setting, TextComponent, TFile, setIcon } from 'obsidian';
import { ErtModal } from '../ui/ErtModal';
import { parseDuration } from '../utils/date';
import { clockOfDay, cueDescription, cueState, elapsedLabel, parseClockText, readClockQuote, type TimeDecision } from './model';
import type { SceneTimeService } from './SceneTimeService';
import { t } from '../i18n';

/**
 * A phrase's controls, laid out as in Assign scene time: one row (label, an optional choice, the amount) with
 * its buttons under it. The label never wraps; a narrow window stacks the row (see scene-time-ruler.css).
 */
function formRow(card: HTMLElement, label: string, entryId: string, entryOnly: boolean): { row: HTMLElement; actions: HTMLElement } {
    const form = card.createDiv({ cls: 'ert-time-form' });
    const row = form.createDiv({ cls: 'ert-time-form__row' });
    row.toggleClass('is-entry-only', entryOnly);
    row.createEl('label', { cls: 'ert-time-form__label', text: label, attr: { for: entryId } });
    return { row, actions: form.createDiv({ cls: 'ert-time-form__actions' }) };
}

function entry(row: HTMLElement, id: string, value: string, onChange: (value: string) => void, placeholder?: string): TextComponent {
    const field = new TextComponent(row).setValue(value).onChange(onChange);
    if (placeholder) field.setPlaceholder(placeholder);
    field.inputEl.id = id;
    field.inputEl.addClass('ert-time-form__entry');
    return field;
}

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
        this.mountHeader({ title: t('sceneTime.modal.title'), subtitle: t('sceneTime.modal.subtitle'), badge: { text: t('sceneTime.modal.badge', { scene: this.file.basename }) } });
        const snapshot = this.service.snapshot(this.file, this.source());
        if (!snapshot) { contentEl.createEl('p', { text: t('sceneTime.errors.notScene') }); return; }
        const metadata = this.service.metadata(this.file)!;
        const planned = typeof metadata.Duration === 'string' ? parseDuration(metadata.Duration) : null;
        const body = contentEl.createDiv({ cls: 'ert-card-stack' });
        const summary = body.createDiv({ cls: 'ert-glass-card ert-sub-card ert-stack' });
        const estimate = snapshot.estimated !== snapshot.elapsed ? ` · ${t('sceneTime.modal.summaryEstimated', { estimated: elapsedLabel(snapshot.estimated) })}` : '';
        summary.createEl('strong', { text: `${t('sceneTime.modal.summaryConfirmed', { elapsed: elapsedLabel(snapshot.elapsed) })}${estimate} · ${t('sceneTime.modal.summaryCues', { count: snapshot.cues.length })}` });
        summary.createDiv({ cls: 'ert-time-help', text: t('sceneTime.modal.help') });
        if (planned !== null && snapshot.confirmed) {
            const remaining = planned / 60000 - snapshot.elapsed;
            summary.createDiv({ cls: remaining < 0 ? 'ert-time-over' : '', text: remaining < 0
                ? t('sceneTime.modal.overDuration', { over: elapsedLabel(-remaining), duration: elapsedLabel(planned / 60000) })
                : t('sceneTime.modal.remainingDuration', { duration: elapsedLabel(planned / 60000), remaining: elapsedLabel(remaining) }) });
        }
        if (snapshot.conflict) summary.createDiv({ cls: 'ert-time-over', text: t('sceneTime.modal.conflict') });
        const legend = summary.createDiv({ cls: 'ert-time-legend' });
        for (const [state, label] of [['detected', t('sceneTime.legend.detected')], ['confirmed', t('sceneTime.legend.confirmed')], ['manual', `[10h] ${t('sceneTime.legend.manual')}`],
            ['uncertain', `? ${t('sceneTime.legend.uncertain')}`], ['backward', t('sceneTime.legend.backward')], ['excluded', t('sceneTime.legend.excluded')]]) {
            const item = legend.createSpan({ cls: `ert-time-legend-item ert-time-${state}` });
            if (state === 'backward') setIcon(item.createSpan({ cls: 'ert-time-backward-icon' }), 'undo-2');
            item.createSpan({ text: label });
        }
        const eligible = snapshot.cues.filter(cue => !cue.decision && cue.suggestedMinutes !== null
            && (cue.kind === 'advance' || cue.kind === 'checkpoint'));
        new Setting(summary).setName(t('sceneTime.modal.confirmAllName'))
            .setDesc(t('sceneTime.modal.confirmAllDesc', { count: eligible.length }))
            .addButton(button => button.setButtonText(t('sceneTime.modal.confirmAllButton')).setDisabled(!eligible.length || !!this.service.error).onClick(async () => {
                button.setDisabled(true);
                try { await this.service.confirmAll(this.file, eligible.map(cue => cue.key)); this.render(); }
                catch (error) { new Notice(String(error)); button.setDisabled(false); }
            }));
        const help = body.createEl('details', { cls: 'ert-time-help' });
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
            heading.createSpan({ cls: 'ert-time-cue-meta', text: t('sceneTime.modal.cueMeta', { line: cue.line + 1, description: cueDescription(cue).replace(/ · /g, ' • ') }) });
            if (cue.key === focusKey) card.addClass('ert-time-selected');
            const context = card.createEl('details');
            context.open = cue.key === focusKey;
            context.createEl('summary', { text: t('sceneTime.modal.showParagraph') });
            const paragraph = context.createEl('p');
            paragraph.createSpan({ text: cue.context.slice(0, cue.contextOffset) });
            paragraph.createSpan({ cls: 'ert-time-context-match', text: cue.context.slice(cue.contextOffset, cue.contextOffset + cue.quote.length) });
            paragraph.createSpan({ text: cue.context.slice(cue.contextOffset + cue.quote.length) });
            const entryId = `ert-time-entry-${index}`;
            if (cue.kind === 'manual') {
                const setsClock = cue.decision?.action === 'clock';
                let duration = setsClock ? clockOfDay(cue.decision?.minutes ?? 0) : `${cue.decision?.minutes ?? 0} minutes`;
                const { row, actions } = formRow(card, setsClock ? t('sceneTime.modal.actionClock') : t('sceneTime.modal.manualName'), entryId, true);
                entry(row, entryId, duration, value => { duration = value; });
                new ButtonComponent(actions).setButtonText(t('common.save')).setCta().onClick(async () => {
                    let decision: TimeDecision;
                    if (setsClock) {
                        const minutes = parseClockText(duration);
                        if (minutes === null) { new Notice(t('sceneTime.modal.invalidClock')); return; }
                        decision = { action: 'clock', minutes };
                    } else {
                        const ms = parseDuration(duration);
                        if (ms === null || !Number.isFinite(ms) || ms <= 0) { new Notice(t('sceneTime.modal.positiveDuration')); return; }
                        decision = { action: 'add', minutes: ms / 60000 };
                    }
                    try { await this.service.decide(this.file, cue.key, decision); this.render(cue.key); }
                    catch (error) { new Notice(String(error)); }
                });
                new ButtonComponent(actions).setButtonText(t('sceneTime.modal.removeAssignment')).onClick(async () => {
                    try { await this.service.removeManualTime(this.file, cue.key); this.render(); }
                    catch (error) { new Notice(String(error)); }
                });
                continue;
            }
            if (cue.decision?.action === 'exclude') {
                new Setting(card).addButton(button => button.setButtonText(t('sceneTime.modal.restoreCue')).setDisabled(!!this.service.error).onClick(async () => {
                    button.setDisabled(true);
                    try { await this.service.decide(this.file, cue.key, null); this.render(cue.key); }
                    catch (error) { new Notice(String(error)); button.setDisabled(false); }
                }));
                continue;
            }
            let action: TimeDecision['action'] = cue.decision?.action || (cue.kind === 'backward' ? 'exclude' : cue.kind === 'checkpoint' ? 'checkpoint' : cue.kind === 'clock' ? 'clock' : 'add');
            const minutes = cue.decision?.minutes ?? cue.suggestedMinutes;
            // A clock reading is typed as a time of day; durations as an amount.
            // The time the clock landed on for a clock word ("at nine" after an afternoon is 9p).
            const reading = cue.decision?.action === 'clock' ? cue.decision.minutes
                : cue.kind === 'clock' ? (typeof cue.clockMinutes === 'number' ? cue.clockMinutes : readClockQuote(cue.quote)?.minutes ?? null) : null;
            let duration = action === 'clock' ? (reading === null ? '' : clockOfDay(reading))
                : minutes === null ? '' : minutes < 1 ? `${Number((minutes * 60).toFixed(6))} seconds`
                    : minutes % 60 === 0 ? `${minutes / 60} hours` : `${Number(minutes.toFixed(6))} minutes`;
            const { row, actions } = formRow(card, t('sceneTime.modal.contribution'), entryId, false);
            const choice = new DropdownComponent(row).addOption('add', t('sceneTime.modal.actionAdd')).addOption('checkpoint', t('sceneTime.modal.actionCheckpoint'))
                .addOption('clock', t('sceneTime.modal.actionClock')).addOption('exclude', t('sceneTime.modal.exclude'))
                .setValue(action).onChange(value => { action = value as TimeDecision['action']; });
            choice.selectEl.addClass('ert-time-form__choice');
            entry(row, entryId, duration, value => { duration = value; }, t('sceneTime.modal.contributionPlaceholder'));
            const confirm = new ButtonComponent(actions);
            confirm.setButtonText(t('sceneTime.modal.confirm')).setCta().setDisabled(!!this.service.error).onClick(async () => {
                const button = confirm;
                let decision: TimeDecision;
                if (action === 'clock') {
                    const clock = parseClockText(duration);
                    if (clock === null) { new Notice(t('sceneTime.modal.invalidClock')); return; }
                    decision = { action, minutes: clock };
                } else {
                    const ms = action === 'exclude' ? 0 : parseDuration(duration);
                    if (ms === null || !Number.isFinite(ms) || ms < 0) { new Notice(t('sceneTime.modal.invalidDuration')); return; }
                    decision = { action, minutes: ms / 60000 };
                }
                button.setDisabled(true);
                try {
                    await this.service.decide(this.file, cue.key, decision);
                    this.render();
                } catch (error) { new Notice(String(error)); button.setDisabled(false); }
            });
            const exclude = new ButtonComponent(actions);
            exclude.setButtonText(t('sceneTime.modal.exclude')).setDisabled(!!this.service.error).onClick(async () => {
                exclude.setDisabled(true);
                try { await this.service.decide(this.file, cue.key, { action: 'exclude', minutes: 0 }); this.render(cue.key); }
                catch (error) { new Notice(String(error)); exclude.setDisabled(false); }
            });
            if (cue.decision) new ButtonComponent(actions).setButtonText(t('sceneTime.modal.clearConfirmation')).onClick(async () => {
                try { await this.service.decide(this.file, cue.key, null); this.render(); }
                catch (error) { new Notice(String(error)); }
            });
            if (cue.decision && cue.clockLabel && cue.clockMinutes !== undefined) {
                card.createDiv({ text: t('sceneTime.modal.clockAfter', { clock: cue.clockLabel }) });
            }

        }
        contentEl.querySelector('.ert-time-selected')?.scrollIntoView({ block: 'nearest' });
    }
}
