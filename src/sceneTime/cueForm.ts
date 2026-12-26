import { ButtonComponent, DropdownComponent, Notice, TextComponent, type TFile } from 'obsidian';
import { parseDuration } from '../utils/date';
import { setAccessibleLabel } from '../utils/domTooltip';
import { clockOfDay, parseClockText, readClockQuote, type ResolvedCue, type TimeDecision } from './model';
import type { SceneTimeService } from './SceneTimeService';
import { t } from '../i18n';

/**
 * An amount as the author types it, in the largest unit that fits: "1 second", "40 minutes", "2 hours", "3 weeks",
 * "1.5 years". Years and months match parseDuration's average lengths, so the text reads back to the same minutes.
 */
export function amountText(minutes: number): string {
    const plural = (value: number, one: string, many: string): string => `${value} ${value === 1 ? one : many}`;
    if (minutes < 1) return plural(Number((minutes * 60).toFixed(6)), 'second', 'seconds');
    const units: [number, string, string, number][] = [
        [365.25 * 1440, 'year', 'years', 10], [30.44 * 1440, 'month', 'months', 10],
        [10080, 'week', 'weeks', 1], [1440, 'day', 'days', 1], [60, 'hour', 'hours', 1],
    ];
    for (const [size, one, many, steps] of units) {
        const value = minutes / size;
        if (value >= 1 && Math.abs(Math.round(value * steps) - value * steps) < 1e-6) return plural(Math.round(value * steps) / steps, one, many);
    }
    return plural(Number(minutes.toFixed(6)), 'minute', 'minutes');
}

/** Called after a decision is saved; `key` names the phrase to keep in view, if any. */
export type CueDecided = (key?: string) => void;

/**
 * One phrase's controls, shared by the Scene time window and the popover a time mark opens: how it counts and the
 * amount on one row, the buttons under it. A narrow window stacks the row (see scene-time-ruler.css).
 */
export function renderCueForm(parent: HTMLElement, service: SceneTimeService, file: TFile, cue: ResolvedCue, entryId: string, decided: CueDecided): void {
    const blocked = !!service.error;
    const save = async (button: ButtonComponent, decision: TimeDecision | null, keep?: string): Promise<void> => {
        button.setDisabled(true);
        try { await service.decide(file, cue.key, decision); decided(keep); }
        catch (error) { new Notice(String(error)); button.setDisabled(false); }
    };
    const form = parent.createDiv({ cls: 'ert-time-form' });
    const row = form.createDiv({ cls: 'ert-time-form__row' });
    const actions = form.createDiv({ cls: 'ert-time-form__actions' });

    if (cue.kind === 'manual') {
        const setsClock = cue.decision?.action === 'clock';
        row.addClass('is-entry-only');
        row.createEl('label', { cls: 'ert-time-form__label', text: setsClock ? t('sceneTime.modal.actionClock') : t('sceneTime.modal.manualName'), attr: { for: entryId } });
        let typed = setsClock ? clockOfDay(cue.decision?.minutes ?? 0) : amountText(cue.decision?.minutes ?? 0); // SAFE: a cue the author has not set yet opens at zero
        entryField(row, entryId, typed, value => { typed = value; });
        const saveButton = new ButtonComponent(actions).setButtonText(t('common.save')).setCta().setDisabled(blocked);
        saveButton.onClick(async () => {
            if (setsClock) {
                const minutes = parseClockText(typed);
                if (minutes === null) { new Notice(t('sceneTime.modal.invalidClock')); return; }
                await save(saveButton, { action: 'clock', minutes }, cue.key);
                return;
            }
            const ms = parseDuration(typed);
            if (ms === null || !Number.isFinite(ms) || ms <= 0) { new Notice(t('sceneTime.modal.positiveDuration')); return; }
            await save(saveButton, { action: 'add', minutes: ms / 60000 }, cue.key);
        });
        const remove = new ButtonComponent(actions).setButtonText(t('sceneTime.modal.removeAssignment')).setDisabled(blocked);
        remove.onClick(async () => {
            remove.setDisabled(true);
            try { await service.removeManualTime(file, cue.key); decided(); }
            catch (error) { new Notice(String(error)); remove.setDisabled(false); }
        });
        return;
    }

    if (cue.decision?.action === 'exclude') {
        row.remove();
        const restore = new ButtonComponent(actions).setButtonText(t('sceneTime.modal.restoreCue')).setDisabled(blocked);
        restore.onClick(() => save(restore, null, cue.key));
        return;
    }

    // A phrase that points back in time ("three weeks ago") is usually a memory: Exclude is the main button.
    const pointsBack = cue.kind === 'backward' && !cue.decision;
    let action: Exclude<TimeDecision['action'], 'exclude' | 'zone'> = cue.decision?.action === 'checkpoint' || cue.decision?.action === 'clock' || cue.decision?.action === 'add'
        ? cue.decision.action : cue.kind === 'checkpoint' ? 'checkpoint' : cue.kind === 'clock' ? 'clock' : 'add';
    const minutes = cue.decision?.minutes ?? cue.suggestedMinutes;
    // A clock reading is typed as a time of day ("at nine" after an afternoon is 9p); a duration as an amount.
    const reading = cue.decision?.action === 'clock' ? cue.decision.minutes
        : cue.kind === 'clock' ? (typeof cue.clockMinutes === 'number' ? cue.clockMinutes : readClockQuote(cue.quote)?.minutes ?? null) : null;
    let typed = action === 'clock' ? (reading === null ? '' : clockOfDay(reading)) : minutes === null ? '' : amountText(minutes);
    row.addClass('is-choice-only');
    const choice = new DropdownComponent(row).addOption('add', t('sceneTime.modal.actionAdd')).addOption('checkpoint', t('sceneTime.modal.actionCheckpoint'))
        .addOption('clock', t('sceneTime.modal.actionClock'))
        .setValue(action).onChange(value => { action = value as typeof action; }); // SAFE: the dropdown offers only these three actions.
    choice.selectEl.addClass('ert-time-form__choice');
    setAccessibleLabel(choice.selectEl, t('sceneTime.modal.contribution'));
    entryField(row, entryId, typed, value => { typed = value; }, t('sceneTime.modal.contributionPlaceholder'));

    const confirm = new ButtonComponent(actions).setButtonText(t('sceneTime.modal.confirm')).setDisabled(blocked);
    confirm.onClick(async () => {
        if (action === 'clock') {
            const clock = parseClockText(typed);
            if (clock === null) { new Notice(t('sceneTime.modal.invalidClock')); return; }
            await save(confirm, { action, minutes: clock });
            return;
        }
        const ms = parseDuration(typed);
        if (ms === null || !Number.isFinite(ms) || ms < 0) { new Notice(t('sceneTime.modal.invalidDuration')); return; }
        await save(confirm, { action, minutes: ms / 60000 });
    });
    const exclude = new ButtonComponent(actions).setButtonText(t('sceneTime.modal.exclude')).setDisabled(blocked);
    exclude.onClick(() => save(exclude, { action: 'exclude', minutes: 0 }, cue.key));
    (pointsBack ? exclude : confirm).setCta();
    if (cue.decision) {
        const clear = new ButtonComponent(actions).setButtonText(t('sceneTime.modal.clearConfirmation')).setDisabled(blocked);
        clear.onClick(() => save(clear, null));
    }
    if (cue.decision && cue.clockLabel && cue.clockMinutes !== undefined) {
        form.createDiv({ cls: 'ert-time-form__note', text: t('sceneTime.modal.clockAfter', { clock: cue.clockLabel }) });
    }
}

function entryField(row: HTMLElement, id: string, value: string, onChange: (value: string) => void, placeholder?: string): TextComponent {
    const field = new TextComponent(row).setValue(value).onChange(onChange);
    if (placeholder) field.setPlaceholder(placeholder);
    field.inputEl.id = id;
    field.inputEl.addClass('ert-time-form__entry');
    return field;
}
