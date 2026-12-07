import * as os from 'os'; // SAFE: Node os for this Mac's memory size only (totalmem); no identity or environment reads
import { Component, Notice, Setting, setIcon } from 'obsidian';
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
    type LocalModelStrength
} from '../../ai/localLlm/localModelList';
import type { LocalLlmSettings } from '../../ai/types';
import { ERT_CLASSES } from '../../ui/classes';
import { withAccessibleLabel } from '../../utils/domTooltip';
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
    if (process.platform !== 'darwin' || process.arch !== 'arm64') return null;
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
    const chevron = withAccessibleLabel(header.createEl('button', {
        cls: 'clickable-icon ert-ai-local-llm-status-chevron'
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

    function copyButton(row: HTMLElement, text: string): void {
        const button = row.createEl('button', { cls: 'ert-ai-local-models-copy', text: t('settings.ai.localModels.copy') });
        renderScope.registerDomEvent(button, 'click', () => {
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
            text: entry.evidence === 'tested' ? t('settings.ai.localModels.tested') : t('settings.ai.localModels.untested')
        });
        if (installedIds.some(id => matchLocalModel(id)?.id === entry.id)) {
            titleRow.createSpan({ cls: 'ert-ai-local-models-badge is-installed', text: t('settings.ai.localModels.installed') });
        }
        card.createDiv({ cls: 'ert-field-note', text: entry.strengths.map(strength => t(STRENGTH_KEYS[strength])).join(' · ') });
        card.createDiv({
            cls: 'ert-field-note',
            text: [
                t('settings.ai.localModels.memoryNeeded', { gb: entry.memoryGB }),
                formatContextLength(entry.contextNative),
                `${entry.developer}, ${formatCountryName(entry.developerCountry)}`,
                entry.license
            ].join(' · ')
        });
        card.createDiv({ cls: 'ert-field-note', text: t(EDITORIALIST_KEYS[entry.editorialist]) });
        if (entry.evidence === 'tested' && entry.testedOn) {
            card.createDiv({ cls: 'ert-field-note', text: entry.testedOn });
        }

        const getRow = card.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-get` });
        if (entry.get.ollama) {
            const command = `ollama pull ${entry.get.ollama}`;
            getRow.createSpan({ text: `${t('settings.ai.localModels.ollamaLabel')}:` });
            getRow.createEl('code', { text: command });
            copyButton(getRow, command);
        }
        const lmRow = card.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-get` });
        lmRow.createSpan({ text: `${t('settings.ai.localModels.lmStudioLabel')}:` });
        lmRow.createEl('code', { text: entry.get.huggingFace });
        copyButton(lmRow, entry.get.huggingFace);

        const links = card.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-links` });
        links.createEl('a', {
            text: t('settings.ai.localModels.modelPage'),
            href: `https://huggingface.co/${entry.get.huggingFace}`
        });
        links.createEl('a', {
            text: t('settings.ai.localModels.modelScope'),
            href: `https://modelscope.cn/search?search=${encodeURIComponent(entry.name)}`
        });
    }

    function renderCountryFilter(settings: LocalLlmSettings): void {
        const countries = [...listDeveloperCountries(), { code: UNKNOWN_COUNTRY, count: 0 }];
        const hidden = new Set(settings.hiddenDeveloperCountries);
        const shown = countries.filter(country => !hidden.has(country.code)).length;
        const setting = new Setting(body)
            .setName(t('settings.ai.localModels.countryName'))
            .setDesc(t('settings.ai.localModels.countryDesc'));
        setting.settingEl.addClass(ERT_CLASSES.ROW);
        setting.controlEl.createSpan({
            cls: 'ert-field-note',
            text: hidden.size === 0
                ? t('settings.ai.localModels.countryAll')
                : t('settings.ai.localModels.countrySome', { shown, total: countries.length })
        });
        const list = body.createDiv({ cls: `${ERT_CLASSES.INLINE} ert-ai-local-models-countries` });
        for (const country of countries) {
            const label = list.createEl('label', { cls: 'ert-ai-local-models-country' });
            const box = label.createEl('input', { type: 'checkbox', attr: { 'data-country': country.code } });
            box.checked = !hidden.has(country.code);
            label.createSpan({
                text: country.code === UNKNOWN_COUNTRY
                    ? formatCountryName(country.code)
                    : t('settings.ai.localModels.countryOption', { country: formatCountryName(country.code), count: country.count })
            });
            renderScope.registerDomEvent(box, 'change', () => {
                const next = new Set(options.getSettings().hiddenDeveloperCountries);
                if (box.checked) next.delete(country.code);
                else next.add(country.code);
                void options.saveSettings({
                    hiddenDeveloperCountries: [...next].sort(),
                    memoryTierGB: options.getSettings().memoryTierGB
                }).then(() => {
                    options.onFilterChange();
                    // The redraw replaced this checkbox; keep keyboard focus on its successor.
                    body.querySelector<HTMLInputElement>(`input[data-country="${country.code}"]`)?.focus();
                });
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
        setIcon(chevron, open ? 'chevron-down' : 'chevron-right');
        body.toggleClass('ert-settings-hidden', !open);
        if (!open) return;

        const settings = options.getSettings();
        const tier = currentTier(settings);
        body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.desc') });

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
            body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.firstPickHidden') });
        }
        if (!recommendations.picks.length) {
            body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.noPicks') });
        }
        const cards = body.createDiv({ cls: `${ERT_CLASSES.STACK} ert-ai-local-models-cards` });
        const installedIds = options.getInstalledModelIds();
        recommendations.picks.forEach(entry => renderCard(cards, entry, installedIds));

        body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.privacy') });
        body.createDiv({ cls: 'ert-field-note', text: t('settings.ai.localModels.listUpdated', { date: getLocalModelList().updated }) });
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
