import * as os from 'os'; // SAFE: Node os for this Mac's memory size only (totalmem); no identity or environment reads
import { Component, Notice, Platform, Setting, setIcon } from 'obsidian';
import {
    getLocalModelList,
    isHiddenByCountry,
    listDeveloperCountries,
    LOCAL_MEMORY_TIERS_GB,
    matchLocalModel,
    memoryTierForGB,
    recommendLocalModels,
    UNKNOWN_COUNTRY,
    type LocalMemoryTierGB,
    type LocalModelEntry,
    type LocalModelStrength,
    formatLastTested
} from '../../ai/localLlm/localModelList';
import type { LocalLlmSettings } from '../../ai/types';
import { drawCountryFlag } from './AiCountryFlags';
import { ERT_CLASSES } from '../../ui/classes';
import { withAccessibleLabel, withTooltip } from '../../utils/domTooltip';
import { getFormattingLocale, t } from '../../i18n';

const STRENGTH_KEYS: Record<LocalModelStrength, string> = {
    allFeatures: 'settings.ai.localModels.strengthAllFeatures',
    prose: 'settings.ai.localModels.strengthProse',
    longContext: 'settings.ai.localModels.strengthLongContext',
    structured: 'settings.ai.localModels.strengthStructured',
    light: 'settings.ai.localModels.strengthLight'
};
const EDITORIALIST_KEYS: Record<LocalModelEntry['editorialist'], string> = {
    good: 'settings.ai.localModels.editorialistGood',
    fair: 'settings.ai.localModels.editorialistFair',
    'not-recommended': 'settings.ai.localModels.editorialistNotRecommended'
};

/**
 * This Mac's memory in GB, or null off Apple silicon. Only a Mac with Apple
 * silicon runs models in its system memory; on a PC the graphics card's memory
 * decides, and the author picks the size.
 */
export function readAppleSiliconMemoryGB(): number | null {
    if (!Platform.isMacOS || process.arch !== 'arm64') return null;
    return os.totalmem() / (1024 ** 3);
}

/** A country's name in the author's language; the code itself if the runtime can't name it. */
export function formatCountryName(code: string, locale: string = getFormattingLocale()): string {
    if (code === UNKNOWN_COUNTRY) return t('settings.ai.localModels.countryUnknown');
    try {
        return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
    } catch {
        return code; // SAFE: Intl.DisplayNames is missing or rejects the locale; the ISO code still names the country
    }
}

export function formatContextLength(tokens: number): string {
    if (tokens >= 1_000_000) return t('settings.ai.localModels.contextM', { m: Math.round(tokens / 1_048_576) });
    return t('settings.ai.localModels.contextK', { k: Math.round(tokens / 1024) });
}

/** The panel's notes on the outside-filter pills; shared so both say the same thing. */
export function outsideCountryFilterNote(modelId: string, hiddenCountries: readonly string[]): string | undefined {
    return isHiddenByCountry(matchLocalModel(modelId), hiddenCountries)
        ? t('settings.ai.localLlm.outsideCountryFilter')
        : undefined;
}

export interface LocalModelRecommendationsOptions {
    container: HTMLElement;
    scope: Component;
    getSettings: () => LocalLlmSettings;
    saveSettings: (patch: Pick<LocalLlmSettings, 'hiddenDeveloperCountries' | 'memoryTierGB'>) => Promise<void>;
    /** Ids of the models the local server reported, for the Installed mark. */
    getInstalledModelIds: () => readonly string[];
    /** The filter changed: redraw this panel (render) and the model pills' notes. */
    onFilterChange: () => void;
}

/** Settings → AI → Local LLM → Recommended models. Redraws whole on every change. */
export function createLocalModelRecommendations(options: LocalModelRecommendationsOptions) {
    const section = options.container.createDiv({
        cls: [ERT_CLASSES.CARD, ERT_CLASSES.PANEL, ERT_CLASSES.STACK, 'ert-ai-local-models']
    });
    const header = section.createDiv({ cls: 'ert-ai-local-llm-status-header' });
    header.createDiv({ cls: 'ert-section-title', text: t('settings.ai.localModels.title') });
    // Folded, the header says what the list is set to: memory and countries.
    const headerSummary = header.createDiv({ cls: 'ert-ai-local-llm-status-header-summary' });
    const chevron = withAccessibleLabel(header.createEl('button', {
        cls: 'clickable-icon ert-ai-local-llm-status-chevron',
        attr: { type: 'button', 'aria-expanded': 'true' }
    }), t('settings.ai.localModels.expandTooltip'));
    const body = section.createDiv({ cls: ERT_CLASSES.STACK });
    const renderScope = options.scope.addChild(new Component());
    let expanded: boolean | null = null; // null: decided by whether a model is installed
    let disposed = false;
    options.scope.register(() => { disposed = true; });
    options.scope.registerDomEvent(header, 'click', () => {
        expanded = !isExpanded();
        render();
    });

    const detectedMemoryGB = readAppleSiliconMemoryGB();
    const isExpanded = (): boolean => expanded ?? options.getInstalledModelIds().length === 0;
    const currentTier = (settings: LocalLlmSettings): LocalMemoryTierGB => {
        const saved = settings.memoryTierGB;
        if (saved !== null && (LOCAL_MEMORY_TIERS_GB as readonly number[]).includes(saved)) return saved as LocalMemoryTierGB;
        return memoryTierForGB(detectedMemoryGB ?? LOCAL_MEMORY_TIERS_GB[0]);
    };

    /** One pill per download line: the whole pill copies its command, with Copy at its end. */
    function copyPill(parent: HTMLElement, label: string, text: string): void {
        const pill = parent.createEl('button', {
            cls: 'ert-ai-local-models-get',
            attr: { type: 'button' }
        });
        pill.createSpan({ cls: 'ert-ai-local-models-get-label', text: label });
        pill.createEl('code', { text });
        pill.createSpan({ cls: 'ert-ai-local-models-get-copy', text: t('settings.ai.localModels.copy') });
        renderScope.registerDomEvent(pill, 'click', () => {
            void navigator.clipboard.writeText(text).then(
                () => new Notice(t('settings.ai.localModels.copied', { text })),
                () => new Notice(t('settings.ai.localModels.copyFailed', { text }))
            );
        });
    }

    function renderCard(parent: HTMLElement, entry: LocalModelEntry, installedIds: readonly string[]): void {
        const card = parent.createDiv({ cls: 'ert-ai-local-models-card' });
        const titleRow = card.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-card-title` });
        titleRow.createEl('strong', { text: entry.name });
        titleRow.createSpan({
            cls: `ert-ai-local-models-badge ${entry.evidence === 'tested' ? 'is-tested' : ''}`,
            text: entry.evidence === 'tested' && entry.lastTested
                ? t('settings.ai.localModels.lastTested', { date: formatLastTested(entry.lastTested) })
                : t('settings.ai.localModels.untested')
        });
        if (installedIds.some(id => matchLocalModel(id)?.id === entry.id)) {
            titleRow.createSpan({ cls: 'ert-ai-local-models-badge is-installed', text: t('settings.ai.localModels.installed') });
        }
        card.createDiv({
            cls: 'ert-field-note',
            text: [...entry.strengths.map(strength => t(STRENGTH_KEYS[strength])), t(EDITORIALIST_KEYS[entry.editorialist])].join(' · ')
        });
        card.createDiv({
            cls: 'ert-field-note',
            text: [
                t('settings.ai.localModels.memoryNeeded', { gb: entry.memoryGB }),
                formatContextLength(entry.contextNative),
                `${entry.developer}, ${formatCountryName(entry.developerCountry)}`,
                entry.license
            ].join(' · ')
        });
        if (entry.evidence === 'tested' && entry.testedOn) {
            card.createDiv({ cls: 'ert-field-note', text: entry.testedOn });
        }

        const getList = card.createDiv({ cls: 'ert-ai-local-models-get-list' });
        if (entry.get.ollama) {
            copyPill(getList, t('settings.ai.localModels.ollamaLabel'), `ollama pull ${entry.get.ollama}`);
        }
        copyPill(getList, t('settings.ai.localModels.lmStudioLabel'), entry.get.huggingFace);

        const links = card.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-links` });
        links.createEl('a', {
            text: t('settings.ai.localModels.modelPage'),
            href: `https://huggingface.co/${entry.get.huggingFace}`,
            attr: { target: '_blank', rel: 'noopener' }
        });
        links.createSpan({ cls: 'ert-field-note', text: '·', attr: { 'aria-hidden': 'true' } });
        links.createEl('a', {
            text: t('settings.ai.localModels.modelScope'),
            href: `https://modelscope.cn/search?search=${encodeURIComponent(entry.name)}`,
            attr: { target: '_blank', rel: 'noopener' }
        });
    }

    /** Save the hidden countries, redraw, and put keyboard focus back on the control's redrawn twin. */
    function saveHiddenCountries(next: readonly string[], focusSelector: string): void {
        void options.saveSettings({
            hiddenDeveloperCountries: [...next].sort(),
            memoryTierGB: options.getSettings().memoryTierGB
        }).then(() => {
            options.onFilterChange();
            body.querySelector<HTMLButtonElement>(focusSelector)?.focus();
        });
    }

    /** "All countries", or "3 of 9 countries": the filter's line, and the folded header's. */
    function countryFilterStatus(settings: LocalLlmSettings): string {
        const countries = [...listDeveloperCountries(), { code: UNKNOWN_COUNTRY, count: 0 }];
        const hidden = new Set(settings.hiddenDeveloperCountries);
        const shown = countries.filter(country => !hidden.has(country.code)).length;
        return hidden.size === 0
            ? t('settings.ai.localModels.countryAll')
            : t('settings.ai.localModels.countrySome', { shown, total: countries.length });
    }

    /**
     * Developer country: one slim toggle chip per country, each with the same small flag at the same
     * strength of colour, in the list's own order (by country code). Origin is a fact, never a rating.
     */
    function renderCountryFilter(settings: LocalLlmSettings): void {
        const countries = [...listDeveloperCountries(), { code: UNKNOWN_COUNTRY, count: 0 }];
        const hidden = new Set(settings.hiddenDeveloperCountries);
        const shown = countries.filter(country => !hidden.has(country.code)).length;
        // One row: name, what it filters and how many are shown, then Select all / Select none.
        const countrySetting = new Setting(body)
            .setName(t('settings.ai.localModels.countryName'))
            .setDesc(t('settings.ai.localModels.countryDesc'));
        countrySetting.settingEl.addClass(ERT_CLASSES.ROW);
        countrySetting.descEl.createDiv({
            cls: 'ert-field-note ert-ai-local-models-country-status',
            text: countryFilterStatus(settings)
        });
        const tools = countrySetting.controlEl.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-country-tools` });
        const selectAll = tools.createEl('button', {
            text: t('settings.ai.localModels.countrySelectAll'),
            attr: { type: 'button', 'data-country-tool': 'all' }
        });
        selectAll.disabled = hidden.size === 0;
        const selectNone = tools.createEl('button', {
            text: t('settings.ai.localModels.countrySelectNone'),
            attr: { type: 'button', 'data-country-tool': 'none' }
        });
        selectNone.disabled = shown === 0;
        renderScope.registerDomEvent(selectAll, 'click', () => {
            saveHiddenCountries([], '[data-country-tool="none"]');
        });
        renderScope.registerDomEvent(selectNone, 'click', () => {
            saveHiddenCountries(countries.map(country => country.code), '[data-country-tool="all"]');
        });

        const row = body.createDiv({ cls: 'ert-ai-local-models-countries' });
        for (const country of countries) {
            const isShown = !hidden.has(country.code);
            const isUnknown = country.code === UNKNOWN_COUNTRY;
            const name = formatCountryName(country.code);
            const countText = isUnknown
                ? t('settings.ai.localModels.countryUnknownDesc')
                : country.count === 1
                    ? t('settings.ai.localModels.countryModelsOne', { count: country.count })
                    : t('settings.ai.localModels.countryModels', { count: country.count });
            const chip = row.createEl('button', {
                cls: `ert-ai-local-models-country${isShown ? ' is-shown' : ''}`,
                attr: { type: 'button', 'aria-pressed': String(isShown), 'data-country': country.code }
            });
            drawCountryFlag(chip.createSpan({ cls: 'ert-ai-local-models-country-flag', attr: { 'aria-hidden': 'true' } }), country.code);
            chip.createSpan({ cls: 'ert-ai-local-models-country-name', text: name });
            // The chip shows the number; the hover and the spoken name say "8 models".
            if (!isUnknown) chip.createSpan({ cls: 'ert-ai-local-models-country-count', text: String(country.count) });
            // Always drawn, so a chip keeps its width when it is turned off; only its colour changes.
            const tick = chip.createSpan({ cls: 'ert-ai-local-models-country-tick', attr: { 'aria-hidden': 'true' } });
            setIcon(tick, 'check');
            withTooltip(chip, t('settings.ai.localModels.countryChipLabel', { name, count: countText }));
            renderScope.registerDomEvent(chip, 'click', () => {
                const next = new Set(options.getSettings().hiddenDeveloperCountries);
                // Read the saved state, not the drawn one: a second click can land before the redraw.
                if (next.has(country.code)) next.delete(country.code);
                else next.add(country.code);
                saveHiddenCountries([...next], `button[data-country="${country.code}"]`);
            });
        }
    }

    function render(): void {
        if (disposed) return;
        renderScope.unload();
        renderScope.load();
        body.empty();
        const open = isExpanded();
        section.toggleClass('is-collapsed', !open);
        chevron.setAttribute('aria-expanded', String(open));
        setIcon(chevron, open ? 'chevron-down' : 'chevron-right');
        body.toggleClass('ert-settings-hidden', !open);
        const settings = options.getSettings();
        const tier = currentTier(settings);
        const countryStatus = countryFilterStatus(settings);
        headerSummary.setText(open ? '' : [t('settings.ai.localModels.memoryOption', { gb: tier }), countryStatus].join(' · '));
        if (!open) return;

        body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.desc') });
        const experience = body.createDiv({ cls: 'ert-field-note' });
        if (!isHiddenByCountry(matchLocalModel('qwen3-next-80b'), settings.hiddenDeveloperCountries)) {
            experience.createDiv({ text: t('settings.ai.localModels.studioImport') });
        }
        experience.createEl('a', {
            text: t('settings.ai.localModels.writingComparison'),
            href: 'https://github.com/lechmazur/writing#leaderboard',
            attr: { target: '_blank', rel: 'noopener noreferrer' }
        });

        new Setting(body)
            .setName(t('settings.ai.localModels.memoryName'))
            .setDesc(detectedMemoryGB !== null ? t('settings.ai.localModels.memoryDescMac') : t('settings.ai.localModels.memoryDescOther'))
            .addDropdown(dropdown => {
                LOCAL_MEMORY_TIERS_GB.forEach(gb => dropdown.addOption(String(gb), t('settings.ai.localModels.memoryOption', { gb })));
                dropdown.setValue(String(tier));
                dropdown.onChange(value => {
                    const picked = Number(value);
                    // The detected size is the default; saving it would freeze a size the Mac reports anyway.
                    const detectedTier = detectedMemoryGB !== null ? memoryTierForGB(detectedMemoryGB) : null;
                    void options.saveSettings({
                        hiddenDeveloperCountries: options.getSettings().hiddenDeveloperCountries,
                        memoryTierGB: picked === detectedTier ? null : picked
                    }).then(render);
                });
            })
            .settingEl.addClass(ERT_CLASSES.ROW);
        if (detectedMemoryGB !== null && Math.round(detectedMemoryGB) < LOCAL_MEMORY_TIERS_GB[0] && settings.memoryTierGB === null) {
            body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.memoryBelowMin') });
        }

        renderCountryFilter(settings);

        const recommendations = recommendLocalModels(tier, settings.hiddenDeveloperCountries);
        if (recommendations.firstPickHidden && recommendations.picks.length) {
            const alert = body.createDiv({
                cls: 'ert-ai-local-models-filter-notice',
                attr: { role: 'alert' }
            });
            const icon = alert.createSpan({
                cls: 'ert-ai-local-models-filter-notice-icon',
                attr: { 'aria-hidden': 'true' }
            });
            setIcon(icon, 'alert-triangle');
            const message = alert.createSpan({ text: t('settings.ai.localModels.countryNotice') + ' ' });
            message.createEl('strong', { text: t('settings.ai.localModels.firstPickHidden', { gb: tier }) });
        }
        if (!recommendations.picks.length) {
            body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.noPicks', { gb: tier }) });
        }
        const cards = body.createDiv({ cls: `${ERT_CLASSES.STACK} ert-ai-local-models-cards` });
        const installedIds = options.getInstalledModelIds();
        recommendations.picks.forEach(entry => renderCard(cards, entry, installedIds));

        body.createDiv({
            cls: 'ert-field-note',
            text: `${t('settings.ai.localModels.privacy')} ${t('settings.ai.localModels.listUpdated', { date: getLocalModelList().updated })}`
        });
    }

    return {
        section,
        render,
        setVisible(visible: boolean): void {
            section.toggleClass('ert-settings-hidden', !visible);
            section.toggleClass('ert-settings-visible', visible);
        }
    };
}
