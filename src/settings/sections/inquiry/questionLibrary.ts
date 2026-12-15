import { ButtonComponent, DropdownComponent, Notice, TextAreaComponent, TextComponent, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../../main';
import type { InquiryPromptConfig, InquiryPromptSlot, InquiryQuestionSetId, InquiryQuestionSetState } from '../../../types/settings';
import { setAccessibleLabel, setTooltip } from '../../../utils/domTooltip';
import { confirmWithErtModal } from '../../../modals/ErtConfirmModal';
import { replayTransientClass } from '../../../utils/domClassEffects';
import { t } from '../../../i18n';
import { ERT_CLASSES } from '../../../ui/classes';
import {
    createCanonicalPromptSlotById,
    getCustomSetAChangeWouldReplace,
    getCanonicalQuestionForSlot,
    getInquiryPromptSlotState,
    getPromptSlotQuestion,
    isCanonicalPromptSlot,
    normalizeInquiryPromptConfig,
    resolveInquiryQuestionSets,
    saveInquiryQuestionEdit,
    switchInquiryQuestionSet,
    syncCanonicalPromptSlot
} from '../../../inquiry/prompts';
import type { InquiryZone } from '../../../inquiry/state';
import {
    ALL_CANONICAL_QUESTIONS,
    STARTER_CANONICAL_QUESTIONS,
    groupCanonicalQuestionsByZone,
    type InquiryCanonicalQuestionDefinition
} from '../../../inquiry/questions/canonicalQuestions';

type Draft = { label: string; question: string; template: string };

export interface QuestionSession {
    workspace?: 'questions' | 'sources';
    zone?: InquiryZone;
    drafts: Map<string, Draft>;
}

/** One zone is visible at a time. Unsaved drafts persist across zone and workspace navigation. */
export function renderQuestionLibrary(
    plugin: RadialTimelinePlugin,
    targetEl: HTMLElement,
    count: HTMLElement,
    session: QuestionSession
): void {
    const promptContainer = targetEl.createDiv({ cls: 'ert-settings-inquiry-library' });
    const allCanonicalByZone = groupCanonicalQuestionsByZone(ALL_CANONICAL_QUESTIONS);
    const zones: InquiryZone[] = ['setup', 'pressure', 'payoff'];
    const canonicalRowRefs = new Map<string, HTMLElement>();
    let latestAddComposer: HTMLElement | null = null;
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

    const setShortLabels: Record<InquiryQuestionSetId, () => string> = {
        starter: () => t('ui.inquirySection.loadoutStarter'),
        full: () => t('ui.inquirySection.loadoutFull'),
        custom: () => t('ui.inquirySection.loadoutCustom')
    };
    const setLoadedLabels: Record<InquiryQuestionSetId, () => string> = {
        starter: () => t('ui.inquirySection.starterSetLabel'),
        full: () => t('ui.inquirySection.fullSetLabel'),
        custom: () => t('ui.inquirySection.customSetLabel')
    };
    const countQuestions = (config: InquiryPromptConfig): number =>
        zones.reduce((sum, zone) => sum + config[zone].length, 0);
    const getQuestionSets = () =>
        resolveInquiryQuestionSets(plugin.settings.inquiryPromptConfig, plugin.settings.inquiryQuestionSets);

    const createCustomSlot = (zone: InquiryZone): InquiryPromptSlot => ({
        id: `custom-${zone}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        label: '',
        question: '',
        enabled: true,
        builtIn: false,
        canonical: undefined
    });

    const getSlotList = (zone: InquiryZone): InquiryPromptSlot[] => promptConfig[zone];

    const persist = async (change: { live: InquiryPromptConfig; state: InquiryQuestionSetState }) => {
        plugin.settings.inquiryPromptConfig = change.live;
        plugin.settings.inquiryQuestionSets = change.state;
        promptConfig = change.live;
        await plugin.saveSettings();
        plugin.getInquiryService().notifyPromptSettingsChanged();
    };

    /**
     * A change that would replace a saved Custom set asks first. Returns false when the author keeps it.
     * Editing Starter or Full replaces the set-aside Custom set. A list changed on another computer
     * replaces it on any edit, or when Starter or Full sets that list aside instead.
     */
    const confirmCustomSetReplacement = async (change: 'edit' | InquiryQuestionSetId): Promise<boolean> => {
        const sets = getQuestionSets();
        const replaced = getCustomSetAChangeWouldReplace(sets, change);
        if (!replaced) return true;
        const count = countQuestions(replaced);
        return confirmWithErtModal(plugin.app, {
            title: t('ui.inquirySection.replaceCustomSetTitle'),
            message: sets.setAside
                ? t('ui.inquirySection.replaceCustomSetChangedElsewhere', { count })
                : t('ui.inquirySection.replaceCustomSetMessage', { count, set: setShortLabels[sets.active]() }),
            confirmText: t('ui.inquirySection.replaceCustomSetConfirm'),
            cancelText: t('settings.inquiry.modal.cancel')
        });
    };

    /** Every edit saves the whole list as the one Custom set and makes Custom active. */
    const saveEdit = async (next: InquiryPromptConfig): Promise<boolean> => {
        if (!(await confirmCustomSetReplacement('edit'))) return false;
        await persist(saveInquiryQuestionEdit(next));
        return true;
    };

    const canRemoveSlot = (slots: InquiryPromptSlot[], slot: InquiryPromptSlot): boolean => {
        if (!isCanonicalPromptSlot(slot)) return true;
        return slots.filter(isCanonicalPromptSlot).length > 1;
    };

    const removeSlot = async (zone: InquiryZone, slotIndex: number) => {
        const slots = getSlotList(zone);
        const target = slots[slotIndex];
        if (!target || !canRemoveSlot(slots, target)) return;
        const nextSlots = slots.filter((_, idx) => idx !== slotIndex);
        if (await saveEdit({ ...promptConfig, [zone]: nextSlots })) drafts.delete(target.id);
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

    /** Switching sets loses nothing saved: Starter and Full put the Custom set aside, Custom brings it back. */
    const applyQuestionSet = async (target: InquiryQuestionSetId) => {
        const change = switchInquiryQuestionSet(
            plugin.settings.inquiryPromptConfig,
            plugin.settings.inquiryQuestionSets,
            target
        );
        if (!change) return;
        if (drafts.size > 0) {
            const confirmed = await openReplacementConfirm({
                title: t('ui.inquirySection.discardDraftsTitle'),
                subtitle: t('ui.inquirySection.replaceDrafts'),
                confirmText: t('ui.inquirySection.discardDraftsConfirm')
            });
            if (!confirmed) return;
        }
        if (!(await confirmCustomSetReplacement(target))) return;
        drafts.clear();
        await persist(change);
        const keptNote = target !== 'custom' && change.state.savedCustom ? ` ${t('ui.inquirySection.customKept')}` : '';
        new Notice(t('inquiry.notice.coreSetLoaded', { label: setLoadedLabels[target]() }) + keptNote);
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
        await saveEdit({ ...promptConfig, [zone]: nextSlots });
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
            row.ownerDocument.win.setTimeout(() => preview.remove(), 0);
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

    const iconButton = (
        host: HTMLElement,
        icon: string,
        label: string,
        click: () => unknown,
        options?: { disabled?: boolean; tooltip?: string; extraCls?: string }
    ): HTMLButtonElement => {
        const cls = [ERT_CLASSES.ICON_BTN, options?.extraCls].filter(Boolean).join(' ');
        const button = host.createEl('button', { cls, attr: { type: 'button' } });
        setIcon(button, icon);
        const effectiveTooltip = options?.tooltip ?? label;
        setAccessibleLabel(button, label);
        setTooltip(button, effectiveTooltip);
        if (options?.disabled) {
            button.setAttribute('aria-disabled', 'true');
        } else {
            button.onclick = click;
        }
        return button;
    };

    const renderEditor = (
        host: HTMLElement,
        zone: InquiryZone,
        key: string,
        draft: Draft,
        slot: InquiryPromptSlot | undefined,
        slotNumber: number
    ): HTMLElement => {
        const form = host.createDiv({
            cls: slot ? 'ert-settings-inquiry-editor' : 'ert-settings-inquiry-editor ert-settings-inquiry-editor--add'
        });
        const header = form.createDiv({ cls: 'ert-settings-inquiry-editorHeader' });
        header.createSpan({
            cls: 'ert-settings-inquiry-editorKicker',
            text: slot
                ? t('ui.inquirySection.editingSlotHeader', { slot: slotNumber })
                : t('ui.inquirySection.addingSlotHeader', { slot: slotNumber })
        });

        const fields = form.createDiv({ cls: 'ert-settings-inquiry-editorFields' });
        const label = new TextComponent(fields)
            .setPlaceholder(t('settings.inquiry.prompts.labelPlaceholder'))
            .setValue(draft.label);
        const pickerHost = fields.createDiv({ cls: 'ert-settings-inquiry-templateSelect' });
        const picker = new DropdownComponent(pickerHost);
        picker.addOption('', slot ? t('ui.inquirySection.choose') : t('ui.inquirySection.choose'));
        const existingIndex = slot ? getSlotList(zone).indexOf(slot) : undefined;
        for (const item of getSelectableCanonicalQuestions(zone)) {
            if (!slot && findCanonicalSlotIndex(zone, item.id) !== -1) continue;
            picker.addOption(item.id, getCanonicalOptionLabel(item, zone, existingIndex));
        }
        picker.setValue(draft.template);

        const question = new TextAreaComponent(form)
            .setPlaceholder(t('settings.inquiry.prompts.questionPlaceholder'))
            .setValue(draft.question);
        question.inputEl.rows = 3;
        setAccessibleLabel(label.inputEl, t('settings.inquiry.prompts.labelPlaceholder'));
        setAccessibleLabel(question.inputEl, t('settings.inquiry.prompts.questionPlaceholder'));
        setAccessibleLabel(picker.selectEl, t('ui.inquirySection.choose'));

        const hint = form.createDiv({ cls: 'setting-item-description' });
        const footer = form.createDiv({ cls: 'ert-settings-inquiry-footer' });
        const original = allCanonicalByZone[zone].find(item => slot?.id === `custom-${zone}-${item.id}-converted`);
        if (original && findCanonicalSlotIndex(zone, original.id, existingIndex) === -1) {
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
            const matchedTemplate = draft.template
                ? allCanonicalByZone[zone].find(item => item.id === draft.template)
                : undefined;
            label.setDisabled(false);
            question.setDisabled(false);
            const copy = slot && isCanonicalPromptSlot(slot) && !matchedTemplate
                && getSlotList(zone).filter(isCanonicalPromptSlot).length === 1
                && (draft.label.trim() !== (slot.label ?? '').trim() || draft.question.trim() !== slot.question.trim());
            const copyBlockedByCapacity = !!copy && getSlotList(zone).length >= getZoneSlotCapacity(zone);
            hint.setText(
                copyBlockedByCapacity
                    ? t('settings.inquiry.prompts.zoneFullNote')
                    : (copy ? t('ui.inquirySection.copyHint') : '')
            );
            commit.setButtonText(
                copy
                    ? t('ui.inquirySection.copy')
                    : slot
                        ? t('ui.inquirySection.done')
                        : t('settings.inquiry.prompts.addQuestion')
            );
            commit.setDisabled(!matchedTemplate && (!draft.question.trim() || copyBlockedByCapacity));
        };

        const detachTemplateIfEdited = () => {
            if (!draft.template) return;
            const chosen = allCanonicalByZone[zone].find(item => item.id === draft.template);
            if (!chosen || draft.label.trim() !== chosen.label.trim() || draft.question.trim() !== chosen.standardPrompt.trim()) {
                draft.template = '';
                picker.setValue('');
            }
        };

        const selectTemplate = (id: string) => {
            if (id && findCanonicalSlotIndex(zone, id, existingIndex) !== -1) {
                focusCanonicalQuestionRow(zone, id);
                picker.setValue(draft.template);
                return;
            }
            draft.template = id;
            const chosen = id ? allCanonicalByZone[zone].find(item => item.id === id) : undefined;
            if (chosen) {
                draft.label = chosen.label;
                draft.question = chosen.standardPrompt;
                label.setValue(draft.label);
                question.setValue(draft.question);
            }
            sync();
        };

        label.onChange(value => {
            draft.label = value;
            detachTemplateIfEdited();
            sync();
        });
        question.onChange(value => {
            draft.question = value;
            detachTemplateIfEdited();
            sync();
        });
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
                if (!next || !template) return;
                const sameSlot = slot && getCanonicalQuestionForSlot(slot)?.id === template.id && getInquiryPromptSlotState(slot) === 'canonical-loaded';
                if (!sameSlot && slot && !(await confirmSlotCanonicalReplacement(slot, template))) return;
                slots[index] = next;
            } else {
                if (!draft.question.trim()) return;
                const next = syncCanonicalPromptSlot({
                    ...(slot ?? createCustomSlot(zone)),
                    label: draft.label.trim(),
                    question: draft.question.trim()
                });
                if (slots.some((item, i) => i !== index && item.id === next.id)) {
                    next.id = createCustomSlot(zone).id;
                }
                // Preserve the final template explicitly. Normalization restores a starter
                // when a zone contains only custom questions.
                if (slot && isCanonicalPromptSlot(slot) && !isCanonicalPromptSlot(next)
                    && slots.filter(isCanonicalPromptSlot).length === 1) {
                    slots.push({ ...next, id: createCustomSlot(zone).id });
                } else {
                    slots[index] = next;
                }
            }
            const normalized = normalizeInquiryPromptConfig({ ...promptConfig, [zone]: slots });
            if (normalized[zone].length > Math.max(getZoneSlotCapacity(zone), getSlotList(zone).length)) {
                new Notice(t('settings.inquiry.prompts.zoneFullNote'));
                return;
            }
            // Done with nothing changed closes the editor; it is not an edit, so the set stays as it is.
            if (JSON.stringify(normalized) !== JSON.stringify(promptConfig)) {
                commit.setDisabled(true);
                if (!(await saveEdit(normalized))) {
                    commit.setDisabled(false);
                    return;
                }
            }
            drafts.delete(key);
            render();
        });

        return form;
    };

    const renderRows = (
        list: HTMLElement,
        zone: InquiryZone,
        slots: InquiryPromptSlot[],
        addDraft?: Draft
    ): HTMLElement | null => {
        let addComposerEl: HTMLElement | null = null;
        const dragState = {
            index: null as number | null,
            sourceRow: null as HTMLElement | null,
            clearDragPreview: undefined as (() => void) | undefined
        };

        slots.forEach((slot, slotIndex) => {
            const draft = drafts.get(slot.id);
            const row = list.createDiv({
                cls: draft
                    ? 'ert-settings-inquiry-prompt-row is-editing'
                    : 'ert-settings-inquiry-prompt-row'
            });
            const canonical = getCanonicalQuestionForSlot(slot);
            if (canonical) canonicalRowRefs.set(canonical.id, row);

            if (draft) {
                renderEditor(row, zone, slot.id, draft, slot, slotIndex + 1);
                return;
            }

            const dragHandle = row.createDiv({
                cls: 'ert-drag-handle',
                attr: { role: 'button', tabindex: '0' }
            });
            dragHandle.draggable = true;
            setIcon(dragHandle, 'grip-vertical');
            setTooltip(dragHandle, t('settings.inquiry.prompts.dragToReorder'));
            dragHandle.onkeydown = event => {
                if (event.key === 'ArrowUp' && slotIndex > 0) {
                    event.preventDefault();
                    void reorderSlots(zone, slotIndex, slotIndex - 1);
                } else if (event.key === 'ArrowDown' && slotIndex < slots.length - 1) {
                    event.preventDefault();
                    void reorderSlots(zone, slotIndex, slotIndex + 1);
                }
            };

            row.createSpan({ cls: 'ert-settings-inquiry-index', text: String(slotIndex + 1) });
            const content = row.createDiv({ cls: 'ert-settings-inquiry-question' });
            const body = getPromptSlotQuestion(slot);
            const titleRow = content.createDiv({ cls: 'ert-settings-inquiry-titleRow' });
            titleRow.createEl('strong', { text: slot.label || body });
            const isTemplate = !!canonical && getInquiryPromptSlotState(slot) === 'canonical-loaded';
            if (isTemplate) {
                titleRow.createSpan({ cls: 'ert-settings-inquiry-kind', text: t('ui.inquirySection.template') });
            } else {
                titleRow.createSpan({
                    cls: 'ert-settings-inquiry-badge ert-settings-inquiry-badge--custom',
                    text: t('ui.inquirySection.custom')
                });
            }
            if (slot.label) {
                content.createDiv({ cls: 'setting-item-description', text: body });
            }

            const actions = row.createDiv({ cls: ERT_CLASSES.ICON_BTN_GROUP });
            iconButton(actions, 'pencil', t('ui.inquirySection.edit'), () => {
                drafts.set(slot.id, {
                    label: slot.label ?? '',
                    question: body,
                    template: isTemplate && canonical ? canonical.id : ''
                });
                render();
            });

            const removable = canRemoveSlot(slots, slot);
            iconButton(
                actions,
                'trash',
                t('settings.inquiry.prompts.deleteQuestion'),
                () => removeSlot(zone, slotIndex),
                {
                    disabled: !removable,
                    tooltip: removable
                        ? t('settings.inquiry.prompts.deleteQuestion')
                        : t('ui.inquirySection.keepOneTemplate'),
                    extraCls: 'ert-settings-inquiry-deleteBtn'
                }
            );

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

        if (addDraft) {
            addComposerEl = renderEditor(list, zone, `add-${zone}`, addDraft, undefined, slots.length + 1);
        }
        return addComposerEl;
    };

    const render = () => {
        promptContainer.empty();
        canonicalRowRefs.clear();
        const all = zones.flatMap(getSlotList);
        const custom = all.filter(slot => getInquiryPromptSlotState(slot) === 'customized').length;
        count.setText(String(all.length));

        const zone = session.zone ?? 'setup';
        const capacity = getZoneSlotCapacity(zone);

        // 1. Question set row: Starter (12) / Full (27) / Custom (the author's saved list)
        const sets = getQuestionSets();
        const setRow = promptContainer.createDiv({ cls: 'ert-settings-inquiry-setRow' });
        const setInfo = setRow.createDiv({ cls: 'ert-settings-inquiry-setInfo' });
        const setTitleRow = setInfo.createDiv({ cls: 'ert-settings-inquiry-titleRow' });
        setTitleRow.createSpan({ cls: 'ert-settings-inquiry-rowTitle', text: t('ui.inquirySection.library') });
        if (custom > 0) {
            setTitleRow.createSpan({
                cls: 'ert-settings-inquiry-badge ert-settings-inquiry-badge--custom',
                text: t('ui.inquirySection.customCount', { count: custom })
            });
        }
        const setDescription = [t('ui.inquirySection.count', { total: all.length, max: capacity })];
        if (sets.active !== 'custom' && sets.custom) setDescription.push(t('ui.inquirySection.customKept'));
        setInfo.createDiv({ cls: 'setting-item-description', text: setDescription.join(' ') });

        const setTotals: Record<InquiryQuestionSetId, number | null> = {
            starter: STARTER_CANONICAL_QUESTIONS.length,
            full: ALL_CANONICAL_QUESTIONS.length,
            custom: sets.custom ? countQuestions(sets.custom) : null
        };
        const loadoutGroup = setRow.createDiv({ cls: 'ert-settings-inquiry-segmented' });
        for (const id of ['starter', 'full', 'custom'] as const) {
            const isSelected = sets.active === id;
            const total = setTotals[id];
            const btn = loadoutGroup.createEl('button', {
                cls: isSelected
                    ? 'ert-settings-inquiry-loadoutBtn is-active'
                    : 'ert-settings-inquiry-loadoutBtn',
                attr: {
                    type: 'button',
                    'aria-pressed': String(isSelected)
                }
            });
            btn.createSpan({ text: setShortLabels[id]() });
            if (total !== null) btn.createSpan({ cls: 'ert-settings-inquiry-count', text: String(total) });
            if (total === null) {
                // No Custom set yet: the button waits for the first edit.
                btn.setAttribute('aria-disabled', 'true');
                setTooltip(btn, t('ui.inquirySection.customEmptyTooltip'));
            } else {
                btn.onclick = () => applyQuestionSet(id);
            }
        }

        // 2. Zone switcher bar + unboxed 1-line zone description
        const zoneHeader = promptContainer.createDiv({ cls: 'ert-settings-inquiry-zoneHeader' });
        const toolbar = zoneHeader.createDiv({ cls: 'ert-settings-inquiry-toolbar' });
        const group = toolbar.createDiv({ cls: 'ert-settings-inquiry-zones' });
        for (const z of zones) {
            const isCurrent = zone === z;
            const button = group.createEl('button', {
                cls: isCurrent ? `ert-settings-inquiry-${z} is-active` : `ert-settings-inquiry-${z}`,
                attr: {
                    type: 'button',
                    'aria-pressed': String(isCurrent)
                }
            });
            setIcon(button.createSpan({ cls: 'ert-settings-inquiry-zoneIcon' }), zoneIcons[z]);
            button.createSpan({ text: zoneLabels[z] });
            button.createSpan({
                cls: 'ert-settings-inquiry-count',
                text: `${getSlotList(z).length}/${getZoneSlotCapacity(z)}`
            });
            button.onclick = () => {
                session.zone = z;
                render();
            };
        }

        const slots = getSlotList(zone);
        const addKey = `add-${zone}`;
        const addDraft = drafts.get(addKey);
        const full = slots.length >= capacity;
        const addHost = toolbar.createSpan({ cls: 'ert-settings-inquiry-addHost' });
        const add = new ButtonComponent(addHost)
            .setButtonText('+ ' + t('settings.inquiry.prompts.addQuestion'))
            .setDisabled(full || !!addDraft)
            .onClick(() => {
                drafts.set(addKey, { label: '', question: '', template: '' });
                render();
                latestAddComposer?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            });
        if (full) {
            addHost.addClass('is-full');
            setTooltip(addHost, t('settings.inquiry.prompts.zoneFullNote'));
            setTooltip(add.buttonEl, t('settings.inquiry.prompts.zoneFullNote'));
        }

        const descriptions: Record<InquiryZone, string> = {
            setup: t('ui.inquirySection.setupHint'),
            pressure: t('ui.inquirySection.pressureHint'),
            payoff: t('ui.inquirySection.payoffHint')
        };
        const zoneMeta = zoneHeader.createDiv({ cls: 'ert-settings-inquiry-zoneMeta' });
        zoneMeta.createSpan({ cls: 'setting-item-description', text: descriptions[zone] });

        // 3. Flush hairline question rows (with bottom add composer)
        const listEl = promptContainer.createDiv({ cls: 'ert-settings-inquiry-promptList' });
        latestAddComposer = renderRows(listEl, zone, slots, addDraft);
    };

    render();
}
