import { ButtonComponent, DropdownComponent, Setting as Settings, TextComponent, TextAreaComponent, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../../main';
import type { InquiryPromptConfig, InquiryPromptSlot } from '../../../types/settings';
import { setAccessibleLabel, setTooltip } from '../../../utils/domTooltip';
import { confirmWithErtModal } from '../../../modals/ErtConfirmModal';
import { replayTransientClass } from '../../../utils/domClassEffects';
import { t } from '../../../i18n';
import { ERT_CLASSES } from '../../../ui/classes';
import {
    createCanonicalPromptSlotById,
    getCanonicalQuestionForSlot,
    getInquiryPromptSlotState,
    getPromptSlotQuestion,
    isCanonicalPromptSlot,
    normalizeInquiryPromptConfig,
    replaceCanonicalPromptSlots,
    syncCanonicalPromptSlot
} from '../../../inquiry/prompts';
import type { InquiryZone } from '../../../inquiry/state';
import {
    ALL_CANONICAL_QUESTIONS,
    groupCanonicalQuestionsByZone,
    type InquiryCanonicalQuestionDefinition
} from '../../../inquiry/questions/canonicalQuestions';

type Draft = { label: string; question: string; template: string };

export interface QuestionSession {
    workspace?: 'questions' | 'sources';
    zone?: InquiryZone;
    drafts: Map<string, Draft>;
}

/** One zone is visible. Unsaved edits stay with the question across navigation and reordering. */
export function renderQuestionLibrary(plugin: RadialTimelinePlugin, targetEl: HTMLElement, count: HTMLElement, session: QuestionSession): void {
    const promptContainer = targetEl.createDiv({ cls: 'ert-settings-inquiry-library' });
    const allCanonicalByZone = groupCanonicalQuestionsByZone(ALL_CANONICAL_QUESTIONS);
    const zones: InquiryZone[] = ['setup', 'pressure', 'payoff'];
    const canonicalRowRefs = new Map<string, HTMLElement>();
    const { drafts } = session;
    session.zone ??= 'setup';

    let promptConfig: InquiryPromptConfig = normalizeInquiryPromptConfig(plugin.settings.inquiryPromptConfig);
    const zoneLabels: Record<InquiryZone, string> = {
        setup: t('settings.inquiry.zone.setup'),
        pressure: t('settings.inquiry.zone.pressure'),
        payoff: t('settings.inquiry.zone.payoff')
    };
    const zoneIcons: Record<InquiryZone, string> = {
        setup: 'sprout',
        pressure: 'gauge',
        payoff: 'target'
    };

    const createCustomSlot = (zone: InquiryZone): InquiryPromptSlot => ({
        id: `custom-${zone}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        label: '',
        question: '',
        enabled: true,
        builtIn: false,
        canonical: undefined
    });

    const getSlotList = (zone: InquiryZone): InquiryPromptSlot[] => promptConfig[zone];

    const savePromptConfig = async (next: InquiryPromptConfig) => {
        const normalized = normalizeInquiryPromptConfig(next);
        plugin.settings.inquiryPromptConfig = normalized;
        promptConfig = normalized;
        await plugin.saveSettings();
        plugin.getInquiryService().notifyPromptSettingsChanged();
    };

    const removeSlot = async (zone: InquiryZone, slotIndex: number) => {
        if (slotIndex === 0) return;
        const slots = getSlotList(zone);
        const target = slots[slotIndex];
        if (!target) return;
        drafts.delete(target.id);
        const nextSlots = slots.filter((_, idx) => idx !== slotIndex);
        await savePromptConfig({ ...promptConfig, [zone]: nextSlots });
        render();
    };

    const getSelectableCanonicalQuestions = (zone: InquiryZone): InquiryCanonicalQuestionDefinition[] =>
        [...allCanonicalByZone[zone]].sort((left, right) => left.defaultOrder - right.defaultOrder);

    const getZoneSlotCapacity = (zone: InquiryZone): number => allCanonicalByZone[zone].length;

    const findCanonicalSlotIndex = (
        zone: InquiryZone,
        canonicalId: string,
        excludeIndex?: number
    ): number => getSlotList(zone).findIndex((slot, idx) =>
        idx !== excludeIndex && getCanonicalQuestionForSlot(slot)?.id === canonicalId);

    const getCanonicalOptionLabel = (
        question: InquiryCanonicalQuestionDefinition,
        zone: InquiryZone,
        excludeIndex?: number
    ): string => {
        const parts = [question.label];
        const existingIndex = findCanonicalSlotIndex(zone, question.id, excludeIndex);
        if (existingIndex !== -1) {
            parts.push(`#${existingIndex + 1}`);
            parts.push(t('settings.inquiry.prompts.alreadyAddedTag'));
        }
        return parts.join(' · ');
    };

    const focusCanonicalQuestionRow = (
        zone: InquiryZone,
        canonicalId: string,
        message = t('settings.inquiry.prompts.alreadyAdded')
    ): boolean => {
        if (zone !== session.zone) {
            session.zone = zone;
            render();
        }
        const row = canonicalRowRefs.get(canonicalId);
        if (!row) return false;
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        replayTransientClass(row, 'ert-settings-inquiry-prompt-row--focusflash', { durationMs: 1800 });
        new Notice(message);
        return true;
    };

    const openReplacementConfirm = (options: {
        title: string;
        subtitle: string;
        warning?: string;
        confirmText: string;
    }): Promise<boolean> => {
        return confirmWithErtModal(plugin.app, {
            title: options.title,
            message: [options.subtitle, options.warning].filter(Boolean).join(' '),
            confirmText: options.confirmText,
            cancelText: t('settings.inquiry.modal.cancel')
        });
    };

    const confirmCanonicalReplacement = (nextLabel: string): Promise<boolean> => {
        const overwrittenSlots = zones
            .flatMap(zone => getSlotList(zone))
            .filter(slot => getInquiryPromptSlotState(slot) !== 'empty');
        if (!overwrittenSlots.length) return Promise.resolve(true);

        const customizedCount = overwrittenSlots
            .filter(slot => getInquiryPromptSlotState(slot) === 'customized')
            .length;
        const subtitle = customizedCount > 0
            ? t('inquiry.settingsExtra.loadCanonicalSubtitleCustomized', { label: nextLabel })
            : t('inquiry.settingsExtra.loadCanonicalSubtitleCurrent', { label: nextLabel });
        const warning = customizedCount === 1
            ? t('inquiry.settingsExtra.replaceCustomWarningOne')
            : customizedCount > 1
                ? t('inquiry.settingsExtra.replaceCustomWarningMany')
                : undefined;
        return openReplacementConfirm({
            title: customizedCount > 0 ? t('inquiry.settingsExtra.replaceCustomizedQuestionsTitle') : t('inquiry.settingsExtra.replaceQuestionsTitle'),
            subtitle,
            warning: [warning, drafts.size ? t('ui.inquirySection.replaceDrafts') : ''].filter(Boolean).join(' '),
            confirmText: t('inquiry.settingsExtra.replaceQuestionsConfirm')
        });
    };

    const confirmSlotCanonicalReplacement = async (
        slot: InquiryPromptSlot | undefined,
        nextQuestion: InquiryCanonicalQuestionDefinition
    ): Promise<boolean> => {
        const slotState = getInquiryPromptSlotState(slot);
        if (slotState === 'empty') return true;
        if (slotState === 'customized') {
            return openReplacementConfirm({
                title: t('inquiry.settingsExtra.replaceCustomTitle'),
                subtitle: t('inquiry.settingsExtra.replaceCustomSubtitle', { label: nextQuestion.label }),
                warning: t('inquiry.settingsExtra.replaceCustomWarningOne'),
                confirmText: t('inquiry.settingsExtra.replaceCustomConfirm')
            });
        }
        return openReplacementConfirm({
            title: t('inquiry.settingsExtra.replaceCanonicalTitle'),
            subtitle: t('inquiry.settingsExtra.replaceCanonicalSubtitle', { label: nextQuestion.label }),
            confirmText: t('inquiry.settingsExtra.replaceCustomConfirm')
        });
    };

    const loadCanonicalSet = async () => {
        const nextLabel = t('inquiry.settingsExtra.fullProSetLabel');
        const confirmed = await confirmCanonicalReplacement(nextLabel);
        if (!confirmed) return;
        drafts.clear();
        await savePromptConfig(replaceCanonicalPromptSlots(promptConfig, 'full-signature'));
        new Notice(t('inquiry.notice.coreSetLoaded', { label: nextLabel }));
        render();
    };

    const reorderSlots = async (
        zone: InquiryZone,
        fromIndex: number,
        toIndex: number
    ) => {
        if (fromIndex === toIndex) return;
        const slots = getSlotList(zone);
        if (fromIndex < 0 || fromIndex >= slots.length || toIndex < 0 || toIndex >= slots.length) return;
        const nextSlots = [...slots];
        const [moved] = nextSlots.splice(fromIndex, 1);
        nextSlots.splice(toIndex, 0, moved);
        await savePromptConfig({ ...promptConfig, [zone]: nextSlots });
        render();
    };

    const createPromptRowDragPreview = (event: DragEvent, row: HTMLElement): (() => void) => {
        if (!event.dataTransfer) return () => undefined;
        const rect = row.getBoundingClientRect();
        const preview = row.cloneNode(true) as HTMLElement;
        preview.addClass('ert-settings-inquiry-prompt-row--dragPreview');
        preview.removeClass('is-dragging');
        preview.style.setProperty('--ert-inquiry-drag-preview-width', `${Math.ceil(rect.width)}px`);
        preview.style.setProperty('--ert-inquiry-drag-preview-height', `${Math.ceil(rect.height)}px`);
        row.ownerDocument.body.appendChild(preview);

        const offsetX = event.clientX > 0 ? Math.max(24, event.clientX - rect.left) : 28;
        const offsetY = event.clientY > 0 ? Math.max(20, event.clientY - rect.top) : 28;
        event.dataTransfer.setDragImage(preview, offsetX, offsetY);

        return () => {
            window.setTimeout(() => preview.remove(), 0);
        };
    };

    const clearPromptRowDragState = (
        dragState: {
            index: number | null;
            sourceRow: HTMLElement | null;
                clearDragPreview?: () => void;
        },
        listEl: HTMLElement
    ) => {
        listEl.querySelectorAll('.ert-settings-inquiry-prompt-row.is-dragover').forEach(target => {
            target.removeClass('is-dragover');
        });
        dragState.sourceRow?.removeClass('is-dragging');
        dragState.sourceRow?.removeClass('is-dragover');
        dragState.sourceRow = null;
        dragState.clearDragPreview?.();
        dragState.clearDragPreview = undefined;
    };

    const iconButton = (host: HTMLElement, icon: string, label: string, click: () => void) => {
        const button = host.createEl('button', { cls: ERT_CLASSES.ICON_BTN, attr: { type: 'button' } });
        setIcon(button, icon);
        setAccessibleLabel(button, label);
        setTooltip(button, label);
        button.onclick = click;
    };

    const renderEditor = (host: HTMLElement, zone: InquiryZone, key: string, draft: Draft, slot?: InquiryPromptSlot) => {
        const form = host.createDiv({ cls: 'ert-settings-inquiry-editor' });
        const fields = form.createDiv({ cls: 'ert-settings-inquiry-toolbar' });
        const label = new TextComponent(fields).setPlaceholder(t('settings.inquiry.prompts.labelPlaceholder')).setValue(draft.label);
        const picker = new DropdownComponent(fields);
        picker.addOption('', slot ? t('settings.inquiry.prompts.replaceWithTemplate') : t('ui.inquirySection.choose'));
        for (const item of getSelectableCanonicalQuestions(zone)) {
            const index = slot && getSlotList(zone).indexOf(slot);
            if (!slot && findCanonicalSlotIndex(zone, item.id) !== -1) continue;
            picker.addOption(item.id, getCanonicalOptionLabel(item, zone, index));
        }
        picker.setValue(draft.template);
        const question = new TextAreaComponent(form).setPlaceholder(t('settings.inquiry.prompts.questionPlaceholder')).setValue(draft.question);
        question.inputEl.rows = 3;
        setAccessibleLabel(label.inputEl, t('settings.inquiry.prompts.labelPlaceholder'));
        setAccessibleLabel(question.inputEl, t('settings.inquiry.prompts.questionPlaceholder'));
        setAccessibleLabel(picker.selectEl, t('ui.inquirySection.choose'));
        const hint = form.createDiv({ cls: 'setting-item-description' });
        const footer = form.createDiv({ cls: 'ert-settings-inquiry-footer' });
        const original = allCanonicalByZone[zone].find(item => slot?.id === `custom-${zone}-${item.id}-converted`);
        if (original) {
            iconButton(footer, 'rotate-ccw', t('settings.inquiry.prompts.resetToCanonical'), () => {
                picker.setValue(original.id);
                selectTemplate(original.id);
            });
        }
        new ButtonComponent(footer).setButtonText(t('settings.inquiry.modal.cancel')).onClick(() => {
            drafts.delete(key);
            render();
        });
        const commit = new ButtonComponent(footer).setCta();
        const sync = () => {
            const template = allCanonicalByZone[zone].find(item => item.id === draft.template);
            label.setDisabled(!!template);
            question.setDisabled(!!template);
            const copy = slot && isCanonicalPromptSlot(slot) && !template
                && getSlotList(zone).filter(isCanonicalPromptSlot).length === 1
                && (draft.label.trim() !== (slot.label ?? '').trim() || draft.question.trim() !== slot.question.trim());
            hint.setText(template?.standardPrompt ?? (copy ? t('ui.inquirySection.copyHint') : ''));
            commit.setButtonText(copy ? t('ui.inquirySection.copy') : slot ? t('ui.inquirySection.done') : t('settings.inquiry.prompts.addQuestion'));
            commit.setDisabled(!template && (!draft.question.trim() || (!!copy && getSlotList(zone).length >= getZoneSlotCapacity(zone))));
        };
        const selectTemplate = (id: string) => {
            const index = slot && getSlotList(zone).indexOf(slot);
            if (id && findCanonicalSlotIndex(zone, id, index) !== -1) {
                focusCanonicalQuestionRow(zone, id);
                picker.setValue(draft.template);
                return;
            }
            draft.template = id;
            sync();
        };
        label.onChange(value => { draft.label = value; sync(); });
        question.onChange(value => { draft.question = value; sync(); });
        picker.onChange(selectTemplate);
        sync();
        commit.onClick(async () => {
            const slots = [...getSlotList(zone)];
            const index = slot ? slots.indexOf(slot) : slots.length;
            if (index === -1) return;
            if (draft.template) {
                if (findCanonicalSlotIndex(zone, draft.template, index) !== -1) {
                    focusCanonicalQuestionRow(zone, draft.template);
                    return;
                }
                const next = createCanonicalPromptSlotById(draft.template);
                const template = next && getCanonicalQuestionForSlot(next);
                if (!next || !template || !(await confirmSlotCanonicalReplacement(slot, template))) return;
                slots[index] = next;
            } else {
                if (!draft.question.trim()) return;
                const next = syncCanonicalPromptSlot({
                    ...(slot ?? createCustomSlot(zone)), label: draft.label.trim(), question: draft.question.trim()
                });
                if (slots.some((item, i) => i !== index && item.id === next.id)) next.id = createCustomSlot(zone).id;
                // Preserve the final template explicitly. Normalization restores a starter
                // when a zone contains only custom questions.
                if (slot && isCanonicalPromptSlot(slot) && !isCanonicalPromptSlot(next)
                    && slots.filter(isCanonicalPromptSlot).length === 1) slots.push(next);
                else slots[index] = next;
            }
            const normalized = normalizeInquiryPromptConfig({ ...promptConfig, [zone]: slots });
            if (normalized[zone].length > Math.max(getZoneSlotCapacity(zone), getSlotList(zone).length)) {
                new Notice(t('settings.inquiry.prompts.zoneFullNote'));
                return;
            }
            commit.setDisabled(true);
            await savePromptConfig(normalized);
            drafts.delete(key);
            render();
        });
    };

    const renderRows = (list: HTMLElement, zone: InquiryZone, slots: InquiryPromptSlot[]) => {
        const dragState = { index: null as number | null, sourceRow: null as HTMLElement | null,
            clearDragPreview: undefined as (() => void) | undefined };
        slots.forEach((slot, slotIndex) => {
            const row = list.createDiv({ cls: 'ert-settings-inquiry-prompt-row' });
            const canonical = getCanonicalQuestionForSlot(slot);
            if (canonical) canonicalRowRefs.set(canonical.id, row);
            const dragHandle = row.createDiv({ cls: 'ert-drag-handle' });
            dragHandle.draggable = true;
            setIcon(dragHandle, 'grip-vertical');
            setTooltip(dragHandle, t('settings.inquiry.prompts.dragToReorder'));
            row.createSpan({ cls: 'ert-settings-inquiry-index', text: String(slotIndex + 1) });
            const content = row.createDiv({ cls: 'ert-settings-inquiry-question' });
            const draft = drafts.get(slot.id);
            if (draft) {
                renderEditor(content, zone, slot.id, draft, slot);
            } else {
                const body = getPromptSlotQuestion(slot);
                content.createEl('strong', { text: slot.label || body });
                if (slot.label) content.createDiv({ cls: 'setting-item-description', text: body });
                row.createSpan({ cls: 'ert-settings-inquiry-kind', text: canonical ? t('ui.inquirySection.template') : t('ui.inquirySection.custom') });
                const actions = row.createDiv({ cls: ERT_CLASSES.ICON_BTN_GROUP });
                iconButton(actions, 'pencil', t('ui.inquirySection.edit'), () => {
                    drafts.set(slot.id, { label: slot.label ?? '', question: body, template: '' });
                    render();
                });
                if (slotIndex > 0) iconButton(actions, 'trash', t('settings.inquiry.prompts.deleteQuestion'), () => void removeSlot(zone, slotIndex));
            }
            dragHandle.ondragstart = event => {
                dragState.index = slotIndex;
                dragState.sourceRow = row;
                row.addClass('is-dragging');
                event.dataTransfer?.setData('text/plain', String(slotIndex));
                dragState.clearDragPreview = createPromptRowDragPreview(event, row);
            };
            dragHandle.ondragend = () => {
                clearPromptRowDragState(dragState, list);
                dragState.index = null;
            };
            row.ondragover = event => {
                if (dragState.index === null) return;
                event.preventDefault();
                row.addClass('is-dragover');
            };
            row.ondragleave = () => row.removeClass('is-dragover');
            row.ondrop = event => {
                if (dragState.index === null) return;
                event.preventDefault();
                const from = dragState.index;
                clearPromptRowDragState(dragState, list);
                dragState.index = null;
                void reorderSlots(zone, from, slotIndex);
            };
        });
    };

    const render = () => {
        promptContainer.empty();
        canonicalRowRefs.clear();
        const all = zones.flatMap(getSlotList);
        const custom = all.filter(slot => getInquiryPromptSlotState(slot) === 'customized').length;
        count.setText(String(all.length));
        const description = [t('ui.inquirySection.count', { total: all.length })];
        if (custom) description.push(t('ui.inquirySection.customCount', { count: custom }));
        new Settings(promptContainer)
            .setName(t('ui.inquirySection.library'))
            .setDesc(description.join(' · '))
            .addButton(button => button.setButtonText(t('settings.inquiry.canonicalLibrary.loadFullProSet'))
                .onClick(loadCanonicalSet));
        const toolbar = promptContainer.createDiv({ cls: 'ert-settings-inquiry-toolbar' });
        const group = toolbar.createDiv({ cls: 'ert-settings-inquiry-zones' });
        for (const zone of zones) {
            const button = group.createEl('button', { cls: `ert-settings-inquiry-${zone}`, attr: { 'aria-pressed': String(session.zone === zone) } });
            setIcon(button.createSpan(), zoneIcons[zone]);
            button.createSpan({ text: zoneLabels[zone] });
            button.createSpan({ cls: 'ert-settings-inquiry-count', text: String(getSlotList(zone).length) });
            button.onclick = () => {
                session.zone = zone;
                render();
            };
        }
        const zone = session.zone ?? 'setup';
        const slots = getSlotList(zone);
        const key = `add-${zone}`;
        const draft = drafts.get(key);
        const full = slots.length >= getZoneSlotCapacity(zone);
        const add = new ButtonComponent(toolbar).setButtonText('+ ' + t('settings.inquiry.prompts.addQuestion'))
            .setDisabled(full || !!draft).onClick(() => {
                drafts.set(key, { label: '', question: '', template: '' });
                render();
            });
        if (full) setTooltip(add.buttonEl, t('settings.inquiry.prompts.zoneFullNote'));
        const banner = promptContainer.createDiv({ cls: 'ert-settings-inquiry-banner' });
        banner.createEl('strong', { text: zoneLabels[zone] });
        const descriptions = {
            setup: t('ui.inquirySection.setupHint'),
            pressure: t('ui.inquirySection.pressureHint'),
            payoff: t('ui.inquirySection.payoffHint')
        };
        banner.createSpan({ text: descriptions[zone] });
        if (draft) renderEditor(promptContainer, zone, key, draft);
        renderRows(promptContainer.createDiv(), zone, slots);
    };
    render();
}
