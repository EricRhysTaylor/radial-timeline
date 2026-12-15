import { setAccessibleLabel, withAccessibleLabel } from '../../utils/domTooltip';
import { App, Setting as Settings, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { getSupportedFrontmatterRemapTargets } from '../../utils/frontmatter';
import { t } from '../../i18n';

const ALL_CANONICAL_KEYS = getSupportedFrontmatterRemapTargets();
const CANONICAL_KEY_LABELS: Record<string, string> = {
    'Publish Stage': 'Progress Stage',
};

export function renderMetadataSection(params: {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    isDisposed?: () => boolean;
}): void {
    const { plugin, containerEl, isDisposed } = params;
    const pendingMappings: { id: number; systemKey: string; draftKey: string }[] = [];
    let nextPendingId = 1;
    let renderGen = 0;

    const isStale = (gen: number): boolean => Boolean(isDisposed?.()) || gen !== renderGen;

    const remapHost = containerEl.createDiv({ cls: 'ert-adv-remap-host' });

    // Single toggle that both enables the feature and controls visibility
    const remapSetting = new Settings(remapHost)
        .setName(t('ui.metadataSection.remapName'))
        .setDesc(t('ui.metadataSection.remapDesc'))
        .addToggle(toggle => {
            toggle
                .setValue(plugin.settings.enableCustomMetadataMapping ?? false)
                .onChange(async (value) => {
                    plugin.settings.enableCustomMetadataMapping = value;
                    try {
                        await plugin.saveSettings();
                    } catch (error) {
                        console.error('Failed to save frontmatter remap toggle:', error);
                    }
                    if (!isDisposed?.()) renderMappings();
                });
        });
    remapSetting.settingEl.addClass('ert-settingRow', 'ert-adv-row');

    const mappingBox = remapHost.createDiv({ cls: 'ert-adv-remap-box' });

    const renderMappings = (focusDraftId?: number): void => {
        if (isDisposed?.()) return;
        const gen = ++renderGen;

        if (!plugin.settings.enableCustomMetadataMapping) {
            mappingBox.addClass('ert-settings-hidden');
            mappingBox.empty();
            return;
        }

        mappingBox.removeClass('ert-settings-hidden');
        mappingBox.empty();

        const mappings = plugin.settings.frontmatterMappings || {};
        const persistedEntries = Object.entries(mappings);
        // Get set of currently used canonical keys to enforce uniqueness (persisted only)
        const usedCanonicalKeys = new Set(Object.values(mappings));

        if (persistedEntries.length === 0 && pendingMappings.length === 0) {
            mappingBox.createDiv({
                cls: 'ert-adv-remap-empty',
                text: t('ui.metadataSection.emptyHint'),
            });
        } else {
            const colsHeader = mappingBox.createDiv({ cls: 'ert-adv-mapping-cols' });
            colsHeader.createSpan({ cls: 'ert-adv-mapping-col', text: t('ui.metadataSection.userKeyColumn') });
            colsHeader.createSpan({ cls: 'ert-adv-mapping-col--spacer', attr: { 'aria-hidden': 'true' } });
            colsHeader.createSpan({ cls: 'ert-adv-mapping-col', text: t('ui.metadataSection.systemKeyColumn') });
            colsHeader.createSpan({ cls: 'ert-adv-mapping-col--spacer', attr: { 'aria-hidden': 'true' } });

            const listEl = mappingBox.createDiv({ cls: 'ert-adv-mapping-list' });

            const createRowShell = (): HTMLElement => listEl.createDiv({ cls: 'ert-adv-mapping-row' });

            const appendArrow = (rowEl: HTMLElement): void => {
                const arrow = rowEl.createSpan({ cls: 'ert-adv-mapping-arrow', attr: { 'aria-hidden': 'true' } });
                setIcon(arrow, 'arrow-right');
            };

            const appendDeleteButton = (
                rowEl: HTMLElement,
                tooltip: string,
                onClick: () => void | Promise<void>
            ): HTMLButtonElement => {
                const btn = withAccessibleLabel(rowEl.createEl('button', {
                    cls: 'ert-iconBtn ert-adv-mapping-delete',
                    attr: { type: 'button' },
                }), tooltip);
                setIcon(btn, 'trash');
                // SAFE: prevent mousedown from blurring an edited input before delete/discard runs
                btn.addEventListener('mousedown', (evt) => { evt.preventDefault(); });
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                btn.addEventListener('click', () => { void onClick(); });
                return btn;
            };

            // Render existing persisted mappings
            for (const [userKey, systemKey] of persistedEntries) {
                let currentUserKey = userKey;
                const rowEl = createRowShell();

                const inputEl = rowEl.createEl('input', {
                    type: 'text',
                    cls: 'ert-input ert-adv-mapping-input',
                    attr: {
                        placeholder: t('ui.metadataSection.userKeyPlaceholder'),
                        spellcheck: 'false',
                    },
                });
                setAccessibleLabel(inputEl, t('ui.metadataSection.userKeyColumn'));
                inputEl.value = currentUserKey;

                const handleBlur = async (): Promise<void> => {
                    // A blur fired because Delete, the toggle or a redraw removed this row
                    // must not save the edited key (it would bring a deleted mapping back).
                    if (isStale(gen)) return;
                    const newValue = inputEl.value.trim();
                    inputEl.removeClass('ert-setting-input-success');
                    inputEl.removeClass('ert-setting-input-error');

                    const existing = plugin.settings.frontmatterMappings ?? {};
                    const isDuplicate = Boolean(
                        newValue && newValue !== currentUserKey && Object.prototype.hasOwnProperty.call(existing, newValue)
                    );

                    if (!newValue || isDuplicate) {
                        inputEl.addClass('ert-setting-input-error');
                        window.setTimeout(() => {
                            if (isStale(gen)) return;
                            inputEl.removeClass('ert-setting-input-error');
                            inputEl.value = currentUserKey;
                        }, 800);
                        return;
                    }

                    if (newValue !== currentUserKey) {
                        if (!plugin.settings.frontmatterMappings) plugin.settings.frontmatterMappings = {};
                        const activeSystemKey = plugin.settings.frontmatterMappings[currentUserKey] ?? systemKey;
                        delete plugin.settings.frontmatterMappings[currentUserKey];
                        plugin.settings.frontmatterMappings[newValue] = activeSystemKey;
                        currentUserKey = newValue;
                        try {
                            await plugin.saveSettings();
                        } catch (error) {
                            // saveSettings shows its own Notice; redraw so the rows match what is in memory.
                            console.error('Failed to save frontmatter mapping rename:', error);
                            if (!isStale(gen)) renderMappings();
                            return;
                        }
                        if (isStale(gen)) return;
                        inputEl.addClass('ert-setting-input-success');
                        window.setTimeout(() => {
                            if (isStale(gen)) return;
                            inputEl.removeClass('ert-setting-input-success');
                            renderMappings();
                        }, 600);
                    }
                };

                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                inputEl.addEventListener('blur', () => { void handleBlur(); });
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                inputEl.addEventListener('keydown', (evt: KeyboardEvent) => {
                    if (evt.key === 'Enter') {
                        evt.preventDefault();
                        inputEl.blur();
                    }
                });

                appendArrow(rowEl);

                const selectEl = rowEl.createEl('select', { cls: 'dropdown ert-input ert-adv-mapping-select' });
                setAccessibleLabel(selectEl, t('ui.metadataSection.systemKeyColumn'));
                selectEl.createEl('option', { value: systemKey, text: CANONICAL_KEY_LABELS[systemKey] ?? systemKey });
                ALL_CANONICAL_KEYS.forEach(key => {
                    if (key !== systemKey && !usedCanonicalKeys.has(key)) {
                        selectEl.createEl('option', { value: key, text: CANONICAL_KEY_LABELS[key] ?? key });
                    }
                });
                selectEl.value = systemKey;
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                selectEl.addEventListener('change', () => {
                    void (async () => {
                        if (!plugin.settings.frontmatterMappings) return;
                        plugin.settings.frontmatterMappings[currentUserKey] = selectEl.value;
                        try {
                            await plugin.saveSettings();
                        } catch (error) {
                            console.error('Failed to save frontmatter target change:', error);
                        }
                        if (!isStale(gen)) renderMappings();
                    })();
                });

                appendDeleteButton(rowEl, t('ui.metadataSection.deleteMappingTooltip'), async () => {
                    if (!plugin.settings.frontmatterMappings) return;
                    delete plugin.settings.frontmatterMappings[currentUserKey];
                    try {
                        await plugin.saveSettings();
                    } catch (error) {
                        console.error('Failed to delete frontmatter mapping:', error);
                    }
                    if (!isStale(gen)) renderMappings();
                });
            }

            // Render pending draft mappings (not persisted until a user key is provided)
            for (const pending of pendingMappings) {
                const rowEl = createRowShell();

                const inputEl = rowEl.createEl('input', {
                    type: 'text',
                    cls: 'ert-input ert-adv-mapping-input',
                    attr: {
                        placeholder: t('ui.metadataSection.draftKeyPlaceholder'),
                        spellcheck: 'false',
                    },
                });
                setAccessibleLabel(inputEl, t('ui.metadataSection.userKeyColumn'));
                inputEl.value = pending.draftKey;

                appendArrow(rowEl);

                const selectEl = rowEl.createEl('select', { cls: 'dropdown ert-input ert-adv-mapping-select' });
                setAccessibleLabel(selectEl, t('ui.metadataSection.systemKeyColumn'));
                const usedCanonicalKeysForDraft = new Set([
                    ...Object.values(mappings),
                    ...pendingMappings.filter(p => p !== pending).map(p => p.systemKey),
                ]);
                selectEl.createEl('option', { value: pending.systemKey, text: CANONICAL_KEY_LABELS[pending.systemKey] ?? pending.systemKey });
                ALL_CANONICAL_KEYS.forEach(key => {
                    if (key !== pending.systemKey && !usedCanonicalKeysForDraft.has(key)) {
                        selectEl.createEl('option', { value: key, text: CANONICAL_KEY_LABELS[key] ?? key });
                    }
                });
                selectEl.value = pending.systemKey;

                const commitDraft = async (): Promise<void> => {
                    // Stale: Discard, the toggle or a redraw removed this row. Not pending any more:
                    // the menu's change already saved it, and its blur follows.
                    if (isStale(gen) || !pendingMappings.includes(pending)) return;
                    const newValue = inputEl.value.trim();
                    pending.draftKey = inputEl.value;
                    inputEl.removeClass('ert-setting-input-success');
                    inputEl.removeClass('ert-setting-input-error');

                    const existing = plugin.settings.frontmatterMappings ?? {};
                    const isDuplicate = Boolean(newValue && Object.prototype.hasOwnProperty.call(existing, newValue));

                    if (!newValue || isDuplicate) {
                        inputEl.addClass('ert-setting-input-error');
                        window.setTimeout(() => {
                            if (isStale(gen)) return;
                            inputEl.removeClass('ert-setting-input-error');
                        }, 800);
                        return;
                    }

                    if (!plugin.settings.frontmatterMappings) {
                        plugin.settings.frontmatterMappings = {};
                    }
                    plugin.settings.frontmatterMappings[newValue] = pending.systemKey;
                    const idx = pendingMappings.indexOf(pending);
                    if (idx >= 0) pendingMappings.splice(idx, 1);

                    try {
                        await plugin.saveSettings();
                    } catch (error) {
                        // The mapping stays in memory; redraw so it no longer looks like a draft.
                        console.error('Failed to save frontmatter mapping draft:', error);
                        if (!isStale(gen)) renderMappings();
                        return;
                    }
                    if (isStale(gen)) return;
                    inputEl.addClass('ert-setting-input-success');
                    window.setTimeout(() => {
                        if (isStale(gen)) return;
                        inputEl.removeClass('ert-setting-input-success');
                        renderMappings();
                    }, 600);
                };

                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                inputEl.addEventListener('input', () => {
                    pending.draftKey = inputEl.value;
                });
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                inputEl.addEventListener('blur', (evt: FocusEvent) => {
                    pending.draftKey = inputEl.value;
                    // Moving focus straight to this row's property picker should neither flash
                    // an empty-key error nor save prematurely under the old default target.
                    if (evt?.relatedTarget === selectEl) return;
                    void commitDraft();
                });
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                inputEl.addEventListener('keydown', (evt: KeyboardEvent) => {
                    if (evt.key === 'Enter') {
                        evt.preventDefault();
                        inputEl.blur();
                    }
                });

                if (focusDraftId !== undefined && pending.id === focusDraftId) {
                    window.setTimeout(() => {
                        if (!isStale(gen)) inputEl.focus();
                    }, 0);
                }

                // The input's blur waits when focus goes to this menu, so leaving the menu
                // without changing it saves a typed key here, or it would be lost.
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                selectEl.addEventListener('blur', (evt: FocusEvent) => {
                    if (evt?.relatedTarget === inputEl) return;
                    // Tab onto this row's Discard: let Discard drop the draft instead of saving it.
                    if (evt?.relatedTarget === discardBtn) return;
                    if (!pending.draftKey.trim()) return;
                    void commitDraft();
                });
                // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
                selectEl.addEventListener('change', () => {
                    pending.systemKey = selectEl.value;
                    if (pending.draftKey.trim()) {
                        void commitDraft();
                    } else {
                        renderMappings();
                    }
                });

                const discardBtn = appendDeleteButton(rowEl, t('ui.metadataSection.discardDraftTooltip'), () => {
                    const idx = pendingMappings.indexOf(pending);
                    if (idx >= 0) pendingMappings.splice(idx, 1);
                    renderMappings();
                });
            }
        }

        // Add New Mapping footer button
        const footerEl = mappingBox.createDiv({ cls: 'ert-adv-remap-footer' });
        const addBtn = footerEl.createEl('button', {
            cls: 'ert-adv-action-btn',
            attr: { type: 'button' },
        });
        const plusIcon = addBtn.createSpan({ cls: 'ert-adv-action-btn__icon', attr: { 'aria-hidden': 'true' } });
        setIcon(plusIcon, 'plus');
        addBtn.createSpan({ text: t('ui.metadataSection.addMappingButton') });
        // SAFE: addEventListener used on transient Settings DOM (cleaned up via DOM removal)
        addBtn.addEventListener('click', () => {
            const currentUsed = new Set([
                ...Object.values(plugin.settings.frontmatterMappings || {}),
                ...pendingMappings.map(pending => pending.systemKey),
            ]);
            const firstAvailable = ALL_CANONICAL_KEYS.find(k => !currentUsed.has(k));

            if (!firstAvailable) {
                new Notice(t('ui.metadataSection.allKeysMappedNotice'));
                return;
            }

            const newId = nextPendingId++;
            pendingMappings.push({ id: newId, systemKey: firstAvailable, draftKey: '' });
            renderMappings(newId);
        });
    };

    renderMappings();
}
