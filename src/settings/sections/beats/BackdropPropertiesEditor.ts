/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */
import { App, Notice, setIcon, Setting as Settings } from 'obsidian';
import { getFormattingLocale, t, tCount } from '../../../i18n';
import type RadialTimelinePlugin from '../../../main';
import type { HoverMetadataField } from '../../../types/settings';
import { ERT_CLASSES } from '../../../ui/classes';
import { hasBeatReadableText } from '../../../utils/beatsInputNormalize';
import { setAccessibleLabel, withAccessibleLabel } from '../../../utils/domTooltip';
import { SHARED_CHAPTER_FIELD_KEY } from '../../../utils/timelineChapters';
import { extractKeysInOrder, safeParseYaml } from '../../../utils/yamlTemplateNormalize';
import { DEFAULT_SETTINGS } from '../../defaults';
import { confirmPropertyReset, DEFAULT_HOVER_ICON, renderPropertyTable, type PropertyRowSpec } from '../../propertyRows';
import type { FieldEntry } from './types';
import { buildYamlFromEntries } from './yamlHelpers';

const BUILT_IN_BACKDROP_BASE = DEFAULT_SETTINGS.backdropYamlTemplates?.base ?? 'Class: Backdrop\nWhen:\nEnd:\nContext:\nChapter:';
const BUILT_IN_BACKDROP_ADVANCED = DEFAULT_SETTINGS.backdropYamlTemplates?.advanced ?? '';

/** "Season and Sky", in the reader's language. */
function joinNames(names: string[]): string {
    const ListFormat = (Intl as typeof Intl & { ListFormat: new (locale: string, options: { style: 'long'; type: 'conjunction' }) => { format(items: string[]): string } }).ListFormat;
    return new ListFormat(getFormattingLocale(), { style: 'long', type: 'conjunction' }).format(names);
}

/**
 * Backdrop properties editor: the read-only base fields, one row per custom
 * property, and the hover preview. Chapter shows once, as a locked row, so its
 * hover choice stays reachable without listing it as a custom property too.
 * Returns the section, so the audit panel can sit under it, and the show/hide button.
 */
export function renderBackdropPropertiesEditor(params: {
    app: App;
    plugin: RadialTimelinePlugin;
    parentEl: HTMLElement;
}): { section: HTMLElement; toggleBtn: HTMLButtonElement } {
    const { app, plugin, parentEl } = params;
    const backdropYamlSection = parentEl.createDiv({ cls: ERT_CLASSES.STACK });

    const backdropYamlHeading = new Settings(backdropYamlSection)
        .setName(t('settings.beats.backdrop.name'))
        .setDesc(t('settings.beats.backdrop.desc'));
    const backdropYamlToggleBtn = withAccessibleLabel(backdropYamlHeading.controlEl.createEl('button', {
        cls: ERT_CLASSES.ICON_BTN,
        attr: { type: 'button' }
    }), t('settings.beats.backdrop.showLabel'));
    const refreshBackdropYamlToggle = () => {
        const expanded = plugin.settings.enableBackdropYamlEditor ?? false;
        setIcon(backdropYamlToggleBtn, expanded ? 'chevron-down' : 'chevron-right');
        setAccessibleLabel(backdropYamlToggleBtn, expanded ? t('settings.beats.backdrop.hideLabel') : t('settings.beats.backdrop.showLabel'));
    };
    refreshBackdropYamlToggle();

    const backdropYamlContainer = backdropYamlSection.createDiv({ cls: ['ert-panel', 'ert-advanced-template-card'] });

    // ─── Backdrop hover metadata helpers ─────────────────────────────────
    const getBackdropHoverMetadata = (key: string): HoverMetadataField | undefined => {
        return (plugin.settings.backdropHoverMetadataFields ?? []).find(f => f.key === key);
    };

    const setBackdropHoverMetadata = (key: string, icon: string, enabled: boolean) => {
        if (!plugin.settings.backdropHoverMetadataFields) {
            plugin.settings.backdropHoverMetadataFields = [];
        }
        const existing = plugin.settings.backdropHoverMetadataFields.find(f => f.key === key);
        if (existing) {
            existing.icon = icon;
            existing.enabled = enabled;
        } else {
            plugin.settings.backdropHoverMetadataFields.push({ key, label: key, icon, enabled });
        }
        void plugin.saveSettings();
    };

    const removeBackdropHoverMetadata = (key: string) => {
        if (plugin.settings.backdropHoverMetadataFields) {
            plugin.settings.backdropHoverMetadataFields = plugin.settings.backdropHoverMetadataFields.filter(f => f.key !== key);
            void plugin.saveSettings();
        }
    };

    const renameBackdropHoverMetadataKey = (oldKey: string, newKey: string) => {
        const existing = plugin.settings.backdropHoverMetadataFields?.find(f => f.key === oldKey);
        if (existing) {
            existing.key = newKey;
            void plugin.saveSettings();
        }
    };

    let updateBackdropHoverPreview: (() => void) | undefined;

    const getBackdropBaseTemplate = (): string => plugin.settings.backdropYamlTemplates?.base ?? BUILT_IN_BACKDROP_BASE;
    // `Synopsis` is legacy for Backdrop and should not be written by new templates.
    const backdropDisallowedNewWriteKeys = new Set(['Synopsis']);
    const backdropReservedSystemKeys = new Set(['id', 'class']);
    const normalizeBackdropFieldKey = (value: string): string => {
        return (value || '')
            .replace(/\p{Cc}+/gu, ' ')
            .replace(/:/g, ' - ')
            .replace(/\s+/g, ' ')
            .trim();
    };
    const backdropKeyMatch = (value: string): string => normalizeBackdropFieldKey(value).toLowerCase();
    const isChapterKey = (value: string): boolean => backdropKeyMatch(value) === backdropKeyMatch(SHARED_CHAPTER_FIELD_KEY);
    // Chapter is always a backdrop property; its own locked row stands for it.
    const getBackdropBaseKeys = (): string[] => extractKeysInOrder(getBackdropBaseTemplate()).filter(k => !isChapterKey(k));
    const isBackdropBaseKey = (value: string): boolean => {
        const match = backdropKeyMatch(value);
        return isChapterKey(value) || getBackdropBaseKeys().some(baseKey => backdropKeyMatch(baseKey) === match);
    };
    const isBackdropLegacyKey = (value: string): boolean => {
        const match = backdropKeyMatch(value);
        return [...backdropDisallowedNewWriteKeys].some(legacyKey => backdropKeyMatch(legacyKey) === match);
    };
    const isBackdropReservedSystemKey = (value: string): boolean => {
        return backdropReservedSystemKeys.has(backdropKeyMatch(value));
    };
    const backdropHasCustomKey = (entries: FieldEntry[], value: string, skipIndex?: number): boolean => {
        const match = backdropKeyMatch(value);
        return entries.some((entry, index) => index !== skipIndex && backdropKeyMatch(entry.key) === match);
    };

    const renderBackdropYamlEditor = () => {
        backdropYamlContainer.empty();
        const isExpanded = plugin.settings.enableBackdropYamlEditor ?? false;
        backdropYamlContainer.toggleClass('ert-settings-hidden', !isExpanded);
        if (!isExpanded) return;

        const currentBackdropAdvanced = plugin.settings.backdropYamlTemplates?.advanced ?? '';
        const backdropAdvancedObj = safeParseYaml(currentBackdropAdvanced);

        const backdropEntries = extractKeysInOrder(currentBackdropAdvanced)
            .filter(k => !isBackdropBaseKey(k))
            .map(key => ({ key, value: backdropAdvancedObj[key] ?? '', required: false }));

        let backdropWorkingEntries: FieldEntry[] = backdropEntries;

        const saveBackdropEntries = (nextEntries: FieldEntry[]) => {
            backdropWorkingEntries = nextEntries;
            const yaml = buildYamlFromEntries(nextEntries);
            if (!plugin.settings.backdropYamlTemplates) {
                plugin.settings.backdropYamlTemplates = {
                    base: getBackdropBaseTemplate(),
                    advanced: '',
                };
            }
            plugin.settings.backdropYamlTemplates.advanced = yaml;
            void plugin.saveSettings();
        };

        const rerenderBackdropYaml = (next?: FieldEntry[]) => {
            const data = next ?? backdropWorkingEntries;
            backdropWorkingEntries = data;
            backdropYamlContainer.empty();
            const isExpanded = plugin.settings.enableBackdropYamlEditor ?? false;
            backdropYamlContainer.toggleClass('ert-settings-hidden', !isExpanded);
            if (!isExpanded) return;

            // Read-only base fields (collapsed summary)
            const baseCard = backdropYamlContainer.createDiv({ cls: 'ert-template-base-summary' });
            baseCard.createDiv({ cls: 'ert-template-base-heading', text: t('settings.beats.beatFields.baseFieldsHeading') });
            const basePills = baseCard.createDiv({ cls: 'ert-template-base-pills' });
            getBackdropBaseKeys().forEach(k => {
                basePills.createSpan({ cls: 'ert-template-base-pill', text: k });
            });

            backdropYamlContainer.createDiv({ cls: 'ert-template-section-label', text: t('settings.beats.beatFields.customFieldsHeading') });

            // Refuse a name the backdrop template can't take. Returns the clean name, or null.
            const acceptBackdropKey = (raw: string, skipIndex?: number): string | null => {
                const k = normalizeBackdropFieldKey(raw);
                if (!k || !hasBeatReadableText(k)) {
                    new Notice(t('settings.beats.beatFields.keyRequiredNotice'));
                    return null;
                }
                if (isBackdropReservedSystemKey(k)) {
                    new Notice(`"${k}" ${t('settings.beats.backdrop.systemManagedNotice')}`);
                    return null;
                }
                if (isBackdropBaseKey(k)) {
                    new Notice(`"${k}" ${t('settings.beats.backdrop.baseFieldNotice')}`);
                    return null;
                }
                if (isBackdropLegacyKey(k)) {
                    new Notice(`"${k}" ${t('settings.beats.backdrop.legacyKeyNotice')}`);
                    return null;
                }
                if (backdropHasCustomKey(backdropWorkingEntries, k, skipIndex)) {
                    new Notice(t('settings.beats.beatFields.keyExistsNotice', { key: k }));
                    return null;
                }
                return k;
            };

            const chapterHover = getBackdropHoverMetadata(SHARED_CHAPTER_FIELD_KEY);
            const chapterRow: PropertyRowSpec = {
                key: SHARED_CHAPTER_FIELD_KEY,
                value: '',
                icon: chapterHover?.icon ?? DEFAULT_HOVER_ICON,
                hover: chapterHover?.enabled ?? false,
                locked: true,
                onHoverChange: (icon, enabled) => {
                    setBackdropHoverMetadata(SHARED_CHAPTER_FIELD_KEY, icon, enabled);
                    updateBackdropHoverPreview?.();
                },
            };

            // Value edits do not rebuild the rows, so handlers read the live list.
            const backdropRow = (entry: FieldEntry, idx: number): PropertyRowSpec => {
                const hoverMeta = getBackdropHoverMetadata(entry.key);
                return {
                    key: entry.key,
                    value: entry.value,
                    icon: hoverMeta?.icon ?? DEFAULT_HOVER_ICON,
                    hover: hoverMeta?.enabled ?? false,
                    moveIndex: idx,
                    onHoverChange: (icon, enabled) => {
                        setBackdropHoverMetadata(entry.key, icon, enabled);
                        updateBackdropHoverPreview?.();
                    },
                    onRename: (raw) => {
                        const current = backdropWorkingEntries[idx];
                        if (!normalizeBackdropFieldKey(raw) || backdropKeyMatch(raw) === backdropKeyMatch(current.key)) return false;
                        const newKey = acceptBackdropKey(raw, idx);
                        if (!newKey) return false;
                        renameBackdropHoverMetadataKey(current.key, newKey);
                        const next = backdropWorkingEntries.map((e, i) => i === idx ? { ...e, key: newKey } : e);
                        saveBackdropEntries(next);
                        rerenderBackdropYaml(next);
                        updateBackdropHoverPreview?.();
                        return true;
                    },
                    onValueChange: (text) => {
                        const next = backdropWorkingEntries.map((e, i) => i === idx ? { ...e, value: text } : e);
                        saveBackdropEntries(next);
                    },
                    onDelete: () => {
                        removeBackdropHoverMetadata(backdropWorkingEntries[idx].key);
                        const next = backdropWorkingEntries.filter((_, i) => i !== idx);
                        saveBackdropEntries(next);
                        rerenderBackdropYaml(next);
                        updateBackdropHoverPreview?.();
                    },
                };
            };

            renderPropertyTable(backdropYamlContainer, {
                rows: [chapterRow, ...data.map(backdropRow)],
                onMove: (from, to) => {
                    const next = [...backdropWorkingEntries];
                    const [moved] = next.splice(from, 1);
                    next.splice(to, 0, moved);
                    saveBackdropEntries(next);
                    rerenderBackdropYaml(next);
                },
                onAdd: (draft) => {
                    const k = acceptBackdropKey(draft.key);
                    if (!k) return false;
                    if (draft.hover || draft.icon !== DEFAULT_HOVER_ICON) {
                        setBackdropHoverMetadata(k, draft.icon, draft.hover);
                    }
                    const next = [...backdropWorkingEntries, { key: k, value: draft.value || '', required: false }];
                    saveBackdropEntries(next);
                    rerenderBackdropYaml(next);
                    updateBackdropHoverPreview?.();
                    return true;
                },
                onReset: async () => {
                    // Reset changes only these settings. No backdrop note is touched.
                    const customNames = backdropWorkingEntries.map(entry => entry.key);
                    const removes = customNames.length === 1
                        ? t('ui.beatSetEdits.backdropResetRemovesOne', { field: customNames[0] })
                        : customNames.length > 1
                            ? t('ui.beatSetEdits.backdropResetRemovesMany', { fields: joinNames(customNames) })
                            : '';
                    const confirmed = await confirmPropertyReset(app, {
                        badge: t('ui.beatSetEdits.backdropResetBadge'),
                        title: t('ui.beatSetEdits.backdropResetTitle'),
                        subtitle: [removes, t('ui.beatSetEdits.backdropResetKeeps')].filter(Boolean).join(' '),
                        confirm: t('ui.propertyRows.resetToBuiltIn'),
                    });
                    if (!confirmed) return;
                    // The built-in set: the default base fields and no custom properties. The
                    // removed properties lose their Hover ticks; Chapter and built-in ones keep theirs.
                    const removed = new Set(customNames.map(backdropKeyMatch));
                    plugin.settings.backdropYamlTemplates = { base: BUILT_IN_BACKDROP_BASE, advanced: BUILT_IN_BACKDROP_ADVANCED };
                    plugin.settings.backdropHoverMetadataFields = (plugin.settings.backdropHoverMetadataFields ?? [])
                        .filter(field => !removed.has(backdropKeyMatch(field.key)));
                    await plugin.saveSettings();
                    renderBackdropYamlEditor();
                    updateBackdropHoverPreview?.();
                },
            });
        };

        rerenderBackdropYaml(backdropEntries);
    };

    // SAFE: Settings sections are standalone functions without Component lifecycle
    backdropYamlToggleBtn.addEventListener('click', () => { void (async () => {
        const next = !(plugin.settings.enableBackdropYamlEditor ?? false);
        plugin.settings.enableBackdropYamlEditor = next;
        refreshBackdropYamlToggle();
        await plugin.saveSettings();
        renderBackdropYamlEditor();
        renderBackdropHoverPreview();
    })(); });

    renderBackdropYamlEditor();

    // ─── BACKDROP HOVER METADATA PREVIEW ─────────────────────────────────
    const backdropHoverPreviewContainer = backdropYamlSection.createDiv({
        cls: ['ert-previewFrame', 'ert-previewFrame--center', 'ert-previewFrame--flush'],
        attr: { 'data-preview': 'backdrop-metadata' }
    });
    const backdropHoverPreviewHeading = backdropHoverPreviewContainer.createDiv({ cls: 'ert-planetary-preview-heading', text: t('settings.beats.backdrop.hoverPreviewHeading') });
    const backdropHoverPreviewBody = backdropHoverPreviewContainer.createDiv({ cls: ['ert-hover-preview-body', 'ert-stack'] });

    const renderBackdropHoverPreview = () => {
        backdropHoverPreviewBody.empty();
        const enabledFields = (plugin.settings.backdropHoverMetadataFields ?? []).filter(f => f.enabled);
        const currentBackdropAdv = plugin.settings.backdropYamlTemplates?.advanced ?? '';
        const templateObj = safeParseYaml(currentBackdropAdv);

        const backdropEditorVisible = plugin.settings.enableBackdropYamlEditor ?? false;
        if (!backdropEditorVisible || enabledFields.length === 0) {
            backdropHoverPreviewContainer.toggleClass('ert-settings-hidden', !backdropEditorVisible);
            backdropHoverPreviewHeading.setText(t('settings.beats.backdrop.hoverPreviewNoneEnabled'));
            backdropHoverPreviewBody.createDiv({ text: t('settings.beats.backdrop.hoverPreviewEnableHint'), cls: 'ert-hover-preview-empty' });
            return;
        }
        backdropHoverPreviewContainer.removeClass('ert-settings-hidden');
        backdropHoverPreviewHeading.setText(t('ui.beatPropertiesSection.backdropHoverPreviewHeadingCount', { fields: tCount('field', enabledFields.length) }));

        enabledFields.forEach(field => {
            const lineEl = backdropHoverPreviewBody.createDiv({ cls: 'ert-hover-preview-line' });
            const iconEl = lineEl.createSpan({ cls: 'ert-hover-preview-icon' });
            setIcon(iconEl, field.icon || DEFAULT_HOVER_ICON);
            const value = templateObj[field.key];
            const valueStr = Array.isArray(value) ? value.join(', ') : (value ?? '');
            const displayText = valueStr ? `${field.key}: ${valueStr}` : field.key;
            lineEl.createSpan({ text: displayText, cls: 'ert-hover-preview-text' });
        });
    };

    updateBackdropHoverPreview = renderBackdropHoverPreview;
    renderBackdropHoverPreview();

    return { section: backdropYamlSection, toggleBtn: backdropYamlToggleBtn };
}
