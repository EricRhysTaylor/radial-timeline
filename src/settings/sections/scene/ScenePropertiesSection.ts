import { setAccessibleLabel, setTooltip, withAccessibleLabel, withTooltip } from '../../../utils/domTooltip';
import { App, Notice, Setting as Settings, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../../main';
import { t, tCount } from '../../../i18n';
import { DEFAULT_SETTINGS } from '../../defaults';
import { addHeadingIcon, addWikiLink, applyErtHeaderLayout } from '../../wikiLink';
import { confirmPropertyReset, DEFAULT_HOVER_ICON, renderPropertyTable, type PropertyRowSpec } from '../../propertyRows';
import type { HoverMetadataField } from '../../../types/settings';
import { getActiveMigrations, REFACTOR_ALERTS, areAlertMigrationsComplete, dismissAlert } from '../../refactorAlerts';
import { ERT_CLASSES, ERT_DATA } from '../../../ui/classes';
import { getBaseKeys, getTemplateParts, safeParseYaml } from '../../../utils/yamlTemplateNormalize';
import {
    buildScenePropertyDefinitions,
    isValidPropertyName,
    newAdvancedEntry,
    parseAdvancedEntries,
    serializeAdvancedEntries,
    withEntryKey,
    withEntryValue,
    type AdvancedTemplateEntry,
} from '../../../sceneProperties/scenePropertyAdapter';
import { SHARED_CHAPTER_FIELD_KEY } from '../../../utils/timelineChapters';

function createBadge(container: HTMLElement, text: string, variant: 'neutral' | 'success' = 'neutral'): HTMLElement {
    const badge = container.createSpan({
        cls: ['ert-badgePill', 'ert-badgePill--sm', variant === 'neutral' ? 'ert-badgePill--neutral' : 'ert-badgePill--pro']
    });
    badge.createSpan({ cls: 'ert-badgePill__text', text });
    return badge;
}

export function renderScenePropertiesSection(params: {
    app: App;
    plugin: RadialTimelinePlugin;
    parentEl: HTMLElement;
    onMigrationComplete: () => void;
}): { refresh: () => void; revealMigration: () => Promise<void> } {
    const { app, plugin, parentEl } = params;
    parentEl.setAttr(ERT_DATA.SECTION, 'scene-properties');

    const sectionHeading = new Settings(parentEl)
        .setName(t('ui.scenePropertiesSection.heading'))
        .setHeading();
    addHeadingIcon(sectionHeading, 'form');
    addWikiLink(sectionHeading, 'Settings-Core#scene-properties');
    applyErtHeaderLayout(sectionHeading);

    const sectionStack = parentEl.createDiv({ cls: ['ert-scene-template-editor', 'ert-stack', 'ert-scene-settings-stack'] });
    const dispatchAdvancedMaintenanceChange = () => {
        parentEl.dispatchEvent(new CustomEvent('ert:scene-advanced-maintenance-changed', {
            bubbles: false,
            detail: { enabled: plugin.settings.sceneAdvancedPropertiesEnabled ?? true }
        }));
    };

    const coreSetting = new Settings(sectionStack)
        .setName(t('ui.scenePropertiesSection.coreName'))
        .setDesc(t('ui.scenePropertiesSection.coreDesc'));
    coreSetting.settingEl.addClass('ert-scene-properties-row', 'ert-scene-properties-row--locked');
    const coreKeysEl = coreSetting.descEl.createDiv({ cls: 'ert-scene-properties-inline-list' });
    // A Core update (POV to Narration) renames a key here, so refresh redraws it.
    const renderCoreKeys = () => {
        coreKeysEl.setText(buildScenePropertyDefinitions(plugin.settings).core.map((definition) => definition.key).join(', '));
    };
    renderCoreKeys();
    createBadge(coreSetting.controlEl, t('ui.scenePropertiesSection.alwaysOnBadge'));

    const advancedSetting = new Settings(sectionStack)
        .setName(t('ui.scenePropertiesSection.advancedName'))
        .setDesc(t('ui.scenePropertiesSection.advancedDesc'));
    advancedSetting.settingEl.addClass('ert-scene-properties-row');
    const advancedStatusEl = advancedSetting.nameEl.createSpan({ cls: 'ert-scene-properties-status' });
    advancedSetting.nameEl.prepend(advancedStatusEl);
    const advancedStateEl = advancedSetting.controlEl.createSpan({ cls: 'ert-scene-properties-state' });
    advancedSetting.addToggle((toggle) => {
        withTooltip(toggle, t('ui.scenePropertiesSection.maintainToggleTooltip'))
            .setValue(plugin.settings.sceneAdvancedPropertiesEnabled ?? true)
            .onChange(async (value) => {
                plugin.settings.sceneAdvancedPropertiesEnabled = value;
                if (value) {
                    plugin.settings.enableAdvancedYamlEditor = true;
                } else {
                    plugin.settings.enableAdvancedYamlEditor = false;
                }
                refreshAdvancedRowState();
                refreshAdvancedToggle();
                await plugin.saveSettings();
                renderAdvancedEditor();
                renderHoverPreview();
                dispatchAdvancedMaintenanceChange();
            });
    });
    const advancedDivider = advancedSetting.controlEl.createSpan({ cls: 'ert-scene-properties-divider' });
    advancedDivider.setAttribute('aria-hidden', 'true');

    const advancedToggleButton = withAccessibleLabel(advancedSetting.controlEl.createEl('button', {
        cls: ERT_CLASSES.ICON_BTN,
        attr: { type: 'button' }
    }), t('ui.scenePropertiesSection.showEditor'));
    const advancedPanel = sectionStack.createDiv({ cls: ['ert-panel', 'ert-advanced-template-card', 'ert-scene-properties-panel'] });
    const hoverPreviewContainer = sectionStack.createDiv({
        cls: ['ert-previewFrame', 'ert-previewFrame--center', 'ert-previewFrame--flush', 'ert-scene-properties-subordinate'],
        attr: { 'data-preview': 'metadata' }
    });
    const hoverPreviewHeading = hoverPreviewContainer.createDiv({ cls: 'ert-planetary-preview-heading', text: t('ui.scenePropertiesSection.hoverPreviewHeading') });
    const hoverPreviewBody = hoverPreviewContainer.createDiv({ cls: ['ert-hover-preview-body', 'ert-stack'] });

    const getHoverMetadata = (key: string): HoverMetadataField | undefined => {
        return plugin.settings.hoverMetadataFields?.find(field => field.key === key);
    };

    const setHoverMetadata = (key: string, icon: string, enabled: boolean) => {
        if (!plugin.settings.hoverMetadataFields) {
            plugin.settings.hoverMetadataFields = [];
        }
        const existing = plugin.settings.hoverMetadataFields.find(field => field.key === key);
        if (existing) {
            existing.icon = icon;
            existing.enabled = enabled;
        } else {
            plugin.settings.hoverMetadataFields.push({ key, label: key, icon, enabled });
        }
        void plugin.saveSettings();
    };

    const removeHoverMetadata = (key: string) => {
        if (!plugin.settings.hoverMetadataFields) return;
        plugin.settings.hoverMetadataFields = plugin.settings.hoverMetadataFields.filter(field => field.key !== key);
        void plugin.saveSettings();
    };

    const renameHoverMetadataKey = (oldKey: string, newKey: string) => {
        const existing = plugin.settings.hoverMetadataFields?.find(field => field.key === oldKey);
        if (existing) {
            existing.key = newKey;
            existing.label = newKey;
            void plugin.saveSettings();
        }
    };

    const reorderHoverMetadataToMatchYaml = (yamlKeys: string[]) => {
        if (!plugin.settings.hoverMetadataFields) return;
        const keyOrder = new Map(yamlKeys.map((key, idx) => [key, idx]));
        plugin.settings.hoverMetadataFields.sort((left, right) => {
            const leftIdx = keyOrder.get(left.key) ?? Infinity;
            const rightIdx = keyOrder.get(right.key) ?? Infinity;
            return leftIdx - rightIdx;
        });
        void plugin.saveSettings();
    };

    const refreshAdvancedRowState = () => {
        const maintained = plugin.settings.sceneAdvancedPropertiesEnabled ?? true;
        advancedSetting.settingEl.toggleClass('is-active', maintained);
        advancedStatusEl.toggleClass('ert-scene-properties-status--active', maintained);
        setIcon(advancedStatusEl, maintained ? 'check-circle-2' : 'circle');
        advancedStateEl.setText('');
        const tooltip = maintained ? t('ui.scenePropertiesSection.advancedEnabledTooltip') : t('ui.scenePropertiesSection.advancedDisabledTooltip');
        setTooltip(advancedStatusEl, tooltip);
    };

    const refreshAdvancedToggle = () => {
        const expanded = plugin.settings.enableAdvancedYamlEditor ?? false;
        setIcon(advancedToggleButton, expanded ? 'chevron-down' : 'chevron-right');
        setAccessibleLabel(advancedToggleButton, expanded ? t('ui.scenePropertiesSection.hideEditor') : t('ui.scenePropertiesSection.showEditor'));
    };
    refreshAdvancedRowState();
    refreshAdvancedToggle();

    advancedToggleButton.addEventListener('click', () => { void (async () => {
        plugin.settings.enableAdvancedYamlEditor = !(plugin.settings.enableAdvancedYamlEditor ?? false);
        refreshAdvancedToggle();
        await plugin.saveSettings();
        renderAdvancedEditor();
    })(); });

    const renderHoverPreview = () => {
        hoverPreviewBody.empty();
        const advancedEnabled = plugin.settings.sceneAdvancedPropertiesEnabled ?? true;
        hoverPreviewContainer.toggleClass('ert-settings-hidden', !advancedEnabled);
        if (!advancedEnabled) {
            return;
        }
        const enabledFields = (plugin.settings.hoverMetadataFields || []).filter(field => field.enabled);
        const currentTemplate = plugin.settings.sceneYamlTemplates?.advanced ?? '';
        const templateObj = safeParseYaml(currentTemplate);

        if (enabledFields.length === 0) {
            hoverPreviewHeading.setText(t('ui.scenePropertiesSection.hoverPreviewNoneEnabled'));
            hoverPreviewBody.createDiv({
                text: t('ui.scenePropertiesSection.hoverPreviewEnableHint'),
                cls: 'ert-hover-preview-empty'
            });
            return;
        }

        hoverPreviewHeading.setText(t('ui.scenePropertiesSection.hoverPreviewHeadingCount', { fields: tCount('field', enabledFields.length) }));
        enabledFields.forEach((field) => {
            const lineEl = hoverPreviewBody.createDiv({ cls: 'ert-hover-preview-line' });
            const iconEl = lineEl.createSpan({ cls: 'ert-hover-preview-icon' });
            setIcon(iconEl, field.icon || DEFAULT_HOVER_ICON);
            const value = templateObj[field.key];
            const valueText = Array.isArray(value) ? value.join(', ') : (value ?? '');
            lineEl.createSpan({
                text: valueText ? `${field.key}: ${valueText}` : field.key,
                cls: 'ert-hover-preview-text'
            });
        });
    };

    const renderAdvancedEditor = () => {
        advancedPanel.empty();

        const currentTemplate = plugin.settings.sceneYamlTemplates?.advanced ?? '';
        const activeMigrations = getActiveMigrations(plugin.settings);
        const hasPendingMigrations = activeMigrations.some((migration) => currentTemplate.includes(`${migration.oldKey}:`));
        let expanded = plugin.settings.enableAdvancedYamlEditor ?? false;
        if (hasPendingMigrations && !expanded) {
            expanded = true;
            plugin.settings.enableAdvancedYamlEditor = true;
            void plugin.saveSettings();
            refreshAdvancedToggle();
        }

        advancedPanel.toggleClass('ert-settings-hidden', !expanded);
        if (!expanded) return;

        const defaultTemplate = DEFAULT_SETTINGS.sceneYamlTemplates!.advanced;
        const coreKeys = getBaseKeys('Scene', plugin.settings).map((key) => key.toLowerCase());
        const isCoreKey = (key: string) => coreKeys.includes(key.toLowerCase());
        const entries = parseAdvancedEntries(currentTemplate).filter((entry) => !isCoreKey(entry.key));

        let workingEntries = entries;
        let migrationApplying = false;

        const saveEntries = (nextEntries: AdvancedTemplateEntry[]) => {
            workingEntries = nextEntries;
            plugin.settings.sceneYamlTemplates = {
                base: getTemplateParts('Scene', plugin.settings).base,
                advanced: serializeAdvancedEntries(nextEntries),
            };
            void plugin.saveSettings();
        };

        const canUseKey = (key: string, others: AdvancedTemplateEntry[]): boolean => {
            if (!isValidPropertyName(key)) {
                new Notice(t('ui.scenePropertiesSection.invalidPropertyNameNotice', { key }));
                return false;
            }
            if (isCoreKey(key)) {
                new Notice(t('ui.scenePropertiesSection.corePropertyNameNotice', { key }));
                return false;
            }
            if (others.some((item) => item.key.toLowerCase() === key.toLowerCase())) {
                new Notice(t('ui.scenePropertiesSection.propertyExistsNotice', { key }));
                return false;
            }
            return true;
        };

        const rerender = (next?: AdvancedTemplateEntry[]) => {
            const data = next ?? workingEntries;
            workingEntries = data;
            advancedPanel.empty();
            advancedPanel.toggleClass('ert-settings-hidden', !expanded);
            if (!expanded) return;

            // Chapter is a Core property. Its row only chooses the hover icon and whether hover reveals it.
            const chapterMeta = getHoverMetadata(SHARED_CHAPTER_FIELD_KEY);
            const chapterRow: PropertyRowSpec = {
                key: SHARED_CHAPTER_FIELD_KEY,
                value: undefined,
                icon: chapterMeta?.icon ?? DEFAULT_HOVER_ICON,
                hover: chapterMeta?.enabled ?? false, // SAFE: a field without hover settings is not shown on hover
                locked: true,
                onHoverChange: (icon, enabled) => {
                    setHoverMetadata(SHARED_CHAPTER_FIELD_KEY, icon, enabled);
                    renderHoverPreview();
                },
            };

            // Editing a value does not rebuild the rows, so handlers read the live
            // list. A list captured at render time would undo that edit on the next action.
            const entryRow = (entry: AdvancedTemplateEntry, idx: number): PropertyRowSpec => {
                const migration = activeMigrations.find((item) => item.oldKey === entry.key);
                const alert = migration ? REFACTOR_ALERTS.find((item) => item.id === migration.alertId) : undefined;
                const hoverMeta = getHoverMetadata(entry.key);
                return {
                    key: entry.key,
                    value: entry.value,
                    icon: hoverMeta?.icon ?? DEFAULT_HOVER_ICON,
                    hover: hoverMeta?.enabled ?? false,
                    moveIndex: idx,
                    classes: migration ? ['ert-prop-row--pending', ...(alert ? [`ert-prop-row--${alert.severity}`] : [])] : [],
                    onHoverChange: (icon, enabled) => {
                        setHoverMetadata(entry.key, icon, enabled);
                        renderHoverPreview();
                    },
                    onRename: (raw) => {
                        const current = workingEntries[idx];
                        const newKey = raw.trim();
                        if (!newKey) return false;
                        if (newKey === current.key) return true;
                        if (!canUseKey(newKey, workingEntries.filter((_, itemIdx) => itemIdx !== idx))) return false;
                        renameHoverMetadataKey(current.key, newKey);
                        const nextList = [...workingEntries];
                        nextList[idx] = withEntryKey(current, newKey);
                        saveEntries(nextList);
                        rerender(nextList);
                        renderHoverPreview();
                        return true;
                    },
                    onValueChange: (text) => {
                        const nextList = [...workingEntries];
                        const value = Array.isArray(entry.value)
                            ? text.split(',').map((item) => item.trim()).filter(Boolean)
                            : text;
                        nextList[idx] = withEntryValue(nextList[idx], value);
                        saveEntries(nextList);
                        renderHoverPreview();
                    },
                    pending: migration && alert ? {
                        severity: alert.severity,
                        tooltip: migration.tooltip,
                        onApply: async () => {
                            // A second click while the last migration saves would repeat its notice.
                            if (migrationApplying) return;
                            migrationApplying = true;
                            try {
                                const nextList = [...workingEntries];
                                renameHoverMetadataKey(nextList[idx].key, migration.newKey);
                                nextList[idx] = withEntryKey(nextList[idx], migration.newKey);
                                saveEntries(nextList);
                                const template = plugin.settings.sceneYamlTemplates?.advanced ?? '';
                                if (areAlertMigrationsComplete(alert, template)) {
                                    dismissAlert(migration.alertId, plugin.settings);
                                    await plugin.saveSettings();
                                    params.onMigrationComplete();
                                    new Notice(t('ui.scenePropertiesSection.migrationCompleteNotice'));
                                }
                                rerender(nextList);
                                renderHoverPreview();
                            } finally {
                                migrationApplying = false;
                            }
                        },
                    } : undefined,
                    onDelete: () => {
                        removeHoverMetadata(workingEntries[idx].key);
                        const nextList = workingEntries.filter((_, itemIdx) => itemIdx !== idx);
                        saveEntries(nextList);
                        rerender(nextList);
                        renderHoverPreview();
                    },
                };
            };

            renderPropertyTable(advancedPanel, {
                rows: [chapterRow, ...data.map(entryRow)],
                onMove: (from, to) => {
                    if (from < 0 || from >= workingEntries.length || from === to) return;
                    const nextList = [...workingEntries];
                    const [moved] = nextList.splice(from, 1);
                    nextList.splice(to, 0, moved);
                    saveEntries(nextList);
                    reorderHoverMetadataToMatchYaml(nextList.map((item) => item.key));
                    rerender(nextList);
                    renderHoverPreview();
                },
                onAdd: (draft) => {
                    const key = draft.key.trim();
                    if (!key) return false;
                    if (!canUseKey(key, workingEntries)) return false;
                    if (draft.hover || draft.icon !== DEFAULT_HOVER_ICON) {
                        setHoverMetadata(key, draft.icon, draft.hover);
                    }
                    const nextList = [...workingEntries, newAdvancedEntry(key, draft.value)];
                    saveEntries(nextList);
                    rerender(nextList);
                    renderHoverPreview();
                    return true;
                },
                onReset: async () => {
                    const confirmed = await confirmPropertyReset(app, {
                        badge: t('ui.scenePropertiesSection.resetModalBadge'),
                        title: t('ui.scenePropertiesSection.resetModalTitle'),
                        subtitle: t('ui.scenePropertiesSection.resetModalSubtitle'),
                        warning: t('ui.scenePropertiesSection.resetModalWarning'),
                        confirm: t('ui.scenePropertiesSection.resetButton'),
                    });
                    if (!confirmed) return;

                    plugin.settings.sceneYamlTemplates = {
                        base: getTemplateParts('Scene', plugin.settings).base,
                        advanced: defaultTemplate,
                    };
                    // Chapter is built in and keeps its Hover choice.
                    plugin.settings.hoverMetadataFields = (plugin.settings.hoverMetadataFields ?? []).filter(field => field.key === SHARED_CHAPTER_FIELD_KEY);
                    await plugin.saveSettings();
                    rerender(parseAdvancedEntries(defaultTemplate).filter((entry) => !isCoreKey(entry.key)));
                    renderHoverPreview();
                },
            });
        };

        rerender(entries);
    };

    renderAdvancedEditor();
    renderHoverPreview();
    return {
        refresh() {
            renderCoreKeys();
            renderAdvancedEditor();
            renderHoverPreview();
        },
        async revealMigration() {
            // The editor marks a row only for an old key in the advanced template.
            // An old key in the Core template alone has no row, so show the card.
            plugin.settings.enableAdvancedYamlEditor = true;
            refreshAdvancedToggle();
            renderAdvancedEditor();
            const row = advancedPanel.querySelector('.ert-prop-row--pending');
            (row ?? advancedPanel).scrollIntoView({ behavior: 'smooth', block: row ? 'center' : 'start' });
            await plugin.saveSettings();
        },
    };
}
