import { App, Notice, Setting as Settings, setIcon, type ButtonComponent, type DropdownComponent } from 'obsidian';
import { setAccessibleLabel } from '../../utils/domTooltip';
import type RadialTimelinePlugin from '../../main';
import { normalizeReadability } from '../../utils/readability';
import { clearFontMetricsCaches } from '../../renderer/utils/FontMetricsCache';
import { getFormattingLocale, t, tCount } from '../../i18n';
import { SETTINGS_SNAPSHOT_FOLDER, type SettingsSnapshot } from '../settingsSnapshots';
import { SavedPlacesModal } from '../../sceneTime/SavedPlacesModal';
import { confirmWithErtModal } from '../../modals/ErtConfirmModal';
import { markerFolderControl } from '../markerFolderPicker';
import { addPathChip } from '../pathChip';
import { FolderLocationModal } from '../../modals/FolderLocationModal';
import { DEFAULT_SETTINGS } from '../defaults';
import { resolveExportOutputFolder, escapesVaultRoot } from '../../utils/aiOutput';
import { systemFolderPath } from '../../utils/systemFolder';
import { ERT_CLASSES, ERT_DATA } from '../../ui/classes';
import { renderInstrumentHeader } from '../../ui/ErtModal';
import { docsUrl } from '../../utils/docsUrl';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { IMPACT_FULL } from '../SettingImpact';
import { countContentLogFiles, resolveLogsRoot } from '../../ai/log';
import { renderMetadataSection } from './MetadataSection';
import {
    bookChapterContext,
    buildTimelineChapterResolverItems,
    chapterFolderLevels,
    collapseTimelineChapterMarkersByResolvedBoundary,
    parseChapterSourceOption,
    resolveChapters,
    resolveTimelineChapterMarkers
} from '../../utils/timelineChapters';
import { getActiveBook } from '../../utils/books';
import { openBookRenumber, planBookRenumber } from '../../services/BookRenumberService';
import { refreshWritingStudios } from '../../writingStudio/openWritingStudio';

export interface AdvancedSectionLifecycle {
    refreshActiveBook: () => void;
    dispose: () => void;
}

export function renderConfigurationSection(params: {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
}): AdvancedSectionLifecycle {
    const { app, plugin, containerEl } = params;
    containerEl.addClass('ert-adv-panel', ERT_CLASSES.STACK);

    let disposed = false;
    let chapterSourceGen = 0;
    let chapterMarkerGen = 0;
    let renumberGen = 0;
    let pendingIdleHandle: number | null = null;

    // ─────────────────────────────────────────────────────────────────────────
    // TITLE BAR
    // ─────────────────────────────────────────────────────────────────────────
    const headerHost = containerEl.createDiv({ cls: ERT_CLASSES.STACK });
    const drawHeader = (): void => {
        headerHost.empty();
        renderInstrumentHeader(headerHost, {
            title: t('ui.settingsTab.advancedHeaderTitle'),
            subtitle: t('ui.settingsTab.advancedSubtitle'),
            context: plugin.getActiveBookTitle(),
            wikiUrl: docsUrl('Settings-Advanced'),
            wikiLabel: t('ui.settingsTab.wikiAria'),
        });
    };
    drawHeader();

    const createZone = (title: string, sectionKey: string): HTMLElement => {
        const zone = containerEl.createDiv({
            cls: 'ert-adv-zone',
            attr: { [ERT_DATA.SECTION]: sectionKey },
        });
        const head = zone.createDiv({ cls: 'ert-adv-zone__head' });
        head.createDiv({ cls: 'ert-adv-zone__title', text: title });
        return zone.createDiv({ cls: 'ert-adv-zone__rows' });
    };

    const createDenseRow = (
        parent: HTMLElement,
        options: {
            title: string;
            description: string;
            /** Lucide icon shown before the title. */
            icon?: string;
            control: (setting: Settings) => void;
        }
    ): Settings => {
        const row = new Settings(parent)
            .setName(options.title)
            .setDesc(options.description);
        row.settingEl.addClass('ert-settingRow', 'ert-adv-row');
        if (options.icon) {
            const iconEl = createSpan({ cls: 'ert-config-row-icon', attr: { 'aria-hidden': 'true' } });
            setIcon(iconEl, options.icon);
            row.nameEl.prepend(iconEl);
        }
        options.control(row);
        // A row with a dropdown stacks in a narrow panel, toggle or not (a class, not :has()).
        row.settingEl.toggleClass('ert-adv-row--select', row.controlEl.querySelector('select') !== null);
        return row;
    };

    const fitDropdown = (drop: DropdownComponent, options: { minPx?: number; maxPx?: number } = {}): void => {
        drop.selectEl.addClass('ert-input', 'ert-input--sm', 'ert-input--fit-selected', 'ert-setting-dropdown');
        fitSelectToSelectedLabel(drop.selectEl, {
            minPx: options.minPx ?? 108,
            maxPx: options.maxPx ?? 260,
            extraPx: 18,
        });
    };

    // ─────────────────────────────────────────────────────────────────────────
    // ZONE 1: TIMELINE DISPLAY
    // ─────────────────────────────────────────────────────────────────────────
    const displayRows = createZone(t('ui.configurationSection.timelineDisplayTitle'), 'advanced-display');

    createDenseRow(displayRows, {
        title: t('settings.configuration.autoExpand.name'),
        description: t('settings.configuration.autoExpand.desc'),
        icon: 'unfold-horizontal',
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.enableSceneTitleAutoExpand ?? true)
                .onChange(async (value) => {
                    plugin.settings.enableSceneTitleAutoExpand = value;
                    await plugin.saveSettings();
                }));
        }
    });

    createDenseRow(displayRows, {
        title: t('ui.sceneDetails.destination'),
        description: t('ui.sceneDetails.destinationHelp'),
        icon: 'columns-2',
        control: setting => {
            setting.addDropdown(dropdown => {
                dropdown
                    .addOption('beside', t('ui.sceneDetails.beside'))
                    .addOption('current', t('ui.sceneDetails.current'))
                    .setValue(plugin.settings.sceneOpenDestination ?? 'beside')
                    .onChange(async value => {
                        plugin.settings.sceneOpenDestination = value === 'beside' ? 'beside' : 'current';
                        fitDropdown(dropdown);
                        await plugin.saveSettings();
                    });
                fitDropdown(dropdown);
            });
        }
    });

    createDenseRow(displayRows, {
        title: t('ui.configurationSection.recentMovesName'),
        description: t('ui.configurationSection.recentMovesDesc'),
        icon: 'history',
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.showRecentMovesOverlay ?? true)
                .onChange(async (value) => {
                    plugin.settings.showRecentMovesOverlay = value;
                    await plugin.saveSettings();
                    plugin.onSettingChanged(IMPACT_FULL);
                }));
        }
    });

    createDenseRow(displayRows, {
        title: t('settings.configuration.readability.name'),
        description: t('settings.configuration.readability.desc'),
        icon: 'a-large-small',
        control: (setting) => {
            setting.addDropdown(drop => {
                drop.addOption('normal', t('settings.configuration.readability.normal'));
                drop.addOption('follow', t('settings.configuration.readability.follow'));
                drop.setValue(plugin.settings.readabilityScale ?? 'normal');
                drop.onChange(async (value) => {
                    plugin.settings.readabilityScale = normalizeReadability(value);
                    fitDropdown(drop, { minPx: 92 });
                    await plugin.saveSettings();
                    clearFontMetricsCaches(); // Clear cached measurements for new scale
                    plugin.onSettingChanged(IMPACT_FULL); // Tier 3: font sizes/spacing change across entire timeline
                });
                fitDropdown(drop, { minPx: 92 });
            });
        }
    });

    // ─────────────────────────────────────────────────────────────────────────
    // ZONE 2: CHAPTERS & SCENE NOTES
    // ─────────────────────────────────────────────────────────────────────────
    const chaptersNotesRows = createZone(t('ui.configurationSection.chaptersNotesTitle'), 'advanced-chapters-notes');

    const buildChapterMarkerDescription = (status?: string): string => {
        const base = t('settings.configuration.chapterMarkers.desc');
        return status ? t('ui.configurationSection.chapterMarkersDescWithStatus', { desc: base, status }) : base;
    };

    const chapterMarkerSetting = createDenseRow(chaptersNotesRows, {
        title: t('settings.configuration.chapterMarkers.name'),
        description: buildChapterMarkerDescription(),
        icon: 'bookmark',
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.showChapterMarkers ?? false)
                .onChange(async (value) => {
                    plugin.settings.showChapterMarkers = value;
                    await plugin.saveSettings();
                    plugin.onSettingChanged(IMPACT_FULL);
                }));
        }
    });

    // Chapter source (per book): the Chapter property, or a folder level under
    // the book's folder. Every chapter surface resolves chapters from it.
    let chapterSourceDropdown: DropdownComponent | null = null;
    const chapterSourceSetting = createDenseRow(chaptersNotesRows, {
        title: t('settings.configuration.chapterSource.name'),
        description: t('settings.configuration.chapterSource.desc'),
        icon: 'folder-tree',
        control: (setting) => {
            setting.addDropdown(drop => {
                chapterSourceDropdown = drop;
                drop.selectEl.addClass('ert-input', 'ert-input--sm', 'ert-input--fit-selected', 'ert-setting-dropdown');
                drop.onChange(async (value) => {
                    const book = getActiveBook(plugin.settings);
                    if (!book) return;
                    book.chapterSource = parseChapterSourceOption(value);
                    fitDropdown(drop, { maxPx: 280 });
                    await plugin.saveSettings();
                    plugin.onSettingChanged(IMPACT_FULL);
                    refreshWritingStudios(plugin.app);
                    void refreshChapterMarkerStatus();
                    void refreshChapterSource();
                });
            });
        }
    });

    /** Fill the Chapter source choices for the active book: the property, then each folder level with example names. */
    const refreshChapterSource = async (): Promise<void> => {
        const drop = chapterSourceDropdown;
        if (!drop || disposed) return;
        const token = ++chapterSourceGen;
        const book = getActiveBook(plugin.settings);
        if (!book || !book.sourceFolder) {
            drop.selectEl.empty();
            drop.addOption('property', t('settings.configuration.chapterSource.property'));
            drop.setDisabled(true);
            fitDropdown(drop, { maxPx: 280 });
            chapterSourceSetting.setDesc(t('settings.configuration.chapterSource.noBook'));
            return;
        }
        let scenes: Array<ReturnType<typeof buildTimelineChapterResolverItems>[number] & { path: string }>;
        try {
            scenes = buildTimelineChapterResolverItems(await plugin.getSceneData({ sourcePath: book.sourceFolder }))
                .filter((scene): scene is typeof scene & { path: string } => !!scene.path);
        } catch (error) {
            if (disposed || token !== chapterSourceGen) return;
            // Fail clearly: show the saved choice, locked, and say the scan failed.
            console.error('Chapter source scan failed:', error);
            const saved = book.chapterSource ?? { kind: 'property' as const };
            drop.selectEl.empty();
            if (saved.kind === 'property') {
                drop.addOption('property', t('settings.configuration.chapterSource.property'));
                drop.setValue('property');
            } else {
                const savedValue = `folder:${saved.depth}`;
                drop.addOption(savedValue, t('settings.configuration.chapterSource.folderLevel', { level: saved.depth, examples: '…' }));
                drop.setValue(savedValue);
            }
            drop.setDisabled(true);
            fitDropdown(drop, { maxPx: 280 });
            chapterSourceSetting.setDesc(t('settings.configuration.chapterSource.scanFailed'));
            return;
        }
        if (disposed || token !== chapterSourceGen) return;
        drop.selectEl.empty();
        drop.setDisabled(false);
        const levels = chapterFolderLevels(scenes.map(scene => scene.path), book.sourceFolder);
        drop.addOption('property', t('settings.configuration.chapterSource.property'));
        levels.forEach((names, index) => {
            const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ', …' : '');
            drop.addOption(`folder:${index + 1}`, t('settings.configuration.chapterSource.folderLevel', { level: index + 1, examples: shown }));
        });
        const source = book.chapterSource ?? { kind: 'property' as const };
        const value = source.kind === 'property' ? 'property' : `folder:${source.depth}`;
        // A chosen level the book no longer has stays visible as chosen, so nothing changes silently.
        if (source.kind === 'folder' && source.depth > levels.length) {
            drop.addOption(value, t('settings.configuration.chapterSource.folderLevel', { level: source.depth, examples: t('settings.configuration.chapterSource.noFolders') }));
        }
        drop.setValue(value);
        fitDropdown(drop, { maxPx: 280 });
        const split = source.kind === 'folder'
            ? [...new Set(resolveChapters(scenes, bookChapterContext(book)).chapters.filter(chapter => chapter.split).map(chapter => chapter.title))]
            : [];
        chapterSourceSetting.setDesc(split.length > 0
            ? t('settings.configuration.chapterSource.splitWarning', { desc: t('settings.configuration.chapterSource.desc'), chapters: split.join(', ') })
            : t('settings.configuration.chapterSource.desc'));
    };

    // Time margin notation ticks: paired inline dropdown (what the ticks show) + toggle.
    let timeShowsDropdown: DropdownComponent | null = null;
    const syncTimeShowsState = (enabled: boolean): void => {
        if (!timeShowsDropdown) return;
        timeShowsDropdown.setDisabled(!enabled);
        timeShowsDropdown.selectEl.toggleClass('ert-adv-control--muted', !enabled);
    };
    const initialTimeTicksOn = plugin.settings.showSceneTimeCueBar !== false;
    createDenseRow(chaptersNotesRows, {
        title: t('ui.configurationSection.sceneTimeCueBarName'),
        description: t('ui.configurationSection.sceneTimeCueBarDesc'),
        icon: 'git-commit-vertical',
        control: (setting) => {
            setting.addDropdown(dropdown => {
                timeShowsDropdown = dropdown;
                setAccessibleLabel(dropdown.selectEl, t('ui.configurationSection.sceneTimeShowsName'));
                dropdown
                    .addOption('both', t('ui.configurationSection.sceneTimeShowsBoth'))
                    .addOption('time', t('ui.configurationSection.sceneTimeShowsTime'))
                    .addOption('clock', t('ui.configurationSection.sceneTimeShowsClock'))
                    .setValue(plugin.settings.sceneTimeShows ?? 'both')
                    .onChange(async (value) => {
                        plugin.settings.sceneTimeShows = value === 'time' || value === 'clock' ? value : 'both';
                        fitDropdown(dropdown);
                        await plugin.saveSettings();
                    });
                fitDropdown(dropdown);
                syncTimeShowsState(initialTimeTicksOn);
            });
            setting.addToggle(toggle => toggle
                .setValue(initialTimeTicksOn)
                .onChange(async (value) => {
                    plugin.settings.showSceneTimeCueBar = value;
                    syncTimeShowsState(value);
                    await plugin.saveSettings();
                }));
        }
    });

    const sceneTime = plugin.sceneTime;
    if (sceneTime?.hasSavedPlaces) {
        createDenseRow(chaptersNotesRows, {
            title: t('sceneTime.travel.saved'),
            description: t('sceneTime.travel.manageHelp'),
            icon: 'map-pin',
            control: setting => {
                setting.addButton(button => button.setButtonText(t('sceneTime.travel.manage'))
                    .onClick(() => new SavedPlacesModal(sceneTime).open()));
            },
        });
    }

    const refreshChapterMarkerStatus = async (): Promise<void> => {
        if (disposed) return;
        const token = ++chapterMarkerGen;
        try {
            const chapterResolverItems = buildTimelineChapterResolverItems(await plugin.getSceneData());
            if (disposed || token !== chapterMarkerGen) return;
            const chapterCount = collapseTimelineChapterMarkersByResolvedBoundary(
                resolveTimelineChapterMarkers(chapterResolverItems, bookChapterContext(getActiveBook(plugin.settings)))
            ).length;
            chapterMarkerSetting.setDesc(buildChapterMarkerDescription(
                chapterCount > 0
                    ? t('ui.configurationSection.chapterMarkersActive', { markers: tCount('activeChapterMarker', chapterCount) })
                    : t('ui.configurationSection.chapterMarkersNone')
            ));
        } catch (error) {
            if (disposed || token !== chapterMarkerGen) return;
            // Fail clearly: a failed scan is not "no markers".
            console.error('Chapter marker scan failed:', error);
            chapterMarkerSetting.setDesc(buildChapterMarkerDescription(t('ui.configurationSection.chapterMarkersScanFailed')));
        }
    };

    // ─────────────────────────────────────────────────────────────────────────
    // ZONE 3: SCHEMA & MANUSCRIPT
    // ─────────────────────────────────────────────────────────────────────────
    const schemaRows = createZone(t('ui.configurationSection.schemaManuscriptTitle'), 'advanced-schema');

    renderMetadataSection({ app, plugin, containerEl: schemaRows, isDisposed: () => disposed });

    createDenseRow(schemaRows, {
        title: t('settings.configuration.rippleRename.name'),
        description: t('settings.configuration.rippleRename.desc'),
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.enableManuscriptRippleRename ?? DEFAULT_SETTINGS.enableManuscriptRippleRename ?? true) // SAFE: an unset setting shows its default
                .onChange(async (value) => {
                    plugin.settings.enableManuscriptRippleRename = value;
                    await plugin.saveSettings();
                }));
        }
    });

    // The same renumber a drag runs, on demand. The button says what is pending.
    let renumberButton: ButtonComponent | null = null;
    const recountRenumber = async (): Promise<void> => {
        const button = renumberButton;
        if (!button || disposed) return;
        const token = ++renumberGen;
        button.setButtonText(t('ui.bookRenumber.settingCounting')).setDisabled(true);
        let pending: number;
        try {
            pending = (await planBookRenumber(plugin)).needRename;
        } catch (error) {
            if (disposed || token !== renumberGen) return;
            // Leave the button usable: a click retries and reports the failure.
            console.error('Renumber count failed:', error);
            button.setButtonText(t('ui.bookRenumber.settingName')).setDisabled(false);
            return;
        }
        if (disposed || token !== renumberGen) return;
        if (pending === 0) {
            button.setButtonText(t('ui.bookRenumber.settingInOrder')).setDisabled(true);
            return;
        }
        button.setButtonText(t('ui.bookRenumber.settingButton', { notes: tCount('note', pending) })).setDisabled(false);
    };

    createDenseRow(schemaRows, {
        title: t('ui.bookRenumber.settingName'),
        description: t('ui.bookRenumber.settingDesc'),
        control: (setting) => {
            setting.addButton(button => {
                renumberButton = button;
                button.buttonEl.addClass('ert-adv-action-btn');
                button.onClick(() => {
                    void openBookRenumber(plugin, {
                        onDone: () => {
                            void recountRenumber();
                        }
                    });
                });
            });
        }
    });

    // ─────────────────────────────────────────────────────────────────────────
    // ZONE 4: FILES & LOGS
    // ─────────────────────────────────────────────────────────────────────────
    const filesLogsRows = createZone(t('ui.configurationSection.filesLogsTitle'), 'advanced-logs');

    const outputFolder = resolveLogsRoot();
    const exportFolderDefault = DEFAULT_SETTINGS.manuscriptOutputFolder || systemFolderPath('Export');

    const logsRow = createDenseRow(filesLogsRows, {
        title: t('settings.configuration.aiOutputFolder.name'),
        description: t('settings.configuration.aiOutputFolder.desc'),
        control: () => {}
    });
    addPathChip(logsRow, app, outputFolder);

    // Export folder is user-configurable. Manuscript, outline, and cue-card
    // exports land here. Writes go through the vault API, so the value must
    // stay inside the vault (validated on save). The row stays clean — just
    // the path chip, which opens a location modal with an autocomplete input.
    const exportRow = createDenseRow(filesLogsRows, {
        title: t('settings.configuration.manuscriptOutputFolder.name'),
        description: t('settings.configuration.manuscriptOutputFolder.desc'),
        control: () => {}
    });
    const openExportLocationModal = (): void => {
        new FolderLocationModal(app, {
            title: t('settings.configuration.manuscriptOutputFolder.name'),
            description: t('settings.configuration.manuscriptOutputFolder.desc'),
            value: plugin.settings.manuscriptOutputFolder || '',
            placeholder: exportFolderDefault,
            validate: (normalized) => escapesVaultRoot(normalized)
                ? t('ui.configurationSection.folderInsideVaultError')
                : null,
            onSave: async (normalized) => {
                const nextFolder = normalized || exportFolderDefault;
                plugin.settings.manuscriptOutputFolder = nextFolder;
                await plugin.saveSettings();
                if (!disposed) {
                    refreshExportChip(resolveExportOutputFolder(plugin));
                }
            }
        }).open();
    };
    const refreshExportChip = (folder: string): void => {
        const existing = exportRow.controlEl.querySelector<HTMLElement>(':scope > .ert-path-chips');
        if (existing) existing.remove();
        addPathChip(exportRow, app, folder, { onClick: openExportLocationModal });
    };
    refreshExportChip(resolveExportOutputFolder(plugin));

    const markerRow = createDenseRow(filesLogsRows, {
        title: t('markers.folder'),
        description: '',
        control: () => {}
    });
    markerRow.settingEl.setAttribute(ERT_DATA.SECTION, 'marker-folder');
    const refreshMarkerFolder = markerFolderControl(plugin, markerRow, () => disposed);
    refreshMarkerFolder();

    const apiLoggingSetting = createDenseRow(filesLogsRows, {
        title: t('ui.configurationSection.contentLogsName'),
        description: t('ui.configurationSection.contentLogsDesc'),
        control: (setting) => {
            setting.addToggle(toggle => toggle
                .setValue(plugin.settings.logApiInteractions)
                .onChange(async (value) => {
                    plugin.settings.logApiInteractions = value;
                    await plugin.saveSettings();
                }));
        }
    });
    const contentChip = addPathChip(apiLoggingSetting, app, outputFolder, { label: t('ui.configurationSection.contentLogsChip') });

    // Copies of the settings file (settings/settingsSnapshots.ts): one by hand now, or one put back.
    const copyLabel = (copy: SettingsSnapshot): string => {
        if (copy.kind === 'current') return t('ui.configurationSection.settingsCopyCurrent');
        const [year, month, day] = copy.day.split('-').map(Number);
        const date = new Date(year, month - 1, day).toLocaleDateString(getFormattingLocale(), { day: 'numeric', month: 'long', year: 'numeric' });
        if (copy.kind === 'daily') return t('ui.configurationSection.settingsCopyDaily', { date });
        const key = copy.kind === 'before-replace' ? 'settingsCopyBeforeReplace'
            : copy.kind === 'by-hand' ? 'settingsCopyByHand'
            : copy.kind === 'before-sync' ? 'settingsCopyBeforeSync' : 'settingsCopyBeforeRestore';
        return t(`ui.configurationSection.${key}`, { date, time: copy.time ?? '' });
    };
    let copies: SettingsSnapshot[] = [];
    let copyDropdown: DropdownComponent | null = null;
    let restoreButton: ButtonComponent | null = null;
    let copiesGen = 0;
    const refreshCopies = async (): Promise<void> => {
        const token = ++copiesGen;
        const found = await plugin.listSettingsSnapshots().catch((error: unknown) => {
            console.error('[Radial Timeline] Could not list settings copies:', error);
            return [] as SettingsSnapshot[];
        });
        // A listing that started earlier must not replace a newer one.
        if (disposed || token !== copiesGen || !copyDropdown) return;
        copies = found;
        const drop = copyDropdown;
        drop.selectEl.empty();
        if (copies.length === 0) drop.addOption('', t('ui.configurationSection.restoreSettingsNone'));
        for (const copy of copies) drop.addOption(copy.path, copyLabel(copy));
        drop.setValue(copies[0]?.path ?? '');
        fitDropdown(drop, { maxPx: 320 });
        restoreButton?.setDisabled(copies.length === 0);
    };

    const backUpRow = createDenseRow(filesLogsRows, {
        title: t('ui.configurationSection.backUpSettingsName'),
        description: t('ui.configurationSection.backUpSettingsDesc'),
        control: (setting) => {
            setting.addButton(button => {
                button.buttonEl.addClass('ert-adv-action-btn');
                button.setButtonText(t('ui.configurationSection.backUpSettingsButton'));
                button.onClick(async () => {
                    button.setDisabled(true);
                    try {
                        const path = await plugin.backUpSettingsNow();
                        new Notice(t('ui.configurationSection.backUpSettingsDone', { path }));
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        new Notice(t('ui.configurationSection.backUpSettingsFailed', { reason }), 0);
                    } finally {
                        if (!disposed) button.setDisabled(false);
                        void refreshCopies();
                    }
                });
            });
        }
    });
    addPathChip(backUpRow, app, SETTINGS_SNAPSHOT_FOLDER);

    createDenseRow(filesLogsRows, {
        title: t('ui.configurationSection.restoreSettingsName'),
        description: t('ui.configurationSection.restoreSettingsDesc'),
        control: (setting) => {
            setting.addDropdown(drop => {
                copyDropdown = drop;
                setAccessibleLabel(drop.selectEl, t('ui.configurationSection.restoreSettingsName'));
                drop.addOption('', t('ui.configurationSection.restoreSettingsNone'));
                fitDropdown(drop, { maxPx: 320 });
                drop.onChange(() => fitDropdown(drop, { maxPx: 320 }));
            });
            setting.addButton(button => {
                restoreButton = button;
                button.buttonEl.addClass('ert-adv-action-btn');
                button.setButtonText(t('ui.configurationSection.restoreSettingsButton')).setDisabled(true);
                button.onClick(async () => {
                    const copy = copies.find(item => item.path === copyDropdown?.getValue());
                    if (!copy) return;
                    const label = copyLabel(copy);
                    const preview = await plugin.previewSettingsSnapshot(copy.path).catch(() => null);
                    if (!preview || !Array.isArray(preview.books)) {
                        new Notice(t('ui.main.settingsCopyNotSettings'));
                        return;
                    }
                    // parseRecovery has checked that a title and an ID are text when a book has them.
                    const books = preview.books as Array<{ title?: string; id?: string }>;
                    const names = books.slice(0, 4).map(book => (book.title || book.id || '').slice(0, 65));
                    if (preview.books.length > 4) names.push(t('ui.configurationSection.restoreMoreBooks', { count: preview.books.length - 4 }));
                    const titles = names.length ? ' — ' + names.join(', ') : '';
                    const confirmed = await confirmWithErtModal(app, {
                        title: t('ui.configurationSection.restoreSettingsConfirmTitle', { copy: label }),
                        message: t('ui.configurationSection.restoreSettingsConfirmBody', { count: preview.books.length, titles }),
                        confirmText: t('ui.configurationSection.restoreSettingsButton'),
                    });
                    if (!confirmed) return;
                    button.setDisabled(true);
                    try {
                        const { saved } = await plugin.restoreSettingsSnapshot(copy.path, preview);
                        new Notice(saved
                            ? t('ui.configurationSection.restoreSettingsDone', { copy: label, folder: SETTINGS_SNAPSHOT_FOLDER })
                            : t('ui.configurationSection.restoreSettingsNotSaved', { copy: label }), saved ? 10000 : 0);
                    } catch (error) {
                        const reason = error instanceof Error ? error.message : String(error);
                        new Notice(t('ui.configurationSection.restoreSettingsFailed', { reason }), 0);
                    } finally {
                        // The settings window redraws after a restore; until then this row stays as it is.
                        if (!disposed) button.setDisabled(false);
                        void refreshCopies();
                    }
                });
            });
        }
    });

    const scheduleLogCount = (): void => {
        const runCount = () => {
            pendingIdleHandle = null;
            if (disposed) return;
            const fileCount = countContentLogFiles(plugin);
            contentChip.setCount(fileCount);
        };
        pendingIdleHandle = window.requestIdleCallback(runCount);
    };

    const runBookReads = (): void => {
        void refreshChapterSource();
        void refreshChapterMarkerStatus();
        void recountRenumber();
    };

    runBookReads();
    scheduleLogCount();
    void refreshCopies();

    return {
        refreshActiveBook: (): void => {
            if (disposed) return;
            drawHeader();
            refreshMarkerFolder();
            runBookReads();
        },
        dispose: (): void => {
            disposed = true;
            chapterSourceGen += 1;
            chapterMarkerGen += 1;
            renumberGen += 1;
            if (pendingIdleHandle !== null) {
                window.cancelIdleCallback(pendingIdleHandle);
                pendingIdleHandle = null;
            }
        },
    };
}
