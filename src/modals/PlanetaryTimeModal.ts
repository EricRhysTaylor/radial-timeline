import { openSetup, setupPanel } from '../ui/modalSetup';
import { createMarsPlanetaryProfile, MARS_TEMPLATE_ID } from '../utils/planetaryMars';
import { withAccessibleLabel, withTooltip } from '../utils/domTooltip';
import { App, Modal, Setting as Settings, TextComponent, ButtonComponent, ExtraButtonComponent, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile, PlanetaryTimeConversionDirection } from '../types';
import { convertFromEarth, convertToEarth, getPlanetaryMonthCount, getPlanetaryMonthDayCount, getPlanetaryMonthStartDay } from '../utils/planetaryTime';
import { t } from '../i18n';
import { IMPACT_FULL } from '../settings/SettingImpact';
import { getActiveBook } from '../utils/books';
import { homeZoneOf } from '../utils/sceneClock';
import { FLOATING_ZONE, momentToWallClock, wallClockToMoment, type StoryZone } from '../utils/timeZones';
import { nowOn } from '../utils/planetTime';
import { zoneCity } from '../utils/sceneClockLabel';
import { PlanetTimeView } from './PlanetTimeView';
import { renderWorldLinkPanel, type WorldLinkPreview } from '../settings/sections/WorldLinkEditor';
import { bookFolderOf, bookLinkNotes, linkBookFolder } from '../services/worldLinkScenes';
import { createModalBar } from '../ui/modalBar';

/**
 * Open Planet time with the Link panel at the top, for one world (Eric, 2026-12-15:
 * "Move to right-click"). From the timeline's right-click menu, from Scene time, or
 * from Settings.
 */
export interface PlanetLinkRequest {
    profileId: string;
    /** The scene it was opened from: picked in the panel's first or last menu. */
    scenePath?: string;
    /** After Pick another scene: the menu whose scene is missing. */
    focusEnd?: 'world' | 'other';
    /** After Link saved the link. Planet time closes first, so what opened it shows again. */
    onLinked?: () => void;
}

export class PlanetaryTimeModal extends Modal {
    private plugin: RadialTimelinePlugin;
    private get profiles(): PlanetaryProfile[] {
        return this.plugin.settings.planetaryProfiles ?? [];
    }
    private unsubscribeCalendar?: () => void;
    private convertButton?: ButtonComponent;
    private copyButton?: ExtraButtonComponent;
    private direction: PlanetaryTimeConversionDirection = 'earth-to-planet';
    private earthDateValue: string;
    private earthTimeValue: string;
    private planetYearValue = '1';
    private planetMonthIndex = 0;
    private planetDayValue = '1';
    private planetTimeValue = '00:00';
    private inputEl: HTMLElement | null = null;
    private resultEl: HTMLElement | null = null;
    private resultTextEl: HTMLElement | null = null;
    private badgeEl: HTMLElement | null = null;
    private directionButtons: Record<PlanetaryTimeConversionDirection, HTMLButtonElement | null> = {
        'earth-to-planet': null,
        'planet-to-earth': null,
    };
    private lastProfile: PlanetaryProfile | null = null;
    private lastYaml: string | null = null;
    /** The real moment the last conversion read: Convert moves the cursor there. */
    private lastMoment: number | null = null;
    private subtitleEl: HTMLElement | null = null;
    private view: PlanetTimeView | null = null;
    /** The Link panel's request while it is open; null once it is saved or cancelled. */
    private link: PlanetLinkRequest | null;
    /** The link the panel proposes, kept for a view drawn after it. */
    private preview: WorldLinkPreview | null = null;
    /** The world the window shows: the one being linked, else the active world. */
    private shownId: string | undefined;

    constructor(app: App, plugin: RadialTimelinePlugin, link?: PlanetLinkRequest) {
        super(app);
        this.plugin = plugin;
        this.link = link ?? null;
        this.shownId = link?.profileId ?? plugin.settings.activePlanetaryProfileId;
        if (
            plugin.settings.planetaryTimeLastDirection === 'earth-to-planet'
            || plugin.settings.planetaryTimeLastDirection === 'planet-to-earth'
        ) {
            this.direction = plugin.settings.planetaryTimeLastDirection;
        }
        const now = nowOn(this.fieldZone());
        this.earthDateValue = this.formatDateInput(now);
        this.earthTimeValue = this.formatTimeInput(now);
    }

    onClose(): void {
        this.unsubscribeCalendar?.();
        this.unsubscribeCalendar = undefined;
        this.view?.destroy();
        this.view = null;
    }

    onOpen(): void {
        // Settings may be in a separate window. Follow saved profiles even when
        // the converter never loses focus, keeping the entered dates intact.
        this.unsubscribeCalendar = this.plugin.settingsTab?.onCalendarChange(() => this.renderConverter());
        this.renderConverter();
    }

    private renderConverter(): void {
        const { contentEl, modalEl } = this;
        contentEl.empty();
        this.view?.destroy();
        this.view = null;

        // Apply generic modal shell + modal-specific class
        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--planetary-time');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-planetary-modal');

        // Header
        const header = createModalBar(contentEl, 'ert-modal-header');
        this.badgeEl = header.createSpan({ cls: 'ert-modal-badge' });
        this.syncHeaderBadge();
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.planetTime.title') });
        this.subtitleEl = contentEl.createDiv({ cls: 'ert-modal-subtitle' });
        this.syncSubtitle();
        this.renderLinkPanel(contentEl);

        if (!this.profiles.length) {
            const { actions } = setupPanel(contentEl, t('modalSetup.calendarSteps'), t('modalSetup.calendar'));
            const mars = new ButtonComponent(actions).setButtonText(t('modalSetup.mars')).setCta()
                .onClick(async () => {
                    mars.setDisabled(true);
                    const settings = this.plugin.settings;
                    const profiles = settings.planetaryProfiles ??= [];
                    if (!profiles.some(profile => profile.id === MARS_TEMPLATE_ID)) {
                        profiles.push(createMarsPlanetaryProfile());
                    }
                    settings.activePlanetaryProfileId = MARS_TEMPLATE_ID;
                    await this.plugin.saveSettings();
                    this.plugin.onSettingChanged(IMPACT_FULL);
                    if (mars.buttonEl.isConnected) this.renderConverter();
                });
            new ButtonComponent(actions).setButtonText(t('modalSetup.calendarAction'))
                .onClick(() => openSetup(this.plugin, 'calendar'));
            const footer = contentEl.createDiv({ cls: 'ert-modal-actions' });
            new ButtonComponent(footer).setButtonText(t('common.cancel')).onClick(() => this.close());
            return;
        }

        const profileSetting = new Settings(contentEl)
            .setName(t('planetary.modal.activeProfile'))
            .setDesc(t('planetary.active.desc'));
        profileSetting.addDropdown(drop => {
            drop.addOption('', t('planetary.active.disabled'));
            this.profiles.forEach(p => { drop.addOption(p.id, p.label || t('ui.planetaryTimeModal.unnamedProfile')); });
            drop.setValue(this.getActiveProfile()?.id ?? '');
            drop.onChange((value) => { void (async () => {
                this.shownId = value;
                this.plugin.settings.activePlanetaryProfileId = value;
                await this.plugin.saveSettings();
                this.plugin.onSettingChanged(IMPACT_FULL);
                // The Link panel is for one world: another world closes it, unsaved.
                if (this.link && this.link.profileId !== value) {
                    this.closeLinkPanel();
                    return;
                }
                this.syncSubtitle();
                this.view?.show(this.getActiveProfile(), true);
                this.renderInputs();
                this.renderResult();
            })(); });
        });

        // The book's span and one day at the cursor, above the converter.
        this.view = new PlanetTimeView(this.plugin, contentEl.createDiv({ cls: 'ert-planet-time' }));
        this.view.setPreview(this.preview);
        void this.view.load(this.getActiveProfile()); // A failed read says so in a Notice (PlanetTimeView.load).

        contentEl.createDiv({ cls: 'ert-planet-time__converter-title', text: t('ui.planetTime.converterTitle') });
        contentEl.createDiv({ cls: 'ert-planet-time__converter-desc', text: t('planetary.modal.converterDesc') });

        const directionSetting = new Settings(contentEl)
            .setName(t('planetary.modal.directionLabel'))
            .setDesc(t('planetary.modal.directionDesc'));
        directionSetting.settingEl.addClass('ert-planetary-direction-setting');
        const directionControl = directionSetting.controlEl.createDiv({ cls: 'ert-planetary-direction' });
        this.directionButtons['earth-to-planet'] = this.createDirectionButton(directionControl, 'earth-to-planet');
        this.directionButtons['planet-to-earth'] = this.createDirectionButton(directionControl, 'planet-to-earth');

        this.inputEl = contentEl.createDiv({ cls: 'ert-planetary-modal-inputs' });
        this.renderInputs();

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        this.convertButton = new ButtonComponent(actions)
            .setButtonText(t('planetary.modal.convert'))
            .setCta()
            .onClick(() => {
                this.renderResult();
                if (this.lastMoment !== null) this.view?.showMoment(this.lastMoment);
            });
        const resultRow = contentEl.createDiv({ cls: 'ert-planetary-modal-result-row' });
        this.resultEl = resultRow.createDiv({ cls: 'ert-planetary-modal-result' });
        const iconEl = this.resultEl.createDiv({ cls: 'ert-planetary-result-icon' });
        setIcon(iconEl, 'orbit');
        this.resultTextEl = this.resultEl.createDiv({ cls: 'ert-planetary-result-text' });
        this.copyButton = withAccessibleLabel(new ExtraButtonComponent(resultRow)
            .setIcon('copy'), t('ui.planetaryTimeModal.copyYamlTooltip'))
            .onClick(() => this.copyYaml());
        this.copyButton.extraSettingsEl.addClass('ert-iconBtn', 'ert-planetary-copy-button');
        this.renderResult();
    }

    private createDirectionButton(parent: HTMLElement, direction: PlanetaryTimeConversionDirection): HTMLButtonElement {
        const button = parent.createEl('button', {
            text: this.getDirectionLabel(direction),
            cls: 'ert-planetary-direction-button',
            attr: { type: 'button' },
        });
        button.addEventListener('click', () => {
            this.setDirection(direction);
        });
        return button;
    }

    private syncDirectionButtons(): void {
        this.syncHeaderBadge();
        (Object.keys(this.directionButtons) as PlanetaryTimeConversionDirection[]).forEach(direction => {
            const button = this.directionButtons[direction];
            if (!button) return;
            button.setText(this.getDirectionLabel(direction));
            button.classList.toggle('is-active', direction === this.direction);
            button.setAttribute('aria-pressed', direction === this.direction ? 'true' : 'false');
        });
    }

    private setDirection(direction: PlanetaryTimeConversionDirection): void {
        if (this.direction === direction) return;
        this.direction = direction;
        this.plugin.settings.planetaryTimeLastDirection = direction;
        void this.plugin.saveSettings();
        this.renderInputs();
        this.renderResult();
    }

    private syncSubtitle(): void {
        const world = this.getActiveProfile()?.label?.trim() || t('planetary.modal.planetFallback'); // SAFE: a world with no name is called Planet, as the converter calls it
        const book = getActiveBook(this.plugin.settings)?.title?.trim();
        this.subtitleEl?.setText(book ? t('ui.planetTime.subtitle', { book, world }) : t('ui.planetTime.subtitleNoBook', { world }));
    }

    private syncHeaderBadge(): void {
        if (!this.badgeEl) return;
        this.badgeEl.setText(`${t('planetary.heading')} · ${this.getDirectionLabel(this.direction)}`);
    }

    private getDirectionLabel(direction: PlanetaryTimeConversionDirection): string {
        const profileName = this.getActiveProfile()?.label?.trim() || t('planetary.modal.planetFallback');
        return direction === 'earth-to-planet'
            ? t('planetary.modal.earthToPlanet', { planet: profileName })
            : t('planetary.modal.planetToEarth', { planet: profileName });
    }

    private renderInputs(): void {
        if (!this.inputEl) return;
        this.inputEl.empty();
        this.syncDirectionButtons();
        if (this.direction === 'earth-to-planet') {
            this.renderEarthInput();
        } else {
            this.renderPlanetInput();
        }
    }

    private renderEarthInput(): void {
        if (!this.inputEl) return;
        const inputSetting = new Settings(this.inputEl)
            .setName(t('planetary.modal.earthDatetimeLabel'))
            .setDesc(this.earthClockDesc());
        inputSetting.settingEl.addClass('ert-planetary-earth-input-setting');
        inputSetting.addText((text: TextComponent) => {
            text.inputEl.type = 'date';
            text.inputEl.addClass('ert-input', 'ert-input--md');
            text.setValue(this.earthDateValue);
            text.onChange((value) => {
                this.earthDateValue = value;
            });
        });

        inputSetting.addText((text: TextComponent) => {
            text.inputEl.type = 'time';
            text.inputEl.step = '60';
            text.inputEl.addClass('ert-input', 'ert-input--md');
            text.setValue(this.earthTimeValue);
            text.onChange((value) => {
                this.earthTimeValue = value;
            });
        });

        inputSetting.addExtraButton((button: ExtraButtonComponent) => {
            button.setIcon('clock');
            withAccessibleLabel(button, t('planetary.modal.now'));
            button.extraSettingsEl.addClass('ert-iconBtn', 'ert-planetary-earth-now-button');
            button.onClick(() => {
                const now = nowOn(this.fieldZone());
                this.earthDateValue = this.formatDateInput(now);
                this.earthTimeValue = this.formatTimeInput(now);
                this.renderInputs();
                this.renderResult();
            });
        });
    }

    private renderPlanetInput(): void {
        if (!this.inputEl) return;
        const profile = this.getActiveProfile();
        const profileName = profile?.label?.trim() || t('planetary.modal.planetFallback');
        const monthCount = profile ? getPlanetaryMonthCount(profile) : 12;
        this.planetMonthIndex = Math.max(0, Math.min(monthCount - 1, this.planetMonthIndex));
        this.clampPlanetDay();

        const dateSetting = new Settings(this.inputEl)
            .setName(t('planetary.modal.planetDateLabel', { planet: profileName }))
            .setDesc(t('planetary.modal.planetDateDesc'));
        dateSetting.settingEl.addClass('ert-planetary-input-setting', 'ert-planetary-date-input-setting');
        const dateControls = dateSetting.controlEl.createDiv({ cls: 'ert-planetary-field-row' });
        this.addPlanetarySelectField(dateControls, 'calendar-clock', t('planetary.modal.yearField'), this.buildYearOptions(), this.planetYearValue, value => {
            this.planetYearValue = value;
            this.renderInputs();
            this.renderResult();
        }, 'ert-planetary-field--year');
        this.addPlanetarySelectField(dateControls, 'calendar-days', t('planetary.modal.monthField'), this.buildMonthOptions(profile, monthCount), String(this.planetMonthIndex), value => {
            this.planetMonthIndex = Number(value);
            this.clampPlanetDay();
            this.renderInputs();
            this.renderResult();
        }, 'ert-planetary-field--month');
        this.addPlanetarySelectField(dateControls, 'hash', t('planetary.modal.dayField'), this.buildDayOptions(profile), this.planetDayValue, value => {
            this.planetDayValue = value;
            this.renderResult();
        }, 'ert-planetary-field--day');
        const nowButton = withTooltip(new ExtraButtonComponent(dateControls)
            .setIcon('clock'), t('planetary.modal.todayTooltip'))
            .onClick(() => this.setPlanetaryFieldsFromEarthNow());
        nowButton.extraSettingsEl.addClass('ert-iconBtn', 'ert-planetary-now-button');

        const timeSetting = new Settings(this.inputEl)
            .setName(t('planetary.modal.planetTimeLabel'))
            .setDesc(t('planetary.modal.planetTimeDesc'));
        timeSetting.settingEl.addClass('ert-planetary-time-input-setting');
        const timeControls = timeSetting.controlEl;
        timeControls.addClass('ert-planetary-field-row');
        const time = this.parsePlanetTime(this.planetTimeValue) ?? { hours: 0, minutes: 0 };
        this.addPlanetarySelectField(timeControls, 'clock-3', t('planetary.modal.hourField'), this.buildHourOptions(profile), String(time.hours), value => {
            const [, currentMinutes] = this.planetTimeValue.split(':');
            this.planetTimeValue = `${String(Number(value)).padStart(2, '0')}:${currentMinutes}`;
            this.renderResult();
        }, 'ert-planetary-field--hour');
        this.addPlanetarySelectField(timeControls, 'timer', t('planetary.modal.minuteField'), this.buildMinuteOptions(), String(time.minutes), value => {
            const [currentHours] = this.planetTimeValue.split(':');
            this.planetTimeValue = `${currentHours}:${String(Number(value)).padStart(2, '0')}`;
            this.renderResult();
        }, 'ert-planetary-field--minute');
    }

    private addPlanetarySelectField(
        parent: HTMLElement,
        icon: string,
        label: string,
        options: Array<{ value: string; label: string }>,
        value: string,
        onChange: (value: string) => void,
        extraClass = ''
    ): HTMLSelectElement {
        const field = parent.createDiv({ cls: `ert-planetary-field ${extraClass}`.trim() });
        const iconEl = field.createSpan({ cls: 'ert-planetary-field__icon' });
        setIcon(iconEl, icon);
        const labelEl = field.createSpan({ cls: 'ert-planetary-field__label', text: label });
        const selectEl = withAccessibleLabel(field.createEl('select', {
            cls: 'ert-input ert-planetary-field__select',
        }), label);
        options.forEach(option => {
            selectEl.createEl('option', { text: option.label, value: option.value });
        });
        if (!options.some(option => option.value === value)) {
            selectEl.createEl('option', { text: value, value });
        }
        selectEl.value = value;
        selectEl.addEventListener('change', () => onChange(selectEl.value));
        labelEl.addEventListener('click', () => selectEl.focus());
        return selectEl;
    }

    private buildYearOptions(): Array<{ value: string; label: string }> {
        const currentYear = Math.max(1, Math.round(Number(this.planetYearValue) || 1));
        const years = new Set<number>();
        for (let year = 1; year <= 120; year++) years.add(year);
        years.add(currentYear);
        return [...years]
            .sort((a, b) => a - b)
            .map(year => ({ value: String(year), label: String(year) }));
    }

    private buildMonthOptions(profile: PlanetaryProfile | null, monthCount: number): Array<{ value: string; label: string }> {
        const options: Array<{ value: string; label: string }> = [];
        for (let index = 0; index < monthCount; index++) {
            const monthName = profile?.monthNames?.[index]?.trim();
            options.push({ value: String(index), label: this.formatIndexedLabel(index, monthName, String(index + 1)) });
        }
        return options;
    }

    private buildDayOptions(profile: PlanetaryProfile | null): Array<{ value: string; label: string }> {
        const maxDay = profile ? getPlanetaryMonthDayCount(profile, this.planetMonthIndex) : 31;
        return Array.from({ length: maxDay }, (_, index) => {
            const day = index + 1;
            const weekdayName = this.getWeekdayNameForLocalDay(profile, day);
            return { value: String(day), label: this.formatIndexedLabel(index, weekdayName, String(day)) };
        });
    }

    private getWeekdayNameForLocalDay(profile: PlanetaryProfile | null, localDayOfMonth: number): string | undefined {
        if (!profile?.weekdayNames?.length) return undefined;
        const daysPerWeek = Math.max(1, Math.floor(profile.daysPerWeek || profile.weekdayNames.length));
        const localYear = Math.max(1, Math.round(Number(this.planetYearValue) || 1));
        const localDaysPerYear = Math.max(1, Math.floor(profile.daysPerYear));
        const localDayOfYear = getPlanetaryMonthStartDay(profile, this.planetMonthIndex) + localDayOfMonth - 1;
        const fullLocalDays = ((localYear - 1) * localDaysPerYear) + localDayOfYear;
        const weekdayIndex = this.mod(fullLocalDays, daysPerWeek);
        return profile.weekdayNames[weekdayIndex]?.trim();
    }

    private formatIndexedLabel(index: number, name: string | undefined, fallback: string): string {
        const ordinal = index + 1;
        const label = name?.trim();
        if (!label || label === String(ordinal)) return fallback;
        return `${ordinal} · ${label}`;
    }

    private mod(value: number, divisor: number): number {
        const result = value % divisor;
        return result < 0 ? result + divisor : result;
    }

    private buildHourOptions(profile: PlanetaryProfile | null): Array<{ value: string; label: string }> {
        const hourCount = Math.max(1, Math.ceil(profile?.hoursPerDay || 24));
        return Array.from({ length: hourCount }, (_, hour) => ({
            value: String(hour),
            label: String(hour).padStart(2, '0'),
        }));
    }

    private buildMinuteOptions(): Array<{ value: string; label: string }> {
        return Array.from({ length: 60 }, (_, minute) => ({
            value: String(minute),
            label: String(minute).padStart(2, '0'),
        }));
    }

    private setPlanetaryFieldsFromEarthNow(): void {
        const profile = this.getActiveProfile();
        if (!profile) return;
        const conversion = convertFromEarth(new Date(), profile);
        if (!conversion) return;
        this.planetYearValue = String(conversion.localYear);
        this.planetMonthIndex = conversion.localMonthIndex;
        this.planetDayValue = String(conversion.localDayOfMonth);
        this.planetTimeValue = `${String(conversion.localHours).padStart(2, '0')}:${String(conversion.localMinutes).padStart(2, '0')}`;
        this.renderInputs();
        this.renderResult();
    }

    private renderResult(): void {
        if (!this.resultEl || !this.resultTextEl) return;
        this.lastProfile = null;
        this.lastYaml = null;
        this.lastMoment = null;
        const profile = this.getActiveProfile();
        this.convertButton?.setDisabled(!profile);
        this.copyButton?.extraSettingsEl.toggle(!!profile);
        if (!profile) {
            this.resultTextEl.setText(t('modalSetup.pickProfile'));
            return;
        }
        if (!this.homeZone()) {
            this.resultTextEl.setText(this.earthClockDesc());
            return;
        }
        if (this.direction === 'planet-to-earth') {
            this.renderPlanetToEarthResult(profile);
            return;
        }
        this.renderEarthToPlanetResult(profile);
    }

    private renderEarthToPlanetResult(profile: PlanetaryProfile): void {
        const resultTextEl = this.resultTextEl;
        if (!resultTextEl) return;
        const parsed = this.parseEarthInput();
        if (!parsed) {
            resultTextEl.setText(t('planetary.modal.invalid'));
            return;
        }
        const conversion = convertFromEarth(parsed, profile);
        if (!conversion) {
            resultTextEl.setText(t('planetary.preview.invalid'));
            return;
        }
        this.lastProfile = profile;
        this.lastMoment = parsed.getTime();
        this.lastYaml = [
            'Planetary:',
            `  profile: ${profile.label || 'Unknown'}`,
            `  earth: "${this.formatDateTimeInput(parsed)}"`,
            `  local: "${conversion.formatted}"`,
        ].join('\n');
        resultTextEl.setText(conversion.formatted);
    }

    private renderPlanetToEarthResult(profile: PlanetaryProfile): void {
        const resultTextEl = this.resultTextEl;
        if (!resultTextEl) return;
        const time = this.parsePlanetTime(this.planetTimeValue);
        const localYear = Number(this.planetYearValue);
        const localDayOfMonth = Number(this.planetDayValue);
        if (!time || !Number.isFinite(localYear) || !Number.isFinite(localDayOfMonth)) {
            resultTextEl.setText(t('planetary.modal.invalidPlanet'));
            return;
        }
        const conversion = convertToEarth({
            localYear,
            localMonthIndex: this.planetMonthIndex,
            localDayOfMonth,
            localHours: time.hours,
            localMinutes: time.minutes,
        }, profile);
        if (!conversion) {
            resultTextEl.setText(t('planetary.modal.invalidPlanet'));
            return;
        }
        const earthFormatted = this.formatDateTimeInput(conversion.earthDate);
        this.lastProfile = profile;
        this.lastMoment = conversion.earthDate.getTime();
        this.lastYaml = [
            'Planetary:',
            `  profile: ${profile.label || 'Unknown'}`,
            `  local: "${conversion.formatted}"`,
            `  earth: "${earthFormatted}"`,
        ].join('\n');
        const home = this.fieldZone();
        resultTextEl.setText(home.kind === 'floating'
            ? t('ui.planetaryTimeModal.earthResult', { date: earthFormatted })
            : t('ui.planetTime.earthResultIn', { date: earthFormatted, zone: zoneCity(home) }));
    }

    private getActiveProfile(): PlanetaryProfile | null {
        return this.profiles.find(profile => profile.id === this.shownId) ?? null;
    }

    /** The Link panel, at the top while a link is being made. Nothing saves until its Link button. */
    private renderLinkPanel(contentEl: HTMLElement): void {
        const request = this.link;
        const profile = request ? this.profiles.find(item => item.id === request.profileId) : undefined;
        if (!request || !profile) {
            this.link = null;
            this.preview = null;
            return;
        }
        const folder = request.scenePath ? bookFolderOf(this.plugin, request.scenePath) : linkBookFolder(this.plugin, profile);
        renderWorldLinkPanel(contentEl, {
            plugin: this.plugin, profile, notes: bookLinkNotes(this.plugin, folder),
            scenePath: request.scenePath, focusEnd: request.focusEnd,
            onPreview: preview => {
                this.preview = preview;
                this.view?.setPreview(preview);
            },
            onLinked: () => {
                // Opened from Scene time or Settings: close, so the author lands back there.
                // From the right-click menu: stay, and the bars draw the saved link.
                if (request.onLinked) {
                    this.close();
                    request.onLinked();
                    return;
                }
                this.closeLinkPanel();
            },
            onCancel: () => this.closeLinkPanel(),
        });
    }

    /** Close the Link panel: the bars draw the saved link again. */
    private closeLinkPanel(): void {
        this.link = null;
        this.preview = null;
        this.renderConverter();
    }

    /**
     * The clock the Earth fields read: the active book's Home time zone, or the
     * floating clock for a book with none, as the timeline reads that book's Whens.
     * So the cursor and a scene's When agree on the same Earth text. Null when the
     * Home time zone names no zone: then nothing converts, and the result says why.
     */
    private homeZone(): StoryZone | null {
        const settings = this.plugin.settings;
        return homeZoneOf(getActiveBook(settings)?.homeTimeZone, settings.planetaryProfiles);
    }

    /** The clock the Earth fields are filled and read on. */
    private fieldZone(): StoryZone {
        return this.homeZone() ?? FLOATING_ZONE; // SAFE: only fills the fields; with a Home time zone that names no zone, renderResult converts nothing and says why
    }

    /** What the Earth fields say about their clock: the Home time zone's city, or the time as written. */
    private earthClockDesc(): string {
        const zone = this.homeZone();
        if (!zone) return t('ui.sceneClock.unknownHomeZone', { zone: getActiveBook(this.plugin.settings)?.homeTimeZone ?? '' }); // SAFE: only a book with a Home time zone has one that names no zone
        return zone.kind === 'floating' ? t('ui.planetTime.earthClockNone') : t('ui.planetTime.earthClockZone', { zone: zoneCity(zone) });
    }

    /** The Earth fields as a real moment on the book's clock. Null for a date the fields don't hold. */
    private parseEarthInput(): Date | null {
        const date = this.earthDateValue.match(/^(-?\d{1,6})-(\d{2})-(\d{2})$/);
        const time = (this.earthTimeValue || '00:00').match(/^(\d{1,2}):(\d{2})/); // SAFE: no time typed is midnight, as the converter always read it
        if (!date || !time) return null;
        const moment = wallClockToMoment({
            year: Number(date[1]), monthIndex: Number(date[2]) - 1, day: Number(date[3]),
            hour: Number(time[1]), minute: Number(time[2]), second: 0,
        }, this.fieldZone());
        return Number.isFinite(moment) ? new Date(moment) : null;
    }

    private formatDateInput(moment: number): string {
        const wall = momentToWallClock(moment, this.fieldZone());
        // Year 0 and before (astronomical) keep their sign outside the padding: -0044.
        const year = `${wall.year < 0 ? '-' : ''}${String(Math.abs(wall.year)).padStart(4, '0')}`;
        return `${year}-${String(wall.monthIndex + 1).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
    }

    private formatTimeInput(moment: number): string {
        const wall = momentToWallClock(moment, this.fieldZone());
        return `${String(wall.hour).padStart(2, '0')}:${String(wall.minute).padStart(2, '0')}`;
    }

    private formatDateTimeInput(d: Date): string {
        return `${this.formatDateInput(d.getTime())} ${this.formatTimeInput(d.getTime())}`;
    }

    private parsePlanetTime(value: string): { hours: number; minutes: number } | null {
        const match = value.trim().match(/^(\d{1,3}):([0-5]\d)$/);
        if (!match) return null;
        return {
            hours: Number(match[1]),
            minutes: Number(match[2]),
        };
    }

    private clampPlanetDay(): void {
        const profile = this.getActiveProfile();
        if (!profile) return;
        const maxDay = getPlanetaryMonthDayCount(profile, this.planetMonthIndex);
        const current = Number(this.planetDayValue);
        if (!Number.isFinite(current) || current < 1) {
            this.planetDayValue = '1';
        } else if (current > maxDay) {
            this.planetDayValue = String(maxDay);
        }
    }

    private copyYaml(): void {
        if (!this.lastProfile || !this.lastYaml) return;
        navigator.clipboard?.writeText(this.lastYaml).catch(() => {
            // Obsidian desktop supports clipboard; ignore failures silently
        });
    }
}
