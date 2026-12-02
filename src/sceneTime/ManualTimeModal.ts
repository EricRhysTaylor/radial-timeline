import { ButtonComponent, DropdownComponent, Notice, TextComponent, type Editor, type MarkdownView, type TFile } from 'obsidian';
import { openCuePopover } from './SceneTimePopover';
import { ErtModal } from '../ui/ErtModal';
import { parseDuration } from '../utils/date';
import { parseClockText } from './model';
import type { SceneTimeService } from './SceneTimeService';
import { t } from '../i18n';

class ManualTimeModal extends ErtModal {
    constructor(private service: SceneTimeService, private file: TFile,
        private source: string, private quote: string) { super(service.plugin.app); }
    onOpen(): void {
        this.contentEl.empty();
        this.applyShell({ shellClasses: ['ert-modal--scene-time-assign'], containerClasses: ['ert-manuscript-surface', 'ert-time-assign'] });
        this.mountHeader({ title: t('sceneTime.manual.title'), subtitle: t('sceneTime.manual.subtitle') });
        // The paragraph the time belongs to, set off as a quote. A long one scrolls inside the block.
        const quote = this.contentEl.createEl('blockquote', { cls: 'ert-time-assign__quote', text: this.quote });
        // While more of the paragraph is below, its last visible line fades out.
        const fade = (): void => { quote.toggleClass('is-clipped', quote.scrollTop + quote.clientHeight < quote.scrollHeight - 2); };
        quote.addEventListener('scroll', fade);
        window.requestAnimationFrame(fade);

        let entry = '';
        let action: 'add' | 'clock' = 'add';
        // One row: label, choice, amount. It stacks on a narrow window (see scene-time-ruler.css).
        const row = this.contentEl.createDiv({ cls: 'ert-time-form' }).createDiv({ cls: 'ert-time-form__row' });
        const label = row.createEl('label', { cls: 'ert-time-form__label', text: t('sceneTime.manual.choiceName') });
        const choice = new DropdownComponent(row)
            .addOption('add', t('sceneTime.manual.choiceAdd'))
            .addOption('clock', t('sceneTime.manual.choiceClock'))
            .setValue(action);
        const field = new TextComponent(row).setPlaceholder(t('sceneTime.manual.elapsedPlaceholder')).onChange(value => { entry = value; });
        field.inputEl.id = 'ert-time-assign-entry';
        field.inputEl.addClass('ert-time-form__entry');
        choice.selectEl.addClass('ert-time-form__choice');
        label.htmlFor = field.inputEl.id;
        choice.onChange(value => {
            action = value === 'clock' ? 'clock' : 'add';
            field.setPlaceholder(t(action === 'clock' ? 'sceneTime.manual.clockPlaceholder' : 'sceneTime.manual.elapsedPlaceholder'));
        });

        const actions = this.mountActions();
        const assign = new ButtonComponent(actions).setButtonText(t('sceneTime.manual.assignButton')).setCta();
        assign.onClick(async () => {
            let minutes: number;
            if (action === 'clock') {
                const reading = parseClockText(entry);
                if (reading === null) { new Notice(t('sceneTime.manual.invalidClock')); return; }
                minutes = reading;
            } else {
                const ms = parseDuration(entry);
                if (ms === null || !Number.isFinite(ms) || ms <= 0) { new Notice(t('sceneTime.manual.invalidDuration')); return; }
                minutes = ms / 60000;
            }
            assign.setDisabled(true);
            try { await this.service.assignSelection(this.file, this.source, this.quote, minutes, action); this.close(); }
            catch (error) { new Notice(String(error)); assign.setDisabled(false); }
        });
        new ButtonComponent(actions).setButtonText(t('common.cancel')).onClick(() => this.close());
        field.inputEl.focus();
    }

    onClose(): void {
        this.contentEl.empty();
    }
}

export function registerManualTime(service: SceneTimeService): void {
    const eligible = (editor: Editor, view: MarkdownView): boolean => !!view.file && !!service.metadata(view.file)
        && !!editor.getSelection().trim() && !/[\r\n]/.test(editor.getSelection());
    const open = (editor: Editor, view: MarkdownView): void => {
        if (view.file) new ManualTimeModal(service, view.file, editor.getValue(), editor.getSelection()).open();
    };
    service.plugin.addCommand({ id: 'assign-scene-time', name: t('commands.assignSceneTime'),
        editorCheckCallback: (checking, editor, context) => {
            if (!('getViewData' in context) || !eligible(editor, context)) return false;
            if (!checking) open(editor, context);
            return true;
        } });
}

/** A click beside a paragraph: a paragraph with a time phrase opens that phrase's popover, any other assigns time. */
export function openSceneLineTime(service: SceneTimeService, file: TFile, source: () => string, line: number, anchor: HTMLElement): void {
    const text = source();
    const snapshot = service.snapshot(file, text);
    if (!snapshot?.proseLines.has(line) || service.plugin.settings.showSceneTimeCueBar === false) return;
    const cue = snapshot.cues.find(item => item.line === line);
    if (cue) openCuePopover(service, file, source, cue.key, anchor);
    else new ManualTimeModal(service, file, text, text.split('\n')[line].trim()).open();
}
