import { setAccessibleLabel, withAccessibleLabel, withTooltip } from '../../utils/domTooltip';
import { Setting as Settings, TextComponent, setIcon, type DropdownComponent } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { computeCacheableValues } from '../../renderer/utils/Precompute';
import { DEFAULT_SETTINGS } from '../defaults';
import { colorSwatch, type ColorSwatchHandle } from '../../ui/ui';
import { completeHexColor } from '../../utils/colour';
import { bindHexTextInput } from '../../ui/hexTextInput';
import { ERT_DATA } from '../../ui/classes';
import { addHeadingIcon, addWikiLink, applyErtHeaderLayout } from '../wikiLink';
import { HERO_PATTERNS, DEFAULT_WORKING_PATTERN_ID, CUSTOM_PATTERN_ID_PREFIX, type HeroPattern } from '../../renderer/components/HeroPatterns';
import { LOOK_STATUSES, NO_PATTERN_ID, renderStatusTile, statusBase, statusLooks, type StatusLooks } from '../../renderer/utils/statusLook';
import type { Status } from '../../utils/constants';
import { mountSvgMarkup } from '../../utils/svgDom';
import { MAX_STORED_NAME_LENGTH, validateSvgPattern } from '../../renderer/components/heroPatternValidator';
import { DEFAULT_MAIN_PLOT_NAME } from '../../utils/mainPlot';
import { t } from '../../i18n';
import { bookOwnSubplotColors, subplotsWearingColor, timelineOwnSubplotColors, type SubplotColor } from '../../renderer/utils/subplotColors';
import { getActiveBook } from '../../utils/books';
import { bookSetup, changeBookSetup, timelineSetup } from '../../utils/bookSetup';
import { renderBookSetupRow } from './bookSetupRow';
import { renderColorThemeRow } from './colorThemeRow';
import { STAGES, stageColorList, stageColorsFrom } from '../../utils/colorThemes';
import { clearOwnSubplotColor, setOwnSubplotColor } from '../../utils/ownSubplotColors';

/**
 * Return the subplot name trimmed of surrounding whitespace.
 * No length truncation — the card is allowed to grow / wrap to fit the name.
 */
function normalizeSubplotLabel(value: string): string {
    return value.trim();
}

/** Each subplot's color on the timeline as it is scoped now, in ring order (backdrop lanes are not subplots). */
async function getTimelineSubplotColors(plugin: RadialTimelinePlugin): Promise<Map<string, SubplotColor>> {
    const ownSubplotColors = timelineOwnSubplotColors(plugin.settings);
    const palette = timelineSetup(plugin.settings).subplotColors;
    let scenes: TimelineItem[];
    try {
        // Read now, not from the last drawing: after a book switch that still holds the other book's scenes.
        scenes = await plugin.getTimelineSceneData();
    } catch { // SAFE: the labels are a convenience; the palette stays editable under its ring numbers
        return new Map();
    }
    if (scenes.length === 0) return new Map();
    return computeCacheableValues(plugin as unknown as PluginRendererFacade, scenes, { viewMode: 'narrative', ownSubplotColors, palette }).subplotColors; // SAFE: the plugin satisfies the renderer facade at runtime; the structural type is narrower than the class. Every mode has the same colors
}

/**
 * Save a color or pattern change and repaint every surface that shows it. Every
 * open timeline, not only the active one: their tiles share ids in the page, so
 * one left as it was would lend its old tile to the others.
 */
async function applyColorChange(plugin: RadialTimelinePlugin): Promise<void> {
    await plugin.saveSettings();
    plugin.setCSSColorVariables();
    plugin.getTimelineViews().forEach(view => { view.refreshTimeline(); });
    plugin.settingsTab?.colorsChanged();
}

/**
 * The active book's subplots that wear their own color (from a Canvas card
 * color), each editable, and each clearable back to its ring's palette color.
 * Shows nothing while no subplot has a color of its own. A color another ring
 * on the timeline also wears (another own color, or the main plot's first
 * palette color) stays as the author chose it, with that ring named beneath.
 * Returns the step that names those matches, for palette edits to rerun.
 */
function renderOwnSubplotColors(container: HTMLElement, plugin: RadialTimelinePlugin, onCleared: () => void): () => Promise<void> {
    container.empty();
    const book = getActiveBook(plugin.settings);
    const own = bookOwnSubplotColors(book);
    if (!book || own.size === 0) return async () => {};
    container.createDiv({ cls: 'ert-section-title', text: t('ui.colorsSection.ownColorsHeading', { book: book.title }) });
    container.createDiv({ cls: 'ert-section-desc', text: t('ui.colorsSection.ownColorsDesc') });
    const grid = container.createDiv({ cls: 'ert-color-grid' });
    const notes = new Map<string, HTMLElement>();
    const markShared = async (): Promise<void> => {
        const rings = await getTimelineSubplotColors(plugin);
        const colors = bookOwnSubplotColors(book);
        for (const [subplot, note] of notes) {
            const hex = colors.get(subplot);
            const sharing = hex && rings.has(subplot) ? subplotsWearingColor(rings, hex, subplot, timelineSetup(plugin.settings).subplotColors).map(normalizeSubplotLabel) : [];
            note.setText(sharing.length ? t('ui.colorsSection.ownColorShared', { subplots: sharing.join(', ') }) : '');
            note.hidden = sharing.length === 0;
        }
    };
    for (const [subplot, color] of own) {
        const cell = grid.createDiv({ cls: 'ert-color-grid-item' });
        cell.createDiv({ cls: 'ert-color-grid-label', text: subplot });
        const control = cell.createDiv({ cls: 'ert-color-grid-controls' });
        const note = cell.createDiv({ cls: 'setting-item-description' });
        note.hidden = true;
        notes.set(subplot, note);
        let inputRef: TextComponent | undefined;
        const save = async (value: string): Promise<string | null> => {
            const hex = completeHexColor(value);
            if (!hex) return null;
            setOwnSubplotColor(book, subplot, hex);
            await applyColorChange(plugin);
            void markShared();
            return hex;
        };
        const swatchHandle: ColorSwatchHandle = colorSwatch(control, {
            value: color,
            ariaLabel: t('ui.colorsSection.ownColorAriaLabel', { subplot }),
            plugin,
            onChange: (value) => { void (async () => {
                const hex = await save(value);
                if (hex) inputRef?.setValue(hex);
            })(); }
        });
        new Settings(control)
            .addText(text => {
                inputRef = text;
                text.inputEl.classList.add('ert-hex-input');
                text.setValue(color);
                bindHexTextInput(text, swatchHandle, async (hex) => { await save(hex); });
            })
            .addExtraButton(button => {
                withTooltip(button.setIcon('reset'), t('ui.colorsSection.ownColorClear'))
                    .onClick(async () => {
                        clearOwnSubplotColor(book, subplot);
                        await applyColorChange(plugin);
                        onCleared();
                    });
            });
    }
    void markShared();
    return markShared;
}

let previewCount = 0;

/** A strip painted as scenes of one status are, in each of the given stages from left to right. */
function drawStatusPreview(host: HTMLElement, status: Status, looks: StatusLooks, stageColors: readonly string[], width = 120, height = 30): void {
    host.empty();
    // A pattern's id is looked up across the whole window, so each drawing has its own.
    const id = `ert-status-preview-${++previewCount}-`;
    const band = width / stageColors.length;
    const tiles = stageColors.map((color, i) => renderStatusTile(`${id}${i}`, status, color, looks)).join('');
    const bands = stageColors.map((_, i) => `<rect x="${i * band}" width="${band}" height="${height}" fill="url(#${id}${i})"/>`).join('');
    mountSvgMarkup(host, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="none" aria-hidden="true"><defs>${tiles}</defs>${bands}</svg>`);
}

/** A custom pattern as Working wears it. */
function drawPatternPreview(host: HTMLElement, plugin: RadialTimelinePlugin, pattern: HeroPattern, width?: number, height?: number): void {
    const looks = statusLooks(plugin.settings);
    drawStatusPreview(host, 'Working', { ...looks, Working: { ...looks.Working, pattern } }, [plugin.settings.publishStageColors.Author], width, height);
}

interface CustomPatternsCardHandle {
    show: () => void;
    hide: () => void;
}

/** The pattern saved for a status, or undefined for its first look. */
function chosenPatternId(plugin: RadialTimelinePlugin, status: Status): string | undefined {
    return status === 'Working' ? plugin.settings.workingPatternId : plugin.settings.statusPatterns?.[status];
}

/** Save a status's pattern in the settings; null goes back to its first look, Wiggle for Working and none for the others. */
function choosePattern(plugin: RadialTimelinePlugin, status: Status, id: string | null): void {
    const { settings } = plugin;
    if (status === 'Working') {
        settings.workingPatternId = id ?? DEFAULT_WORKING_PATTERN_ID;
        return;
    }
    const patterns = { ...settings.statusPatterns };
    if (id === null || id === NO_PATTERN_ID) delete patterns[status];
    else patterns[status] = id;
    settings.statusPatterns = patterns;
}

/** Save a status's own color; null goes back to the shipped color, or for Complete the stage colors. */
function chooseColor(plugin: RadialTimelinePlugin, status: Status, hex: string | null): void {
    const colors = { ...plugin.settings.statusColors };
    if (hex) colors[status] = hex;
    else delete colors[status];
    plugin.settings.statusColors = colors;
}

function renderCustomPatternsCard(
    parent: HTMLElement,
    plugin: RadialTimelinePlugin,
    onListChanged: () => void
): CustomPatternsCardHandle {
    const card = parent.createDiv({ cls: 'ert-custom-patterns-card is-hidden' });

    const headerRow = card.createDiv({ cls: 'ert-custom-patterns-header' });
    const titleWrap = headerRow.createDiv({ cls: 'ert-custom-patterns-title' });
    titleWrap.createSpan({ text: t('ui.colorsSection.customPatternsTitle'), cls: 'ert-custom-patterns-title-text' });

    const desc = card.createEl('p', { cls: 'ert-color-section-desc' });
    desc.appendText(t('ui.colorsSection.customPatternsDescLead'));
    const link = desc.createEl('a', { text: 'heropatterns.com', href: 'https://heropatterns.com' });
    link.setAttr('target', '_blank');
    link.setAttr('rel', 'noopener');
    desc.appendText(t('ui.colorsSection.customPatternsUse'));

    // --- Existing custom patterns list ---
    const list = card.createDiv({ cls: 'ert-custom-patterns-list' });
    const renderList = () => {
        while (list.firstChild) list.removeChild(list.firstChild);
        const customs = plugin.settings.customWorkingPatterns ?? [];
        if (customs.length === 0) {
            list.createEl('p', { cls: 'ert-custom-patterns-empty', text: t('ui.colorsSection.noCustomPatterns') });
            return;
        }
        for (const p of customs) {
            const item = list.createDiv({ cls: 'ert-custom-patterns-item' });
            drawPatternPreview(item.createDiv({ cls: 'ert-status-look-preview' }), plugin, p, 60, 24);
            item.createSpan({ cls: 'ert-custom-patterns-item-name', text: p.name });
            const removeBtn = item.createEl('button', { cls: 'clickable-icon ert-custom-patterns-remove' });
            setIcon(removeBtn, 'trash-2');
            setAccessibleLabel(removeBtn, t('ui.colorsSection.removePatternAriaLabel', { name: p.name }));
            plugin.registerDomEvent(removeBtn, 'click', async () => {
                const next = (plugin.settings.customWorkingPatterns ?? []).filter(x => x.id !== p.id);
                plugin.settings.customWorkingPatterns = next;
                // A status that wore the removed pattern goes back to its first look.
                for (const status of LOOK_STATUSES) if (chosenPatternId(plugin, status) === p.id) choosePattern(plugin, status, null);
                renderList();
                onListChanged();
                await applyColorChange(plugin);
            });
        }
    };
    renderList();

    // --- Paste / validate / save ---
    const form = card.createDiv({ cls: 'ert-custom-patterns-form' });
    const nameInputWrap = form.createDiv({ cls: 'ert-custom-patterns-field' });
    nameInputWrap.createEl('label', { text: t('ui.colorsSection.nameLabel'), cls: 'ert-custom-patterns-label' });
    const nameInput = nameInputWrap.createEl('input', { cls: 'ert-input', attr: { type: 'text', maxlength: String(MAX_STORED_NAME_LENGTH), placeholder: t('ui.colorsSection.namePlaceholder') } });

    const svgInputWrap = form.createDiv({ cls: 'ert-custom-patterns-field' });
    svgInputWrap.createEl('label', { text: t('ui.colorsSection.svgMarkupLabel'), cls: 'ert-custom-patterns-label' });
    const svgInput = svgInputWrap.createEl('textarea', {
        cls: 'ert-input ert-custom-patterns-textarea',
        attr: { rows: '6', placeholder: '<svg viewBox="0 0 20 20" ...>...</svg>', spellcheck: 'false' }
    });

    const feedback = form.createDiv({ cls: 'ert-custom-patterns-feedback' });
    const previewWrap = form.createDiv({ cls: 'ert-custom-patterns-preview-wrap' });
    const preview = previewWrap.createDiv({ cls: 'ert-status-look-preview' });

    let validated: ReturnType<typeof validateSvgPattern> | null = null;
    const buttonRow = form.createDiv({ cls: 'ert-custom-patterns-buttons' });
    const validateBtn = buttonRow.createEl('button', { cls: 'ert-mod-cta', text: t('ui.colorsSection.validateButton') });
    const saveBtn = buttonRow.createEl('button', { text: t('ui.colorsSection.savePatternButton') });
    saveBtn.setAttribute('disabled', 'true');

    const setFeedback = (msg: string, ok: boolean) => {
        feedback.empty();
        feedback.toggleClass('is-error', !ok);
        feedback.toggleClass('is-ok', ok);
        feedback.setText(msg);
    };

    plugin.registerDomEvent(validateBtn, 'click', () => {
        const result = validateSvgPattern(svgInput.value);
        validated = result;
        if (!result.ok) {
            saveBtn.setAttribute('disabled', 'true');
            preview.empty();
            setFeedback(result.error, false);
            return;
        }
        // Render the validated pattern into the preview using the same path
        // the dropdown swatches use — proves the structured data round-trips.
        const tentativeName = (nameInput.value || '').trim() || 'Untitled';
        const tentative: HeroPattern = {
            id: 'tentative-preview',
            name: tentativeName,
            ...result.pattern,
        };
        drawPatternPreview(preview, plugin, tentative);
        saveBtn.removeAttribute('disabled');
        setFeedback(t('ui.colorsSection.validFeedback'), true);
    });

    plugin.registerDomEvent(saveBtn, 'click', async () => {
        if (!validated || !validated.ok) return;
        const name = (nameInput.value || '').trim();
        if (!name) {
            setFeedback(t('ui.colorsSection.nameRequiredFeedback'), false);
            return;
        }
        const id = `${CUSTOM_PATTERN_ID_PREFIX}${Date.now().toString(36)}`;
        const newPattern: HeroPattern = { id, name, ...validated.pattern };
        const next = [...(plugin.settings.customWorkingPatterns ?? []), newPattern];
        plugin.settings.customWorkingPatterns = next;
        await plugin.saveSettings();
        nameInput.value = '';
        svgInput.value = '';
        preview.empty();
        validated = null;
        saveBtn.setAttribute('disabled', 'true');
        setFeedback(t('ui.colorsSection.savedFeedback', { name }), true);
        renderList();
        onListChanged();
        // No timeline refresh needed yet — only the dropdown gains an option.
        // The user must explicitly select the new pattern for the timeline
        // to re-render.
    });

    return {
        show: () => card.removeClass('is-hidden'),
        hide: () => card.addClass('is-hidden'),
    };
}

const CUSTOM_EDITOR_SENTINEL_ID = '__hero_custom_editor__';

/**
 * A row for each status: a preview, its pattern, its color, and a reset.
 * Returns the step that shows them again after the stage colors change.
 */
function renderStatusLooks(containerEl: HTMLElement, plugin: RadialTimelinePlugin): () => void {
    const section = containerEl.createDiv({ attr: { [ERT_DATA.SECTION]: 'colors-status' } });
    const heading = new Settings(section)
        .setName(t('ui.colorsSection.statusHeading'))
        .setHeading();
    addHeadingIcon(heading, 'paintbrush-vertical');
    addWikiLink(heading, 'Settings-Core#status-patterns-and-colors');
    // Populate descEl BEFORE applyErtHeaderLayout: that helper detaches an empty one.
    const desc = heading.descEl;
    desc.addClass('ert-color-section-desc');
    desc.setText(t('ui.colorsSection.statusDescLead'));
    const link = desc.createEl('a', { text: 'heropatterns.com', href: 'https://heropatterns.com' });
    link.setAttr('target', '_blank');
    link.setAttr('rel', 'noopener');
    desc.appendText(t('ui.colorsSection.statusDescTail'));
    applyErtHeaderLayout(heading);

    const names: Record<Status, string> = {
        Todo: t('ui.colorsSection.statusTodo'),
        Working: t('ui.colorsSection.statusWorking'),
        Completed: t('ui.colorsSection.statusComplete'),
        Due: t('ui.colorsSection.statusOverdue'),
    };
    let card: CustomPatternsCardHandle | null = null;
    const shows: Array<() => void> = [];
    const showAll = (): void => { shows.forEach(show => show()); };

    for (const status of LOOK_STATUSES) {
        const name = names[status];
        const row = new Settings(section).setName(name);
        if (status === 'Completed') row.setDesc(t('ui.colorsSection.statusCompleteDesc'));
        row.settingEl.addClass('ert-status-look-row');
        const preview = row.controlEl.createDiv({ cls: 'ert-status-look-preview' });
        let menu: DropdownComponent | undefined;
        let swatch: ColorSwatchHandle | undefined;

        const show = (): void => {
            const { settings } = plugin;
            const looks = statusLooks(settings);
            const { pattern, color } = looks[status];
            const stages = stageColorList(settings.publishStageColors);
            // Without a color of its own, Complete wears each stage's, so it shows all four.
            const byStage = status === 'Completed' && !color;
            drawStatusPreview(preview, status, looks, byStage ? stages : [settings.publishStageColors.Author]);
            if (menu) {
                menu.selectEl.empty();
                menu.addOption(NO_PATTERN_ID, t('ui.colorsSection.noPattern'));
                HERO_PATTERNS.forEach(p => { menu?.addOption(p.id, p.name); });
                (settings.customWorkingPatterns ?? []).forEach(p => { menu?.addOption(p.id, `★ ${p.name}`); });
                // Opens the card below, and leaves the saved pattern as it is.
                menu.addOption(CUSTOM_EDITOR_SENTINEL_ID, t('ui.colorsSection.customOption'));
                menu.setValue(pattern?.id ?? NO_PATTERN_ID);
            }
            swatch?.setValue(statusBase(status, settings.publishStageColors.Author, looks, true));
            if (byStage) {
                const step = 100 / stages.length;
                const bands = stages.map((hex, i) => `${hex} ${i * step}% ${(i + 1) * step}%`).join(', ');
                swatch?.swatchEl.setCssProps({ '--ert-swatch-color': `linear-gradient(90deg, ${bands})` });
            }
        };
        const save = async (): Promise<void> => {
            show();
            await applyColorChange(plugin);
        };

        row.addDropdown(dropdown => {
            menu = dropdown;
            setAccessibleLabel(dropdown.selectEl, t('ui.colorsSection.statusPatternAriaLabel', { status: name }));
            dropdown.onChange(async (value) => {
                if (value === CUSTOM_EDITOR_SENTINEL_ID) {
                    card?.show();
                    show();
                    return;
                }
                card?.hide();
                choosePattern(plugin, status, value);
                await save();
            });
        });
        swatch = colorSwatch(row.controlEl.createDiv(), {
            ariaLabel: t('ui.colorsSection.statusColorAriaLabel', { status: name }),
            plugin,
            onChange: (value) => {
                const hex = completeHexColor(value);
                if (!hex) return;
                chooseColor(plugin, status, hex);
                void save();
            },
        });
        row.addExtraButton(button => {
            withTooltip(button.setIcon('reset'), t('ui.colorsSection.resetTooltip'))
                .onClick(async () => {
                    card?.hide();
                    choosePattern(plugin, status, null);
                    chooseColor(plugin, status, null);
                    await save();
                });
        });
        shows.push(show);
        show();
    }

    // Hidden until the author picks "Custom…" from any status's menu.
    card = renderCustomPatternsCard(section, plugin, showAll);
    return showAll;
}

/**
 * Returns the step that draws the subplot ring colors again. They belong to
 * one book; the colors and patterns above them serve every book, and a pattern
 * being pasted there must outlast a book switch.
 */
export function renderColorsSection(containerEl: HTMLElement, plugin: RadialTimelinePlugin): () => void {
    const redrawStatusLooks = renderStatusLooks(containerEl, plugin);

    // --- Publishing Stage Colors ---
    const pubSection = containerEl.createDiv({ attr: { [ERT_DATA.SECTION]: 'colors-publish' } });
    const pubHeading = new Settings(pubSection)
        .setName(t('ui.colorsSection.stageColorsHeading'))
        .setDesc(t('ui.colorsSection.stageColorsDesc'))
        .setHeading();
    addHeadingIcon(pubHeading, 'paintbrush-vertical');
    addWikiLink(pubHeading, 'Settings-Core#progress-stage-colors');
    pubHeading.descEl?.addClass('ert-color-section-desc');
    applyErtHeaderLayout(pubHeading);
    // Each field below shows a stage's color; a theme fills them all at once.
    const showStage: Array<(hex: string) => void> = [];
    const stagesChanged = async (): Promise<void> => {
        await applyColorChange(plugin);
        redrawStatusLooks();
    };
    const updateStageTheme = renderColorThemeRow(pubSection, plugin, 'stages', () => stageColorList(plugin.settings.publishStageColors), async (colors) => {
        plugin.settings.publishStageColors = stageColorsFrom(colors);
        colors.forEach((hex, i) => showStage[i](hex));
        await stagesChanged();
    });
    const stageGrid = pubSection.createDiv({ cls: 'ert-color-grid' });
    STAGES.forEach(stage => {
        const color = plugin.settings.publishStageColors[stage];
        const saveStage = async (hex: string): Promise<void> => {
            plugin.settings.publishStageColors = { ...plugin.settings.publishStageColors, [stage]: hex };
            await stagesChanged();
            updateStageTheme();
        };
        const cell = stageGrid.createDiv({ cls: 'ert-color-grid-item' });
        const label = cell.createDiv({ cls: 'ert-color-grid-label' });
        label.setText(stage);

        let textInputRef: TextComponent | undefined;
        const control = cell.createDiv({ cls: 'ert-color-grid-controls' });

        const swatchHandle: ColorSwatchHandle = colorSwatch(control, {
            value: color,
            ariaLabel: t('ui.colorsSection.stageColorAriaLabel', { stage }),
            plugin,
            onChange: (value) => { void (async () => {
                const hex = completeHexColor(value);
                if (hex) {
                    await saveStage(hex);
                    textInputRef?.setValue(hex);
                }
            })(); }
        });
        showStage.push(hex => {
            textInputRef?.setValue(hex);
            swatchHandle.setValue(hex);
        });

        new Settings(control)
            .addText(textInput => {
                textInputRef = textInput;
                textInput.inputEl.classList.add('ert-hex-input');
                textInput.setValue(color);
                bindHexTextInput(textInput, swatchHandle, saveStage);
            })
            .addExtraButton(button => {
                withTooltip(button.setIcon('reset'), t('ui.colorsSection.resetTooltip'))
                    .onClick(async () => {
                        const defaultColor = DEFAULT_SETTINGS.publishStageColors[stage];
                        await saveStage(defaultColor);
                        textInputRef?.setValue(defaultColor);
                        swatchHandle.setValue(defaultColor);
                    });
            });
    });

    // --- Subplot palette (16 colors) ---
    const subplotSection = containerEl.createDiv({ attr: { [ERT_DATA.SECTION]: 'colors-subplot' } });
    const draw = (): void => {
        subplotSection.empty();
        renderSubplotRingColors(subplotSection, plugin);
    };
    draw();
    return draw;
}

/** The active book's 16 ring colors, and its subplots that have a color of their own. */
function renderSubplotRingColors(subplotSection: HTMLElement, plugin: RadialTimelinePlugin): void {
    const subplotHeading = new Settings(subplotSection)
        .setName(t('ui.colorsSection.subplotColorsHeading'))
        .setDesc(t('ui.colorsSection.subplotColorsDesc'))
        .setHeading();
    addHeadingIcon(subplotHeading, 'paintbrush-vertical');
    addWikiLink(subplotHeading, 'Settings-Core#subplot-ring-colors');
    subplotHeading.descEl?.addClass('ert-color-section-desc');
    applyErtHeaderLayout(subplotHeading);
    // Each book has its own ring colors. The section is drawn again when the active book changes.
    const colorsBook = getActiveBook(plugin.settings);
    const updateColorsBookRow = renderBookSetupRow(subplotSection, plugin, colorsBook, 'colors');
    const ringColors = (): string[] => bookSetup(plugin.settings, colorsBook?.id).subplotColors;
    const showRing: Array<(hex: string) => void> = [];
    // A palette edit can make the main plot's color match an own color below.
    let markOwnShared: () => Promise<void> = async () => {};
    const saveRings = async (colors: readonly string[]): Promise<void> => {
        changeBookSetup(plugin.settings, colorsBook?.id, { subplotColors: [...colors] });
        await applyColorChange(plugin);
        updateColorsBookRow();
        void markOwnShared();
        // A subplot whose own color is in the new palette takes that slot out of use, and the names below it move.
        void labelSlots();
    };
    const updateRingTheme = renderColorThemeRow(subplotSection, plugin, 'rings', ringColors, async (colors) => {
        const saved = saveRings(colors);
        colors.forEach((hex, i) => showRing[i](hex));
        await saved;
    });
    const saveRing = async (ring: number, hex: string): Promise<void> => {
        await saveRings(ringColors().map((color, i) => i === ring ? hex : color));
        updateRingTheme();
    };
    const subplotGrid = subplotSection.createDiv({ cls: 'ert-color-grid' });
    const subplotLabels: HTMLElement[] = [];
    for (let i = 0; i < 16; i++) {
        const labelText = i === 0 ? t('ui.colorsSection.mainPlotLabel') : t('ui.colorsSection.ringLabel', { number: i + 1 });
        const current = ringColors()[i];
        const cell = subplotGrid.createDiv({ cls: 'ert-color-grid-item' });
        const label = cell.createDiv({ cls: 'ert-color-grid-label' });
        if (i === 0) {
            // Ring 1 is the main plot's, pinned there whatever it is called.
            const pin = withAccessibleLabel(label.createSpan({ cls: 'ert-main-plot-pin', attr: {  } }), t('ui.colorsSection.mainPlotPin'));
            setIcon(pin, 'map-pin');
        }
        subplotLabels.push(label.createSpan({ text: labelText }));

        const control = cell.createDiv({ cls: 'ert-color-grid-controls' });
        let inputRef: TextComponent | undefined;

        const swatchHandle: ColorSwatchHandle = colorSwatch(control, {
            value: current,
            ariaLabel: t('ui.colorsSection.subplotColorAriaLabel', { number: i + 1 }),
            plugin,
            onChange: (value) => { void (async () => {
                const hex = completeHexColor(value);
                if (hex) {
                    await saveRing(i, hex);
                    inputRef?.setValue(hex);
                }
            })(); }
        });
        showRing.push(hex => {
            inputRef?.setValue(hex);
            swatchHandle.setValue(hex);
        });

        new Settings(control)
            .addText(text => {
                inputRef = text;
                text.inputEl.classList.add('ert-hex-input');
                text.setValue(current);
                bindHexTextInput(text, swatchHandle, async (hex) => { await saveRing(i, hex); });
            })
            .addExtraButton(button => {
                withTooltip(button.setIcon('reset'), t('ui.colorsSection.resetTooltip'))
                    .onClick(async () => {
                        const value = DEFAULT_SETTINGS.subplotColors[i];
                        await saveRing(i, value);
                        inputRef?.setValue(value);
                        swatchHandle.setValue(value);
                    });
            });
    }

    // Each palette slot is named for the subplot that wears it. A subplot with
    // its own color wears no slot, so it is listed below instead.
    const labelSlots = async (): Promise<void> => {
        const colors = await getTimelineSubplotColors(plugin);
        const wearers = new Map<number, string>();
        for (const [name, color] of colors) {
            if (color.kind === 'slot' && !wearers.has(color.slot)) wearers.set(color.slot, name);
        }
        for (let i = 0; i < subplotLabels.length; i++) {
            const subplotName = wearers.get(i);
            // Swatch 1 is the main plot's ring: it keeps the translated MAIN PLOT
            // label until the author renames the main plot.
            const fallback = i === 0 ? t('ui.colorsSection.mainPlotLabel') : t('ui.colorsSection.ringLabel', { number: i + 1 });
            subplotLabels[i].setText(subplotName && subplotName !== DEFAULT_MAIN_PLOT_NAME ? normalizeSubplotLabel(subplotName) : fallback);
        }
    };
    const ownColors = subplotSection.createDiv({ cls: 'ert-stack' });
    const showOwnColors = (): void => {
        markOwnShared = renderOwnSubplotColors(ownColors, plugin, () => {
            showOwnColors();
            void labelSlots();
        });
    };
    showOwnColors();
    void labelSlots();
}
