import { setAccessibleLabel, setTooltip, withAccessibleLabel } from '../../utils/domTooltip';
import { App, Setting as Settings, TextAreaComponent, TextComponent, setIcon} from 'obsidian';
import { NamePromptModal } from '../../ui/NamePromptModal';
import type RadialTimelinePlugin from '../../main';
import type { PlanetaryProfile } from '../../types';
import { convertFromEarth, parseCommaNames, validatePlanetaryProfile } from '../../utils/planetaryTime';
import { createMarsPlanetaryProfile, MARS_TEMPLATE_ID, WORLD_SCHEMA_VERSION } from '../../utils/planetaryMars';
import { formatWorldZones, parseWorldZones } from '../../utils/worldClock';
import { isPlanetLook, planetLookOf, PLANET_LOOKS, type PlanetLook } from '../../utils/planetLook';
import { drawPlanetIcon } from '../../ui/planetIcon';
import { t } from '../../i18n';
import { addHeadingIcon, addWikiLink, applyErtHeaderLayout } from '../wikiLink';
import { ERT_CLASSES } from '../../ui/classes';
import { IMPACT_FULL } from '../SettingImpact';
import { openPlanetaryTime } from '../../utils/openPlanetaryTime';
import { renderWorldLinkCheck, worldLinkSentence, worldName } from './WorldLinkEditor';

export interface WorldLinkLineOptions {
    plugin: RadialTimelinePlugin;
    profile: PlanetaryProfile;
    /** Change the world and save it as Planetary time saves it. False when it didn't save. */
    save: (change: (profile: PlanetaryProfile) => void) => Promise<boolean>;
    /** After the link changed: draw the world's settings again. */
    onChanged: () => void;
    /** Epoch offset (Earth days), for Set by number. */
    addEpochOffset: (parent: HTMLElement) => void;
}

/**
 * The world's link to Earth in Settings, read-only: the link as a sentence, with
 * **Change in Planet time** and **Remove link**. Not linked: how to link it from a
 * scene's right-click menu, and **Set by number** for a world with no scenes yet.
 * The link itself is made in Planet time's Link panel (Eric, 2026-12-15).
 */
export function renderWorldLinkLine(container: HTMLElement, options: WorldLinkLineOptions): void {
    const { plugin, profile } = options;
    const openLink = (focusEnd?: 'world' | 'other') => openPlanetaryTime(plugin, { profileId: profile.id, focusEnd, onLinked: options.onChanged });
    // A link scene that moved or is gone: Update link, Keep it, or pick another in Planet time.
    renderWorldLinkCheck(container, plugin, profile, {
        save: async change => { await options.save(change); },
        onSaved: options.onChanged,
        onPick: end => openLink(end),
    });
    const line = new Settings(container).setName(t('ui.worldLink.linkName'));
    line.settingEl.addClass('ert-world-link__line');
    if (profile.link) {
        line.setDesc(worldLinkSentence(profile.link));
        // Said on the line, not in a tooltip, so it shows on a phone too.
        line.descEl.createDiv({ text: t('ui.worldLink.removeLinkDesc', { world: worldName(profile) }) });
        line.addButton(button => button.setButtonText(t('ui.worldLink.changeInPlanetTime')).onClick(() => openLink()));
        line.addButton(button => button.setButtonText(t('ui.worldLink.removeLink')).onClick(async () => {
            // The offset the link set stays, as a number.
            const saved = await options.save(world => {
                world.link = undefined;
                world.worldSchemaVersion = WORLD_SCHEMA_VERSION;
            });
            if (saved) options.onChanged();
        }));
        return;
    }
    line.setDesc(t('ui.worldLink.notLinked', { world: worldName(profile) }));
    // A world with no scenes yet keeps its place by number, shown on Set by number.
    const byNumber = container.createDiv({ cls: 'ert-world-link__by-number ert-settings-hidden' });
    options.addEpochOffset(byNumber);
    line.addButton(button => button.setButtonText(t('ui.worldLink.setByNumber')).onClick(() => {
        byNumber.toggleClass('ert-settings-hidden', !byNumber.hasClass('ert-settings-hidden'));
    }));
}

interface SectionParams {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    onChange: () => void;
}

const DEFAULT_PROFILE = (): PlanetaryProfile => ({
    id: `planet-${Math.random().toString(36).slice(2, 8)}`,
    label: 'New planet',
    hoursPerDay: 24,
    daysPerWeek: 7,
    daysPerYear: 365,
    epochOffsetDays: 0,
    epochLabel: '',
    monthNames: undefined,
    weekdayNames: undefined,
});

/** A look's name, as the Looks like menu lists it. */
function planetLookName(look: PlanetLook): string {
    switch (look) {
        case 'earth-like': return t('ui.planetaryTimeSection.lookEarthLike');
        case 'desert': return t('ui.planetaryTimeSection.lookDesert');
        case 'airless-moon': return t('ui.planetaryTimeSection.lookAirlessMoon');
        case 'lava': return t('ui.planetaryTimeSection.lookLava');
        case 'water': return t('ui.planetaryTimeSection.lookWater');
        case 'ice': return t('ui.planetaryTimeSection.lookIce');
        case 'gas-giant': return t('ui.planetaryTimeSection.lookGasGiant');
    }
}

// Mars template - built-in for fun! Based on the Darian calendar.
const MARS_PROFILE = createMarsPlanetaryProfile;

export function renderPlanetaryTimeSection({ app, plugin, containerEl, onChange }: SectionParams): () => void {
    containerEl.classList.add(ERT_CLASSES.STACK);
    const profiles = plugin.settings.planetaryProfiles || [];
    if (!plugin.settings.planetaryProfiles) {
        plugin.settings.planetaryProfiles = profiles;
    }

    const saveCalendar = async () => {
        await plugin.saveSettings();
        plugin.onSettingChanged(IMPACT_FULL);
        onChange();
    };

    // Section header
    const planetaryHeading = new Settings(containerEl)
        .setName(t('planetary.heading'))
        .setHeading();
    addHeadingIcon(planetaryHeading, 'earth');
    addWikiLink(planetaryHeading, 'Settings-Core#planetary-time');
    applyErtHeaderLayout(planetaryHeading);

    let sectionExpanded = plugin.settings.planetarySectionExpanded ?? true;

    const visibilityTargets: HTMLElement[] = [];

    const visibilitySetting = new Settings(containerEl)
        .setName(t('planetary.enable.name'))
        .setDesc(t('ui.planetaryTimeSection.enableDesc'))
    visibilitySetting.settingEl.addClass('ert-settingRow');

    const visibilityToggle = withAccessibleLabel(visibilitySetting.controlEl.createEl('button', {
        cls: ERT_CLASSES.ICON_BTN,
        attr: { type: 'button', 'aria-expanded': sectionExpanded ? 'true' : 'false' }
    }), sectionExpanded ? t('ui.planetaryTimeSection.hideDetails') : t('ui.planetaryTimeSection.showDetails'));

    const refreshVisibilityButton = () => {
        setIcon(visibilityToggle, sectionExpanded ? 'chevron-down' : 'chevron-right');
        setAccessibleLabel(visibilityToggle, sectionExpanded ? t('ui.planetaryTimeSection.hideDetails') : t('ui.planetaryTimeSection.showDetails'));
        visibilityToggle.setAttribute('aria-expanded', sectionExpanded ? 'true' : 'false');
    };

    // Wrap all dependent controls so we can hide them together
    const bodyEl = containerEl.createDiv({ cls: ['ert-planetary-body', ERT_CLASSES.STACK] });
    visibilityTargets.push(bodyEl);
    refreshVisibilityButton();
    visibilityToggle.addEventListener('click', () => {
        sectionExpanded = !sectionExpanded;
        plugin.settings.planetarySectionExpanded = sectionExpanded;
        applyVisibility(sectionExpanded);
        refreshVisibilityButton();
        void plugin.saveSettings();
    });

    // Active profile selector + buttons
    let activeProfileId = plugin.settings.activePlanetaryProfileId ?? '';
    if (activeProfileId && !profiles.some(profile => profile.id === activeProfileId)) {
        activeProfileId = '';
        plugin.settings.activePlanetaryProfileId = '';
    }

    const selectorSetting = new Settings(bodyEl)
        .setName(t('planetary.active.name'))
        .setDesc(t('planetary.active.desc'));

    // Add active calendar icon (shows when a profile is selected)
    const activeIcon = bodyEl.createDiv({ cls: 'ert-planetary-validation-icon' });
    setIcon(activeIcon, 'orbit');

    const updateActiveIcon = () => {
        const profile = profiles.find(p => p.id === activeProfileId);
        // Hide icon when no profile is selected
        if (!profile || !activeProfileId) {
            activeIcon.classList.add('ert-settings-hidden');
            activeIcon.classList.remove('is-valid');
            return;
        }
        activeIcon.classList.remove('ert-settings-hidden');
        activeIcon.classList.add('is-valid'); // Always show as active/valid
        
        setTooltip(activeIcon, t('ui.planetaryTimeSection.calendarActiveTooltip', { planet: profile.label }), { placement: 'bottom' });
    };

    const renderSelector = () => {
        selectorSetting.clear();
        selectorSetting.setName(t('planetary.active.name'));
        selectorSetting.setDesc(t('planetary.active.desc'));
        selectorSetting.addDropdown(dropdown => {
            dropdown.addOption('', t('planetary.active.disabled'));
            // Add Mars template option
            const hasMars = profiles.some(p => p.id === MARS_TEMPLATE_ID);
            if (!hasMars) {
                dropdown.addOption(MARS_TEMPLATE_ID, t('ui.planetaryTimeSection.marsTemplateOption'));
            }
            // Add user profiles
            profiles.forEach(p => { dropdown.addOption(p.id, p.label || t('ui.planetaryTimeSection.unnamedProfile')); });
            dropdown.setValue(activeProfileId || '');
            dropdown.onChange(async (value) => {
                // Handle Mars template selection
                if (value === MARS_TEMPLATE_ID && !profiles.some(p => p.id === MARS_TEMPLATE_ID)) {
                    const marsProfile = MARS_PROFILE();
                    profiles.push(marsProfile);
                    activeProfileId = marsProfile.id;
                    plugin.settings.activePlanetaryProfileId = activeProfileId;
                    await saveCalendar();
                    renderSelector();
                    renderFields();
                    renderPreview();
                    return;
                }
                activeProfileId = value;
                plugin.settings.activePlanetaryProfileId = value;
                await saveCalendar();
                renderFields();
                renderPreview();
                updateActiveIcon();
            });
        });
        selectorSetting.addExtraButton(btn => {
            btn.setIcon('plus');
            withAccessibleLabel(btn, t('planetary.actions.add'));
            btn.onClick(() => {
                new NamePromptModal(app, {
                    title: t('ui.planetaryTimeSection.createTitle'),
                    subtitle: t('ui.planetaryTimeSection.nameSubtitle'),
                    initialValue: '',
                    placeholder: t('ui.planetaryTimeSection.namePlaceholder'),
                    actionLabel: t('ui.planetaryTimeSection.createAction'),
                    emptyNotice: t('ui.planetaryTimeSection.emptyNameNotice'),
                    shell: { size: 'sm' },
                    onSubmit: async (value) => {
                        const profile = DEFAULT_PROFILE();
                        profile.label = value;
                        profiles.push(profile);
                        activeProfileId = profile.id;
                        plugin.settings.activePlanetaryProfileId = activeProfileId;
                        await saveCalendar();
                        renderSelector();
                        renderFields();
                        renderPreview();
                        updateActiveIcon();
                    }
                }).open();
            });
        });
        selectorSetting.addExtraButton(btn => {
            btn.setIcon('pencil');
            withAccessibleLabel(btn, t('ui.planetaryTimeSection.renameProfile'));
            btn.setDisabled(!activeProfileId);
            btn.onClick(() => {
                const profile = getActiveProfile();
                if (!profile) return;
                new NamePromptModal(app, {
                    title: t('ui.planetaryTimeSection.renameProfile'),
                    subtitle: t('ui.planetaryTimeSection.nameSubtitle'),
                    initialValue: profile.label || '',
                    placeholder: t('ui.planetaryTimeSection.namePlaceholder'),
                    actionLabel: t('ui.planetaryTimeSection.renameAction'),
                    emptyNotice: t('ui.planetaryTimeSection.emptyNameNotice'),
                    shell: { size: 'sm' },
                    onSubmit: async (value) => {
                        profile.label = value;
                        await saveProfile(profile);
                        renderSelector();
                        renderFields();
                        renderPreview();
                    }
                }).open();
            });
        });
        selectorSetting.addExtraButton(btn => {
            btn.setIcon('trash');
            const deleteDisabled = profiles.length === 0 || !activeProfileId;
            withAccessibleLabel(btn, t('planetary.actions.delete'));
            btn.setDisabled(deleteDisabled);
            btn.onClick(async () => {
                if (!activeProfileId) return;
                const index = profiles.findIndex(p => p.id === activeProfileId);
                if (index === -1) return;
                profiles.splice(index, 1);
                activeProfileId = profiles[0]?.id;
                plugin.settings.activePlanetaryProfileId = activeProfileId;
                await saveCalendar();
                renderSelector();
                renderFields();
                renderPreview();
            });
        });
        // Append icon to the setting control
        selectorSetting.controlEl.prepend(activeIcon);
        updateActiveIcon();
    };

    renderSelector();

    // Profile fields
    const fieldsContainer = bodyEl.createDiv({ cls: ['ert-planetary-fields', ERT_CLASSES.STACK] });
    const previewContainer = bodyEl.createDiv({
        cls: [ERT_CLASSES.PREVIEW_FRAME, ERT_CLASSES.STACK, 'ert-previewFrame--flush'],
        attr: { 'data-preview': 'planetary' }
    });
    visibilityTargets.push(selectorSetting.settingEl, fieldsContainer, previewContainer);

    const flash = (input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, type: 'success' | 'error') => {
        const successClass = 'ert-setting-input-success';
        const errorClass = 'ert-setting-input-error';
        input.classList.remove(type === 'success' ? errorClass : successClass);
        input.classList.add(type === 'success' ? successClass : errorClass);
        window.setTimeout(() => input.classList.remove(type === 'success' ? successClass : errorClass), type === 'success' ? 900 : 1200);
    };

    const saveProfile = async (updated: PlanetaryProfile, input?: HTMLInputElement | HTMLTextAreaElement): Promise<boolean> => {
        const result = validatePlanetaryProfile(updated);
        if (!result.ok) {
            if (input) flash(input, 'error');
            return false;
        }
        const idx = profiles.findIndex(p => p.id === updated.id);
        if (idx >= 0) profiles[idx] = { ...updated };
        else profiles.push(updated);
        plugin.settings.planetaryProfiles = profiles;
        if (!plugin.settings.activePlanetaryProfileId) {
            plugin.settings.activePlanetaryProfileId = updated.id;
            activeProfileId = updated.id;
        }
        await saveCalendar();
        if (input) flash(input, 'success');
        renderPreview();
        updateActiveIcon();
        return true;
    };

    const getActiveProfile = (): PlanetaryProfile | null => {
        return profiles.find(p => p.id === activeProfileId) || null;
    };

    // Keys of PlanetaryProfile whose values are (optional) numbers / strings
    type NumberFieldKey = { [K in keyof PlanetaryProfile]-?: NonNullable<PlanetaryProfile[K]> extends number ? K : never }[keyof PlanetaryProfile];
    type StringFieldKey = Exclude<{ [K in keyof PlanetaryProfile]-?: NonNullable<PlanetaryProfile[K]> extends string ? K : never }[keyof PlanetaryProfile], 'looksLike'>;

    const renderFields = () => {
        fieldsContainer.empty();
        const profile = getActiveProfile();
        fieldsContainer.classList.toggle('ert-settings-hidden', !profile);
        if (!profile) return;

        const addNumberField = (label: string, key: NumberFieldKey, hint?: string) => {
            const setting = new Settings(fieldsContainer).setName(label);
            if (hint) setting.setDesc(hint);
            setting.addText((text: TextComponent) => {
                text.inputEl.type = 'number';
                text.inputEl.min = '0';
                text.inputEl.addClass('ert-input--xs');
                const current = profile[key];
                const originalValue = current !== undefined ? String(current) : '';
                text.setValue(originalValue);
                // SAFE: addEventListener used in settings section; cleanup occurs when settings container is destroyed
                text.inputEl.addEventListener('blur', () => { void (async () => {
                    const value = text.getValue();
                    if (value === originalValue) return; // No change
                    const num = parseFloat(value);
                    if (!Number.isFinite(num)) {
                        flash(text.inputEl, 'error');
                        return;
                    }
                    profile[key] = num;
                    await saveProfile(profile, text.inputEl);
                })(); });
            });
        };

        const addTextField = (label: string, key: StringFieldKey, placeholder?: string, onSave?: () => void, sizeClass = 'ert-input--lg') => {
            const setting = new Settings(fieldsContainer).setName(label);
            if (placeholder) setting.setDesc(placeholder);
            setting.addText((text: TextComponent) => {
                const current = profile[key];
                const originalValue = current ?? '';
                text.setValue(originalValue);
                text.inputEl.addClass(sizeClass);
                // SAFE: addEventListener used in settings section; cleanup occurs when settings container is destroyed
                text.inputEl.addEventListener('blur', () => { void (async () => {
                    const value = text.getValue();
                    if (value === originalValue) return; // No change
                    profile[key] = value;
                    await saveProfile(profile, text.inputEl);
                    if (onSave) onSave();
                })(); });
            });
        };

        // Looks like: how the world is drawn on maps and beside its name.
        const lookSetting = new Settings(fieldsContainer)
            .setName(t('planetary.fields.looksLike'))
            .setDesc(t('ui.planetaryTimeSection.looksLikeDesc'));
        const lookIcon = lookSetting.controlEl.createSpan({ cls: 'ert-planetary-look-icon' });
        const drawLook = () => {
            lookIcon.empty();
            drawPlanetIcon(lookIcon, planetLookOf(profile));
        };
        drawLook();
        lookSetting.addDropdown(dropdown => {
            dropdown.addOption('', t('ui.planetaryTimeSection.looksLikeNone'));
            for (const look of PLANET_LOOKS) dropdown.addOption(look, planetLookName(look));
            dropdown.setValue(planetLookOf(profile) ?? ''); // SAFE: no look chosen is the menu's Plain row
            dropdown.onChange(async value => {
                const before = profile.looksLike;
                if (isPlanetLook(value)) profile.looksLike = value;
                else delete profile.looksLike;
                profile.worldSchemaVersion = WORLD_SCHEMA_VERSION;
                if (!(await saveProfile(profile))) {
                    // The world didn't save (another setting on it is wrong): the menu shows what is saved.
                    if (before === undefined) delete profile.looksLike;
                    else profile.looksLike = before;
                    flash(dropdown.selectEl, 'error');
                    dropdown.setValue(planetLookOf(profile) ?? ''); // SAFE: no look chosen is the menu's Plain row
                }
                drawLook();
            });
        });

        addNumberField(t('planetary.fields.hoursPerDay'), 'hoursPerDay', t('ui.planetaryTimeSection.hoursPerDayHint'));
        addNumberField(t('planetary.fields.daysPerWeek'), 'daysPerWeek', t('ui.planetaryTimeSection.daysPerWeekHint'));
        addNumberField(t('planetary.fields.daysPerYear'), 'daysPerYear', t('ui.planetaryTimeSection.daysPerYearHint'));
        addTextField(t('planetary.fields.epochLabel'), 'epochLabel', t('ui.planetaryTimeSection.epochLabelHint'));

        new Settings(fieldsContainer)
            .setName(t('planetary.fields.linkedToEarth'))
            .setDesc(t('ui.planetaryTimeSection.linkedToEarthDesc'))
            .addToggle(toggle => {
                toggle.setValue(profile.linkedToEarth !== false);
                toggle.onChange(async value => {
                    profile.linkedToEarth = value;
                    profile.worldSchemaVersion = WORLD_SCHEMA_VERSION;
                    await saveProfile(profile);
                    renderFields();
                });
            });

        // The epoch offset as a number: for a world with no link scenes, and for one not linked to Earth,
        // whose Alt view still reads Earth dates on its calendar through it.
        const addEpochOffset = (parent: HTMLElement) => {
            // A world turned off from Earth may still hold a link: a number typed here replaces it.
            const hint = profile.link
                ? `${t('ui.planetaryTimeSection.epochOffsetHint')} ${t('ui.worldLink.numberReplacesLink', { other: profile.link.other.title, world: profile.link.world.title })}`
                : t('ui.planetaryTimeSection.epochOffsetHint');
            new Settings(parent)
                .setName(t('planetary.fields.epochOffset'))
                .setDesc(hint)
                .addText((text: TextComponent) => {
                    text.inputEl.type = 'number';
                    // An offset a link set has many decimals: the box shows them all.
                    text.inputEl.addClass('ert-input--md');
                    const originalValue = profile.epochOffsetDays !== undefined ? String(profile.epochOffsetDays) : '';
                    text.setValue(originalValue);
                    // SAFE: addEventListener used in settings section; cleanup occurs when settings container is destroyed
                    text.inputEl.addEventListener('blur', () => { void (async () => {
                        const value = text.getValue();
                        if (value === originalValue) return;
                        const num = parseFloat(value);
                        if (!Number.isFinite(num)) {
                            flash(text.inputEl, 'error');
                            return;
                        }
                        profile.epochOffsetDays = num;
                        const hadLink = !!profile.link;
                        profile.link = undefined;
                        profile.worldSchemaVersion = WORLD_SCHEMA_VERSION;
                        if (await saveProfile(profile, text.inputEl) && hadLink) renderFields();
                    })(); });
                });
        };

        // Linked to Earth: one read-only line (Eric, 2026-12-15: "Move to right-click").
        if (profile.linkedToEarth !== false) {
            renderWorldLinkLine(fieldsContainer.createDiv({ cls: ['ert-world-link-section', ERT_CLASSES.STACK] }), {
                plugin, profile, addEpochOffset, onChanged: () => renderFields(),
                // Saved the way every field here saves, so a field saved before can't be lost.
                save: async change => {
                    change(profile);
                    return saveProfile(profile);
                },
            });
        } else {
            addEpochOffset(fieldsContainer);
        }

        const zonesSetting = new Settings(fieldsContainer)
            .setName(t('planetary.fields.zones'))
            .setDesc(t('ui.planetaryTimeSection.zonesDesc', { planet: profile.label?.trim() || t('ui.sceneDetails.planet') }));
        const zonesError = zonesSetting.descEl.createDiv({ cls: 'ert-planetary-zones-error' });
        zonesSetting.addTextArea((text: TextAreaComponent) => {
            text.inputEl.addClass('ert-textarea', 'ert-textarea--wide');
            text.inputEl.rows = 4;
            text.inputEl.placeholder = t('ui.planetaryTimeSection.zonesPlaceholder');
            let originalValue = formatWorldZones(profile.zones);
            text.setValue(originalValue);
            // SAFE: addEventListener used in settings section; cleanup occurs when settings container is destroyed
            text.inputEl.addEventListener('blur', () => { void (async () => {
                const value = text.getValue();
                if (value === originalValue) return;
                const read = parseWorldZones(value, profile.hoursPerDay);
                if ('error' in read) {
                    zonesError.setText(read.error === 'duplicate' ? t('ui.planetaryTimeSection.zonesDuplicateError', { line: read.line })
                        : read.error === 'offset' ? t('ui.planetaryTimeSection.zonesOffsetError', { line: read.line })
                            : t('ui.planetaryTimeSection.zonesFormatError', { line: read.line }));
                    flash(text.inputEl, 'error');
                    return;
                }
                zonesError.setText('');
                profile.zones = read.zones.length ? read.zones : undefined;
                profile.worldSchemaVersion = WORLD_SCHEMA_VERSION;
                // A world that fails its other checks isn't saved, so the next blur tries again.
                if (await saveProfile(profile, text.inputEl)) originalValue = value;
            })(); });
        });

        new Settings(fieldsContainer)
            .setName(t('planetary.fields.monthNames'))
            .setDesc(t('ui.planetaryTimeSection.monthNamesDesc'))
            .addTextArea((text: TextAreaComponent) => {
                text.inputEl.addClass('ert-textarea', 'ert-textarea--wide');
                text.inputEl.rows = 6;
                const originalValue = (profile.monthNames || []).join('\n');
                text.setValue(originalValue);
                // SAFE: addEventListener used in settings section; cleanup occurs when settings container is destroyed
                text.inputEl.addEventListener('blur', () => { void (async () => {
                    const value = text.getValue();
                    if (value === originalValue) return;
                    profile.monthNames = parseCommaNames(value);
                    await saveProfile(profile, text.inputEl);
                })(); });
            });

        new Settings(fieldsContainer)
            .setName(t('planetary.fields.weekdayNames'))
            .setDesc(t('ui.planetaryTimeSection.weekdayNamesDesc'))
            .addTextArea((text: TextAreaComponent) => {
                text.inputEl.addClass('ert-textarea', 'ert-textarea--wide');
                text.inputEl.rows = 3;
                const originalValue = (profile.weekdayNames || []).join('\n');
                text.setValue(originalValue);
                // SAFE: addEventListener used in settings section; cleanup occurs when settings container is destroyed
                text.inputEl.addEventListener('blur', () => { void (async () => {
                    const value = text.getValue();
                    if (value === originalValue) return;
                    profile.weekdayNames = parseCommaNames(value);
                    await saveProfile(profile, text.inputEl);
                })(); });
            });
    };

    const renderPreview = () => {
        previewContainer.empty();
        const profile = getActiveProfile();
        const hasProfile = !!profile;
        fieldsContainer.classList.toggle('ert-settings-hidden', !hasProfile);
        const header = previewContainer.createDiv({ cls: ['ert-planetary-preview-heading', 'ert-previewFrame__title'] });
        const body = previewContainer.createDiv({ cls: 'ert-planetary-preview-body' });
        if (!hasProfile) {
            header.setText(t('planetary.preview.heading'));
            body.setText(t('planetary.preview.disabled'));
            return;
        }
        const result = convertFromEarth(new Date(), profile);
        header.setText(profile.label
            ? t('ui.planetaryTimeSection.previewHeadingNamed', { planet: profile.label })
            : t('planetary.preview.heading'));
        if (!result) {
            body.setText(t('planetary.preview.invalid'));
            return;
        }
        body.setText(result.formatted);
    };

    const applyVisibility = (enabled: boolean) => {
        visibilityTargets.forEach(el => {
            if (!el) return;
            el.classList.toggle('ert-settings-hidden', !enabled);
        });
    };

    renderFields();
    renderPreview();
    applyVisibility(sectionExpanded);
    // A direct link reveals the controls without changing the saved preference.
    return () => {
        if (sectionExpanded) return;
        sectionExpanded = true;
        applyVisibility(true);
        refreshVisibilityButton();
    };
}
