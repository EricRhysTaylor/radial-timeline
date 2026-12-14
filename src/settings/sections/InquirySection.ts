import { setAccessibleLabel, setTooltip, withAccessibleLabel } from '../../utils/domTooltip';
import { buildPresetClassConfig } from './inquiry/sourcePresets';
import { renderInstrumentHeader } from '../../ui/ErtModal';
import { docsUrl } from '../../utils/docsUrl';
import { getActiveBook } from '../../utils/books';
import { renderQuestionLibrary, type QuestionSession } from './inquiry/questionLibrary';
import { App, ButtonComponent, Setting as Settings, TextAreaComponent, normalizePath, Notice, setIcon } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import { DEFAULT_SETTINGS } from '../defaults';
import type {
    InquiryClassConfig,
    InquiryCorpusThresholds,
    SceneInclusion,
    InquirySourcesPreset,
    InquirySourcesSettings
} from '../../types/settings';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../../utils/frontmatter';
import { t } from '../../i18n';
import { ERT_CLASSES } from '../../ui/classes';
import {
    MAX_RESOLVED_SCAN_ROOTS,
    normalizeScanRootPatterns,
    parseScanRootInput,
    resolveScanRoots,
    toDisplayRoot
} from '../../inquiry/utils/scanRoots';
import {
    findInquiryBookForPath,
    resolveBookManagerInquiryBooks,
    type InquiryBookResolution,
    type InquiryResolvedBook
} from '../../inquiry/services/bookResolution';
import {
    getDefaultMaterialMode,
    isSynopsisCapableClass,
    normalizeClassContribution,
    normalizeContributionMode,
    normalizeInquirySources,
    normalizeMaterialMode
} from '../../inquiry/services/InquiryCorpusService';
import { resolveInquirySourceRoots } from '../../inquiry/utils/sourceRoots';

interface SectionParams {
    app: App;
    plugin: RadialTimelinePlugin;
    containerEl: HTMLElement;
    session: QuestionSession;
}

const listToText = (values?: string[]): string =>
    (values || []).join('\n');

// Core book-project classes — the only classes that exist without discovery.
const CORE_CLASSES = ['scene', 'outline'];
const PRESET_MATCH_ORDER: InquirySourcesPreset[] = ['default', 'light', 'deep'];

const getContributionLabel = (mode: SceneInclusion): string => {
    switch (mode) {
        case 'excluded': return t('settings.inquiry.contribution.excluded');
        case 'summary': return t('settings.inquiry.contribution.summary');
        case 'full': return t('settings.inquiry.contribution.full');
        default: return mode;
    }
};

const defaultModeForClass = (className: string): SceneInclusion => {
    return getDefaultMaterialMode(className);
};

const getContributionModesForClass = (className: string): SceneInclusion[] =>
    isSynopsisCapableClass(className) ? ['excluded', 'summary', 'full'] : ['excluded', 'full'];

const defaultClassConfig = (className: string): InquiryClassConfig => {
    const normalized = className.toLowerCase();
    const isScene = normalized === 'scene';
    const isOutline = normalized === 'outline';
    const isReference = !isSynopsisCapableClass(normalized);
    return {
        className: normalized,
        enabled: false,
        bookScope: isReference ? 'excluded' : (isScene ? 'summary' : (isOutline ? 'full' : defaultModeForClass(normalized))),
        sagaScope: isReference ? 'excluded' : (isOutline ? 'full' : 'excluded'),
        referenceScope: isReference ? 'full' : 'excluded'
    };
};

const mergeClassConfigs = (existing: InquiryClassConfig[], discovered: string[]): InquiryClassConfig[] => {
    const byName = new Map(existing.map(config => [config.className, config]));
    // Start from discovered classes only — stale names not in discovered are pruned.
    const names = new Set<string>(discovered);
    const sorted = Array.from(names).sort((a, b) => {
        const aIdx = CORE_CLASSES.indexOf(a);
        const bIdx = CORE_CLASSES.indexOf(b);
        if (aIdx !== -1 || bIdx !== -1) {
            return (aIdx === -1 ? 999 : aIdx) - (bIdx === -1 ? 999 : bIdx);
        }
        return a.localeCompare(b);
    });
    return sorted.map(name => byName.get(name) ?? defaultClassConfig(name));
};

const normalizeCorpusThresholds = (raw?: InquiryCorpusThresholds): InquiryCorpusThresholds => {
    const fallback = DEFAULT_SETTINGS.inquiryCorpusThresholds || {
        emptyMax: 10,
        sketchyMin: 100,
        mediumMin: 300,
        substantiveMin: 1000
    };
    return {
        emptyMax: Number.isFinite(raw?.emptyMax ?? fallback.emptyMax) ? Number(raw?.emptyMax ?? fallback.emptyMax) : fallback.emptyMax,
        sketchyMin: Number.isFinite(raw?.sketchyMin ?? fallback.sketchyMin) ? Number(raw?.sketchyMin ?? fallback.sketchyMin) : fallback.sketchyMin,
        mediumMin: Number.isFinite(raw?.mediumMin ?? fallback.mediumMin) ? Number(raw?.mediumMin ?? fallback.mediumMin) : fallback.mediumMin,
        substantiveMin: Number.isFinite(raw?.substantiveMin ?? fallback.substantiveMin)
            ? Number(raw?.substantiveMin ?? fallback.substantiveMin)
            : fallback.substantiveMin
    };
};

const validateCorpusThresholds = (next: InquiryCorpusThresholds): string | null => {
    if (!Number.isFinite(next.emptyMax) || next.emptyMax < 0) return t('settings.inquiry.corpus.errorEmptyMax');
    if (!Number.isFinite(next.sketchyMin) || next.sketchyMin <= next.emptyMax) return t('settings.inquiry.corpus.errorSketchyMin');
    if (!Number.isFinite(next.mediumMin) || next.mediumMin <= next.sketchyMin) return t('settings.inquiry.corpus.errorMediumMin');
    if (!Number.isFinite(next.substantiveMin) || next.substantiveMin <= next.mediumMin) {
        return t('settings.inquiry.corpus.errorSubstantiveMin');
    }
    return null;
};

/** The Inquiry sources as one string, without the scan time and in any key order: equal when a scan found nothing new. */
export const inquirySourcesContent = (sources: InquirySourcesSettings | undefined): string =>
    JSON.stringify(sources ?? null, (key, value: unknown) => {
        if (key === 'lastScanAt') return undefined;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
        }
        return value;
    });

export type InquirySettingsTarget = 'sources-heading' | 'class-scope' | 'material-rules' | 'scan-roots' | 'class-presets';
type Workspace = 'questions' | 'sources';

export function inquirySourcesReady(counts: Record<string, number>, rules: InquiryClassConfig[]): boolean {
    const included = (name: string) => rules.some(rule => rule.className === name && rule.enabled && rule.bookScope !== 'excluded');
    return counts.scene > 0 && included('scene') && (!included('outline') || counts.outline > 0);
}

export function inquiryWorkspace(choice: Workspace | undefined, ready: boolean): Workspace {
    return choice ?? (ready ? 'questions' : 'sources');
}

export function renderInquirySection(params: SectionParams) {
    const { plugin, containerEl } = params;
    containerEl.addClass('ert-settings-inquiry-root');
    let inquirySources = normalizeInquirySources(plugin.settings.inquirySources);
    plugin.settings.inquirySources = inquirySources;
    const header = containerEl.createDiv();
    const drawHeader = (text: string, tone: 'ok' | 'warn' | 'neutral') => {
        header.empty();
        const bar = renderInstrumentHeader(header, {
            title: t('ui.inquirySection.title'), context: plugin.getActiveBookTitle(),
            tag: { text, tone }, wikiUrl: docsUrl('Settings-Inquiry'),
            subtitle: t('ui.settingsTab.inquiryHelper')
        });
        const right = bar.querySelector<HTMLElement>('.ert-modal-header__right');
        if (right) {
            const ai = right.createEl('button', { cls: 'ert-settings-inquiry-link', text: t('ui.inquirySection.ai') });
            ai.onclick = () => plugin.settingsTab?.setActiveTab('ai');
            right.prepend(ai);
        }
    };
    drawHeader(t('ui.inquirySection.scanning'), 'neutral');
    const tabs = containerEl.createDiv({ cls: 'ert-mini-tabs' });
    const questions = tabs.createEl('button', { cls: 'ert-mini-tab', text: t('ui.inquirySection.questions') });
    const count = questions.createSpan({ cls: 'ert-settings-inquiry-count' });
    const sources = tabs.createEl('button', { cls: 'ert-mini-tab', text: t('ui.inquirySection.sources') });
    const warning = sources.createSpan({ cls: 'ert-settings-inquiry-warning' });
    const promptsBody = containerEl.createDiv();
    const sourcesBody = containerEl.createDiv({ attr: { 'data-ert-role': 'inquiry-setting:sources-heading' } });
    const { session } = params;
    const show = (workspace: Workspace) => {
        const isQuestions = workspace === 'questions';
        for (const button of [questions, sources]) {
            const selected = (button === questions) === isQuestions;
            button.toggleClass('is-active', selected);
            button.setAttribute('aria-pressed', String(selected));
        }
        promptsBody.hidden = !isQuestions;
        sourcesBody.hidden = isQuestions;
    };
    const select = (workspace: Workspace) => {
        session.workspace = workspace;
        show(workspace);
    };
    questions.onclick = () => select('questions');
    sources.onclick = () => select('sources');
    show(session.workspace ?? 'questions');
    renderQuestionLibrary(plugin, promptsBody, count, session);

    const disclosure = (name: string) => {
        const panel = sourcesBody.createEl('details', { cls: 'ert-settings-inquiry-disclosure' });
        const summary = panel.createEl('summary');
        summary.createSpan({ text: name });
        const detail = summary.createSpan({ cls: 'setting-item-description' });
        return { panel, detail };
    };

    let scanRootsInput: TextAreaComponent | null = null;
    const scanRootActionSyncers: Array<() => void> = [];
    const autoResizeTextAreaRows = (inputEl: HTMLTextAreaElement, minRows: number) => {
        const style = window.getComputedStyle(inputEl);
        const lineHeight = Number.parseFloat(style.lineHeight) || 20;
        const padTop = Number.parseFloat(style.paddingTop) || 0;
        const padBottom = Number.parseFloat(style.paddingBottom) || 0;
        const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
        const borderBottom = Number.parseFloat(style.borderBottomWidth) || 0;
        const minHeight = (lineHeight * minRows) + padTop + padBottom + borderTop + borderBottom;
        inputEl.rows = minRows;
        if (inputEl.scrollHeight <= minHeight) return;
        const extraHeight = inputEl.scrollHeight - minHeight;
        const extraRows = Math.ceil(extraHeight / lineHeight);
        inputEl.rows = minRows + extraRows;
    };
    const booksForInquiryPreview = sourcesBody.createDiv({
        cls: [ERT_CLASSES.PREVIEW_FRAME, ERT_CLASSES.STACK, 'ert-previewFrame--flush'],
        attr: { 'data-preview': 'inquiry-books-for-inquiry' }
    });
    const booksForInquiryHeader = booksForInquiryPreview.createDiv({
        cls: ['ert-previewFrame__header', ERT_CLASSES.INLINE]
    });
    const booksForInquiryTitleWrap = booksForInquiryHeader.createDiv({ cls: ERT_CLASSES.STACK });
    booksForInquiryTitleWrap.createDiv({
        cls: 'ert-settings-inquiry-bookTitle',
        text: t('settings.inquiry.booksForInquiry.name')
    });
    booksForInquiryTitleWrap.createDiv({
        cls: 'setting-item-description',
        text: t('ui.inquirySection.sequence')
    });
    const manageBooksBtn = withAccessibleLabel(booksForInquiryHeader.createEl('button', {
        text: t('ui.inquirySection.books'),
        attr: { type: 'button' }
    }), t('settings.inquiry.booksForInquiry.ariaLabel'));
    plugin.registerDomEvent(manageBooksBtn, 'click', (evt) => {
        evt.preventDefault();
        plugin.settingsTab?.revealSettingsSection('core', 'general', { force: true });
    });
    const booksForInquiryList = booksForInquiryPreview.createDiv({
        cls: ['ert-controlGroup', 'ert-controlGroup--inquiry-books']
    });

    const rules = disclosure(t('ui.inquirySection.rules'));
    rules.panel.setAttribute('data-ert-role', 'inquiry-setting:material-rules');
    rules.panel.createDiv({ cls: 'setting-item-description', text: t('settings.inquiry.materialRules.desc') });
    const folders = disclosure(t('settings.inquiry.scanRoots.name'));
    const corpus = disclosure(t('ui.inquirySection.thresholds'));
    const scanRootsSetting = new Settings(folders.panel).setDesc(t('settings.inquiry.scanRoots.desc'));
    scanRootsSetting.settingEl.setAttribute('data-ert-role', 'inquiry-setting:scan-roots');
    scanRootsSetting.settingEl.classList.add(ERT_CLASSES.ROW, 'ert-row--stack');

    const scanRootsText = new TextAreaComponent(scanRootsSetting.controlEl);
    scanRootsText.setValue(listToText(inquirySources.scanRoots));
    scanRootsText.setPlaceholder(t('settings.inquiry.scanRoots.placeholder'));
    scanRootsText.inputEl.rows = 3;
    scanRootsText.inputEl.addClass('ert-textarea--wide');
    scanRootsText.inputEl.addClass('mod-styled-scrollbar');
    scanRootsInput = scanRootsText;
    const autoResizeScanRootsInput = () => autoResizeTextAreaRows(scanRootsText.inputEl, 3);
    folders.panel.ontoggle = autoResizeScanRootsInput;
    autoResizeScanRootsInput();

    plugin.registerDomEvent(scanRootsText.inputEl, 'input', () => {
        autoResizeScanRootsInput();
    });

    plugin.registerDomEvent(scanRootsText.inputEl, 'blur', () => {
        const nextRoots = parseScanRootInput(scanRootsText.getValue());
        applyScanRoots(nextRoots);
    });

    const scanRootActions = scanRootsSetting.controlEl.createDiv({
        cls: [ERT_CLASSES.INLINE, 'ert-actions', 'ert-preset-controls']
    });
    const MAX_SCAN_PRESET_CHECK_ROOTS = 5000;
    const isScanPresetCovered = (presetRoots: string[], selectedRoots: string[]): boolean => {
        const normalizedPreset = normalizeScanRootPatterns(presetRoots);
        const normalizedSelected = normalizeScanRootPatterns(selectedRoots);
        if (!normalizedPreset.length || !normalizedSelected.length) return false;
        const selectedSet = new Set(normalizedSelected);
        if (normalizedPreset.every(root => selectedSet.has(root))) return true;

        const presetResolved = resolveScanRoots(normalizedPreset, plugin.app.vault, MAX_SCAN_PRESET_CHECK_ROOTS).resolvedRoots;
        if (!presetResolved.length) return false;
        const selectedResolved = resolveScanRoots(normalizedSelected, plugin.app.vault, MAX_SCAN_PRESET_CHECK_ROOTS).resolvedRoots;
        if (!selectedResolved.length) return false;
        const selectedResolvedSet = new Set(selectedResolved);
        return presetResolved.every(root => selectedResolvedSet.has(root));
    };

    const addScanRootToggle = (
        label: string,
        resolveRoots: () => string[],
        emptyNotice?: string
    ) => {
        const btn = scanRootActions.createEl('button', {
            text: label,
            attr: { type: 'button' }
        });
        const syncButtonState = () => {
            const roots = normalizeScanRootPatterns(resolveRoots());
            const hasRoots = roots.length > 0;
            const selectedRoots = normalizeScanRootPatterns(inquirySources.scanRoots || []);
            const rootSet = new Set(selectedRoots);
            const explicitlyActive = hasRoots && roots.every(root => rootSet.has(root));
            const isActive = explicitlyActive || (hasRoots && isScanPresetCovered(roots, selectedRoots));
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            btn.disabled = !hasRoots;
        };
        plugin.registerDomEvent(btn, 'click', (evt) => {
            evt.preventDefault();
            const roots = normalizeScanRootPatterns(resolveRoots());
            if (!roots.length) {
                if (emptyNotice) new Notice(emptyNotice);
                return;
            }
            const rootSet = new Set(normalizeScanRootPatterns(inquirySources.scanRoots || []));
            const explicitlyActive = roots.every(root => rootSet.has(root));
            if (explicitlyActive) {
                roots.forEach(root => rootSet.delete(root));
            } else {
                roots.forEach(root => rootSet.add(root));
            }
            applyScanRoots(Array.from(rootSet));
        });
        scanRootActionSyncers.push(syncButtonState);
        syncButtonState();
    };

    addScanRootToggle(t('settings.inquiry.scanRoots.characterFolder'), () => ['/Character/']);
    addScanRootToggle(t('settings.inquiry.scanRoots.placeFolder'), () => ['/Place/']);
    addScanRootToggle(t('settings.inquiry.scanRoots.commonSupportFolders'), () => ['/Character/', '/Place/', '/Lore/', '/Research/']);

    let resolvedRootCache: { signature: string; resolvedRoots: string[] } | null = null;
    let scanId = 0;
    let disposed = false;

    const presetSetting = new Settings(sourcesBody)
        .setName(t('ui.inquirySection.preset'))
        .setDesc(t('settings.inquiry.presets.desc'));
    sourcesBody.insertBefore(presetSetting.settingEl, rules.panel);
    presetSetting.settingEl.setAttribute('data-ert-role', 'inquiry-setting:class-presets');
    presetSetting.settingEl.addClass('ert-settings-inquiry-preset');
    const presetControls = presetSetting.controlEl.createDiv({ cls: [ERT_CLASSES.INLINE, 'ert-preset-controls'] });
    const presetButtons = new Map<InquirySourcesPreset, HTMLButtonElement>();

    const inferPresetFromClasses = (classes: InquiryClassConfig[] | undefined): InquirySourcesPreset | null => {
        if (!classes || !classes.length) return null;
        const byName = new Map<string, InquiryClassConfig>();
        classes.forEach(config => {
            const className = config.className.toLowerCase();
            byName.set(className, normalizeClassContribution({
                className,
                enabled: !!config.enabled,
                bookScope: normalizeMaterialMode(config.bookScope, className),
                sagaScope: normalizeMaterialMode(config.sagaScope, className),
                referenceScope: normalizeMaterialMode(config.referenceScope, className)
            }));
        });

        const matchesPreset = (preset: InquirySourcesPreset): boolean => {
            return Array.from(byName.keys()).every(className => {
                const current = byName.get(className) ?? defaultClassConfig(className);
                const expected = buildPresetClassConfig(current, preset);
                return current.enabled === expected.enabled
                    && current.bookScope === expected.bookScope
                    && current.sagaScope === expected.sagaScope
                    && current.referenceScope === expected.referenceScope;
            });
        };

        for (const preset of PRESET_MATCH_ORDER) {
            if (matchesPreset(preset)) return preset;
        }
        return null;
    };

    const syncPresetButtons = () => {
        const activePreset = inferPresetFromClasses(inquirySources.classes);
        presetButtons.forEach((button, key) => {
            const isActive = activePreset === key;
            button.classList.toggle('is-active', isActive);
            button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    };

    const addPresetButton = (preset: InquirySourcesPreset, label: string) => {
        const btn = presetControls.createEl('button', {
            text: label,
            attr: { type: 'button' }
        });
        plugin.registerDomEvent(btn, 'click', (evt) => {
            evt.preventDefault();
            applyPreset(preset);
        });
        presetButtons.set(preset, btn);
    };

    addPresetButton('default', t('settings.inquiry.presets.default'));
    addPresetButton('light', t('settings.inquiry.presets.light'));
    addPresetButton('deep', t('settings.inquiry.presets.deep'));

    const tableCard = rules.panel.createDiv({ attr: { 'data-ert-role': 'inquiry-setting:class-scope' } });
    const classTableWrap = tableCard.createDiv({
        cls: ['ert-controlGroup', 'ert-controlGroup--class-scope', 'ert-controlGroup--inquiry-material-rules']
    });

    const scanInquiryClasses = async (
        roots: string[],
        includePath?: (path: string) => boolean,
        containerCandidates: InquiryResolvedBook[] = []
    ): Promise<{
        discoveredCounts: Record<string, number>;
        discoveredClasses: string[];
        containerClassCounts: Record<string, Record<string, number>>;
        classSources: Record<string, Set<string>>;
    }> => {
        if (!roots.length) {
            return { discoveredCounts: {}, discoveredClasses: [], containerClassCounts: {}, classSources: {} };
        }
        const discoveredCounts: Record<string, number> = {};
        const classSources: Record<string, Set<string>> = {};
        const containerClassCounts: Record<string, Record<string, number>> = {};
        containerCandidates.forEach(candidate => {
            containerClassCounts[candidate.rootPath] = {};
        });
        const files = plugin.app.vault.getMarkdownFiles();
        const resolvedVaultRoots = roots;

        const inRoots = (path: string) => {
            return resolvedVaultRoots.some(root => !root || path === root || path.startsWith(`${root}/`));
        };

        const matchingRoot = (path: string): string | undefined => {
            return resolvedVaultRoots.find(root => root && path.startsWith(`${root}/`));
        };

        files.forEach(file => {
            if (!inRoots(file.path)) return;
            const cache = plugin.app.metadataCache.getFileCache(file);
            const frontmatter = cache?.frontmatter;
            if (!frontmatter) return;
            const normalized = normalizeFrontmatterKeys(frontmatter, getActiveFrontmatterMappings(plugin.settings));
            const rawClass = normalized['Class'];
            if (!rawClass) return;
            const values = Array.isArray(rawClass) ? rawClass : [rawClass];
            const ownerContainer = containerCandidates.length
                ? findInquiryBookForPath(file.path, containerCandidates)
                : undefined;
            const includeInDiscoveredCounts = !includePath || includePath(file.path);
            const root = matchingRoot(file.path);
            values.forEach(value => {
                const name = typeof value === 'string' ? value.trim() : String(value).trim();
                if (!name) return;
                const key = name.toLowerCase();
                if (includeInDiscoveredCounts) {
                    discoveredCounts[key] = (discoveredCounts[key] || 0) + 1;
                    if (root) {
                        (classSources[key] ||= new Set()).add(toDisplayRoot(root));
                    }
                }
                if (ownerContainer?.rootPath) {
                    const bucket = containerClassCounts[ownerContainer.rootPath] || {};
                    bucket[key] = (bucket[key] || 0) + 1;
                    containerClassCounts[ownerContainer.rootPath] = bucket;
                }
            });
        });

        return {
            discoveredCounts,
            discoveredClasses: Object.keys(discoveredCounts).sort(),
            containerClassCounts,
            classSources
        };
    };

    const renderClassTable = (configs: InquiryClassConfig[], counts: Record<string, number>, classSources?: Record<string, Set<string>>) => {
        // Build into a temporary container then replace in one go to avoid empty-then-rebuild flicker.
        const container = classTableWrap.ownerDocument.win.createDiv();
        container.className = classTableWrap.className;
        const buildRow = (extraClasses: string[] = []) =>
            container.createDiv({ cls: ['ert-controlGroup__row', ...extraClasses] });

        const header = buildRow(['ert-controlGroup__row--header']);
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.classTable.enabled') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.classTable.class') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.classTable.book') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.classTable.saga') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.classTable.reference') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.classTable.matches') });

        configs.forEach(config => {
            const row = buildRow(['ert-controlGroup__row--card']);
            const rowDisabled = !config.enabled;
            row.toggleClass('is-disabled', rowDisabled);
            const enabledCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
            const enabledToggle = enabledCell.createEl('input', { type: 'checkbox' });
            setAccessibleLabel(enabledToggle, config.className);
            enabledToggle.checked = config.enabled;
            plugin.registerDomEvent(enabledToggle, 'change', () => {
                inquirySources = {
                    ...inquirySources,
                    preset: undefined,
                    classes: (inquirySources.classes || []).map(entry =>
                        entry.className === config.className ? { ...entry, enabled: enabledToggle.checked } : entry
                    )
                };
                void refreshClassScan();
            });

            const nameCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
            nameCell.createEl('strong', { text: config.className });
            const sources = classSources?.[config.className];
            if (sources?.size) {
                const sourceLabel = Array.from(sources).sort().join(', ');
                nameCell.createSpan({
                    cls: 'ert-controlGroup__cell--meta ert-controlGroup__cell--faint',
                    text: t('ui.inquirySection.classSourceMeta', { sources: sourceLabel })
                });
            }

            const isSynopsisCapable = isSynopsisCapableClass(config.className);
            const isReference = !isSynopsisCapable;

            // Size must match --class-scope grid columns: repeat(3, minmax(var(--ert-input-width-sm), max-content))
            const buildScopeSelect = (
                cell: HTMLElement,
                value: SceneInclusion,
                disabled: boolean,
                modes: SceneInclusion[],
                onChange: (next: SceneInclusion) => void
            ) => {
                const select = cell.createEl('select', { cls: 'ert-input ert-input--sm' });
                modes.forEach(mode => {
                    select.createEl('option', { value: mode, text: getContributionLabel(mode) });
                });
                const heading = header.children[row.children.length - 1]?.textContent;
                setAccessibleLabel(select, [config.className, heading].join(' · '));
                select.value = value;
                select.disabled = disabled;
                plugin.registerDomEvent(select, 'change', () => {
                    onChange(select.value as SceneInclusion);
                });
            };

            const updateClassConfig = (patch: Partial<InquiryClassConfig>) => {
                inquirySources = {
                    ...inquirySources,
                    preset: undefined,
                    classes: (inquirySources.classes || []).map(entry =>
                        entry.className === config.className ? normalizeClassContribution({ ...entry, ...patch }) : entry
                    )
                };
                void refreshClassScan();
            };

            const bookCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
            if (!isSynopsisCapable) {
                bookCell.createSpan({ cls: 'ert-controlGroup__cell--meta', text: '—' });
            } else {
                buildScopeSelect(
                    bookCell,
                    normalizeContributionMode(config.bookScope, config.className),
                    rowDisabled,
                    getContributionModesForClass(config.className),
                    (next) => {
                        updateClassConfig({ bookScope: normalizeContributionMode(next, config.className) });
                    }
                );
            }

            const sagaCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
            if (!isSynopsisCapable) {
                sagaCell.createSpan({ cls: 'ert-controlGroup__cell--meta', text: '—' });
            } else {
                buildScopeSelect(
                    sagaCell,
                    normalizeContributionMode(config.sagaScope, config.className),
                    rowDisabled,
                    getContributionModesForClass(config.className),
                    (next) => {
                        updateClassConfig({ sagaScope: normalizeContributionMode(next, config.className) });
                    }
                );
            }

            const referenceCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
            if (isReference) {
                buildScopeSelect(
                    referenceCell,
                    normalizeContributionMode(config.referenceScope, config.className),
                    rowDisabled,
                    getContributionModesForClass(config.className),
                    (next) => {
                        updateClassConfig({ referenceScope: normalizeContributionMode(next, config.className) });
                    }
                );
            } else {
                referenceCell.createSpan({ cls: 'ert-controlGroup__cell--meta', text: '—' });
            }

            const countCell = row.createDiv({
                cls: ['ert-controlGroup__cell', 'ert-controlGroup__cell--meta', 'ert-controlGroup__cell--mono']
            });
            const count = counts[config.className] ?? 0;
            countCell.setText(t('settings.inquiry.classTable.matchCount', { count }));
            if (!count) {
                countCell.addClass('ert-controlGroup__cell--faint');
            }

            setTooltip(nameCell, config.className);
            Array.from(row.children).forEach((cell, index) => {
                cell.setAttribute('data-label', header.children[index]?.textContent ?? '');
            });
        });

        classTableWrap.replaceChildren(...Array.from(container.children));
    };

    const applyPreset = (preset: InquirySourcesPreset) => {
        const nextClasses = (inquirySources.classes || []).map(config => buildPresetClassConfig(config, preset));
        inquirySources = {
            ...inquirySources,
            preset,
            classes: nextClasses
        };
        syncPresetButtons();
        void refreshClassScan();
    };
    syncPresetButtons();

    const getInquiryBookStatus = (classCounts: Record<string, number>) => {
        const sceneCount = classCounts.scene || 0;
        const outlineCount = classCounts.outline || 0;
        if (inquirySourcesReady(classCounts, inquirySources.classes ?? [])) {
            return { label: t('settings.inquiry.bookStatus.ready'), cls: 'ert-controlGroup__status--ready' };
        }
        if (sceneCount <= 0 && outlineCount <= 0) {
            return { label: t('settings.inquiry.bookStatus.missingScenesAndOutline'), cls: 'ert-controlGroup__status--warning' };
        }
        if (sceneCount <= 0) {
            return { label: t('settings.inquiry.bookStatus.missingScenes'), cls: 'ert-controlGroup__status--warning' };
        }
        if (!inquirySources.classes?.some(rule => rule.className === 'scene' && rule.enabled && rule.bookScope !== 'excluded')) {
            return { label: t('ui.inquirySection.sceneRule'), cls: 'ert-controlGroup__status--warning' };
        }
        return { label: t('settings.inquiry.bookStatus.missingOutline'), cls: 'ert-controlGroup__status--warning' };
    };

    const renderBooksForInquiry = (
        resolution: InquiryBookResolution,
        containerClassCounts: Record<string, Record<string, number>>
    ) => {
        const container = booksForInquiryList.ownerDocument.win.createDiv();
        container.className = booksForInquiryList.className;
        const header = container.createDiv({ cls: ['ert-controlGroup__row', 'ert-controlGroup__row--header'] });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.booksTable.sequence') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.booksTable.book') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.booksTable.detectedMaterial') });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.booksTable.status') });

        if (!resolution.candidates.length) {
            const emptyRow = container.createDiv({ cls: ['ert-controlGroup__row', 'ert-controlGroup__row--card'] });
            emptyRow.createDiv({
                cls: ['ert-controlGroup__cell', 'ert-controlGroup__cell--faint', 'ert-controlGroup__cell--span'],
                text: t('settings.inquiry.booksTable.empty')
            });
        } else {
            resolution.candidates.forEach(book => {
                const row = container.createDiv({ cls: ['ert-controlGroup__row', 'ert-controlGroup__row--card'] });
                const sequenceCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
                sequenceCell.createSpan({
                    cls: 'ert-controlGroup__sequenceBadge',
                    text: t('ui.inquirySection.bookSequenceBadge', { number: book.bookNumber ?? '?' })
                });

                const managerMatch = (plugin.settings.books || []).find(entry =>
                    normalizePath((entry.sourceFolder || '').trim()) === normalizePath(book.rootPath)
                );
                const bookCell = row.createDiv({ cls: ['ert-controlGroup__cell', 'ert-controlGroup__cell--stack'] });
                bookCell.createEl('strong', {
                    cls: 'ert-controlGroup__containerTitle',
                    text: managerMatch?.title?.trim() || (toDisplayRoot(book.rootPath).split('/').filter(Boolean).pop() || toDisplayRoot(book.rootPath))
                });
                bookCell.createDiv({
                    cls: ['ert-controlGroup__cell--meta', 'ert-controlGroup__cell--mono'],
                    text: toDisplayRoot(book.rootPath)
                });

                const counts = containerClassCounts[book.rootPath] || {};
                const sceneCount = counts.scene || 0;
                const outlineCount = counts.outline || 0;
                const countsCell = row.createDiv({ cls: ['ert-controlGroup__cell', 'ert-controlGroup__cell--meta'] });
                countsCell.setText(t('settings.inquiry.booksTable.materialCounts', { sceneCount, outlineCount }));

                const status = getInquiryBookStatus(counts);
                const statusCell = row.createDiv({ cls: 'ert-controlGroup__cell' });
                const statusText = statusCell.createSpan({ text: status.label });
                statusText.addClass('ert-controlGroup__status', status.cls);
            });
        }

        booksForInquiryList.replaceChildren(...Array.from(container.children));
    };

    const applyScanRoots = (nextRoots: string[]) => {
        const normalized = nextRoots.length ? normalizeScanRootPatterns(nextRoots) : [];
        inquirySources = { ...inquirySources, scanRoots: normalized };
        scanRootsInput?.setValue(listToText(normalized));
        autoResizeScanRootsInput();
        scanRootActionSyncers.forEach(sync => sync());
        resolvedRootCache = null;

        void refreshClassScan();
    };

    const refreshClassScan = async () => {
        const id = ++scanId;
        const rawRoots = inquirySources.scanRoots || [];
        const scanRoots = normalizeScanRootPatterns(rawRoots);
        const signature = scanRoots.join('|');
        if (!resolvedRootCache || resolvedRootCache.signature !== signature) {
            if (!scanRoots.length) {
                resolvedRootCache = { signature, resolvedRoots: [] };
            } else {
                const resolved = resolveScanRoots(scanRoots, plugin.app.vault, MAX_RESOLVED_SCAN_ROOTS);
                resolvedRootCache = {
                    signature,
                    resolvedRoots: resolved.resolvedRoots
                };
                if (resolved.totalMatches > MAX_RESOLVED_SCAN_ROOTS) {
                    new Notice(t('settings.inquiry.scanRoots.tooManyFolders', { count: resolved.totalMatches }));
                }
            }
        }
        const rootResolution = resolveInquirySourceRoots(plugin.app.vault, {
            scanRoots: rawRoots,
            resolvedScanRoots: resolvedRootCache.resolvedRoots
        }, plugin.settings.books);
        const { resolvedVaultRoots, supportVaultRoots, bookVaultRoots } = rootResolution;
        const bookResolution = resolveBookManagerInquiryBooks(plugin.settings.books);

        // Full scan (book + support roots) — used for book inventory and total counts.
        const fullScan = await scanInquiryClasses(
            resolvedVaultRoots,
            undefined,
            bookResolution.candidates
        );
        // Support-only scan — classes discovered only in configured support folders.
        // Subtract book roots so book-internal classes (beat, backdrop, etc.) never enter the rules table.
        const bookRootSet = new Set(bookVaultRoots);
        const exclusiveSupportRoots = supportVaultRoots.filter(root => !bookRootSet.has(root));
        const supportScan = await scanInquiryClasses(exclusiveSupportRoots);

        if (disposed || id !== scanId) return;
        // Rules table: core classes (scene/outline) + genuinely discovered support classes.
        const rulesClasses = Array.from(new Set([
            ...CORE_CLASSES,
            ...supportScan.discoveredClasses
        ]));
        // Counts: support classes use support counts; core classes backfill from full scan.
        const rulesCounts: Record<string, number> = { ...supportScan.discoveredCounts };
        for (const core of CORE_CLASSES) {
            if (fullScan.discoveredCounts[core] && !rulesCounts[core]) {
                rulesCounts[core] = fullScan.discoveredCounts[core];
            }
        }

        const merged = mergeClassConfigs(inquirySources.classes || [], rulesClasses);
        const effectivePreset = inquirySources.preset ?? inferPresetFromClasses(merged) ?? undefined;
        const scanned: InquirySourcesSettings = {
            preset: effectivePreset,
            scanRoots: rawRoots,
            bookInclusion: {},
            classScope: ['/'],
            classes: merged,
            classCounts: rulesCounts,
            resolvedScanRoots: rootResolution.supportResolvedRoots,
            lastScanAt: new Date().toISOString()
        };
        // Every draw of Settings scans. Save only what is new: a save on every
        // draw rewrites data.json, which can make Obsidian draw Settings again.
        const changed = inquirySourcesContent(scanned) !== inquirySourcesContent(plugin.settings.inquirySources);
        inquirySources = changed ? scanned : { ...scanned, lastScanAt: plugin.settings.inquirySources?.lastScanAt };
        plugin.settings.inquirySources = inquirySources;
        renderClassTable(merged, rulesCounts, supportScan.classSources);
        syncPresetButtons();
        renderBooksForInquiry(bookResolution, fullScan.containerClassCounts);
        rules.detail.setText(t('ui.inquirySection.enabled', { count: merged.filter(item => item.enabled).length, total: merged.length }));
        folders.detail.setText(rawRoots.length > 1 ? t('ui.inquirySection.folders', { count: rawRoots.length })
            : rawRoots[0] || t('ui.inquirySection.noFolders'));
        const active = getActiveBook(plugin.settings);
        const path = active?.sourceFolder?.trim();
        const inventory = path && fullScan.containerClassCounts[normalizePath(path)];
        const status = inventory ? getInquiryBookStatus(inventory) : undefined;
        const ready = inquirySourcesReady(inventory || {}, merged);
        const label = status?.label ?? t('ui.inquirySection.setup');
        drawHeader(ready ? t('ui.inquirySection.ready') : label, ready ? 'ok' : 'warn');
        warning.empty();
        if (!ready) setIcon(warning, 'alert-triangle');
        show(inquiryWorkspace(session.workspace, ready));
        // Lay out the book list above the deep-link targets before waiting on disk.
        if (changed) {
            await plugin.saveSettings();
            plugin.getInquiryService().notifySourcesSettingsChanged();
        }
    };

    const reveal = (target: InquirySettingsTarget) => {
        select('sources');
        const element = sourcesBody.querySelector<HTMLElement>(`[data-ert-role="inquiry-setting:${target}"]`) ?? sourcesBody;
        const panel = element.closest('details');
        if (panel) panel.open = true;
        window.requestAnimationFrame(() => {
            if (disposed || sourcesBody.hidden) return;
            element.scrollIntoView({ block: 'start' });
            element.tabIndex = -1;
            element.focus({ preventScroll: true });
        });
    };

    const renderCorpusCcSettings = (targetEl: HTMLElement) => {
        const thresholdDefaults = normalizeCorpusThresholds(plugin.settings.inquiryCorpusThresholds);
        plugin.settings.inquiryCorpusThresholds = thresholdDefaults;

        const corpusPanel = targetEl.createDiv();
        const updateSummary = () => corpus.detail.setText(t('ui.inquirySection.words', {
            empty: thresholdDefaults.emptyMax, sketchy: thresholdDefaults.sketchyMin,
            medium: thresholdDefaults.mediumMin, substantive: thresholdDefaults.substantiveMin
        }));
        updateSummary();
        corpusPanel.createDiv({ cls: 'setting-item-description', text: t('settings.inquiry.corpus.desc') });

        const table = corpusPanel.createDiv({ cls: ['ert-controlGroup', 'ert-controlGroup--corpus'] });

        const header = table.createDiv({ cls: ['ert-controlGroup__row', 'ert-controlGroup__row--header'] });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.corpusTable.tier') });
        header.createDiv({ cls: 'ert-controlGroup__cell' });
        header.createDiv({ cls: 'ert-controlGroup__cell', text: t('settings.inquiry.corpusTable.threshold') });
        header.createDiv({ cls: 'ert-controlGroup__cell' });

        const doc = table.ownerDocument;
        const inputs: Record<keyof InquiryCorpusThresholds, HTMLInputElement> = {
            emptyMax: doc.win.createEl('input'),
            sketchyMin: doc.win.createEl('input'),
            mediumMin: doc.win.createEl('input'),
            substantiveMin: doc.win.createEl('input')
        };

        const renderRow = (label: string, key: keyof InquiryCorpusThresholds, operator = '>=') => {
            const row = table.createDiv({ cls: ['ert-controlGroup__row', 'ert-controlGroup__row--card'] });
            row.createDiv({ cls: 'ert-controlGroup__cell', text: label });
            row.createDiv({
                cls: ['ert-controlGroup__cell', 'ert-controlGroup__cell--meta', 'ert-controlGroup__cell--mono'],
                text: operator
            });
            const cell = row.createDiv({ cls: 'ert-controlGroup__cell' });
            const input = inputs[key];
            input.type = 'number';
            input.min = '0';
            input.step = '1';
            input.value = String(thresholdDefaults[key]);
            input.classList.add('ert-input--sm');
            cell.appendChild(input);
            setAccessibleLabel(input, label);
        };

        new ButtonComponent(corpusPanel).setButtonText(t('ui.inquirySection.reset'))
            .onClick(() => commitThresholds(normalizeCorpusThresholds(DEFAULT_SETTINGS.inquiryCorpusThresholds)));

        renderRow(t('settings.inquiry.corpusTier.empty'), 'emptyMax', '<=');
        renderRow(t('settings.inquiry.corpusTier.sketchy'), 'sketchyMin');
        renderRow(t('settings.inquiry.corpusTier.medium'), 'mediumMin');
        renderRow(t('settings.inquiry.corpusTier.substantive'), 'substantiveMin');

        const syncInputs = (values: InquiryCorpusThresholds) => {
            (Object.keys(inputs) as Array<keyof InquiryCorpusThresholds>).forEach(key => {
                inputs[key].value = String(values[key]);
            });
        };

        const commitThresholds = async (next: InquiryCorpusThresholds) => {
            const error = validateCorpusThresholds(next);
            if (error) {
                new Notice(error);
                syncInputs(thresholdDefaults);
                return;
            }
            (Object.keys(next) as Array<keyof InquiryCorpusThresholds>).forEach(key => {
                thresholdDefaults[key] = next[key];
            });
            plugin.settings.inquiryCorpusThresholds = { ...next };
            await plugin.saveSettings();
            syncInputs(next);
            updateSummary();
        };

        (Object.keys(inputs) as Array<keyof InquiryCorpusThresholds>).forEach(key => {
            const input = inputs[key];
            plugin.registerDomEvent(input, 'blur', () => {
                const next = {
                    ...thresholdDefaults,
                    [key]: Number(input.value)
                };
                void commitThresholds(next);
            });
        });

    };

    renderCorpusCcSettings(corpus.panel);
    new Settings(sourcesBody)
        .setName(t('inquiry.settingsExtra.autopopulateName'))
        .setDesc(t('ui.inquirySection.pending'))
        .addToggle(toggle => {
            toggle.setValue(plugin.settings.inquiryActionNotesAutoPopulate ?? false);
            toggle.onChange(async (value) => {
                plugin.settings.inquiryActionNotesAutoPopulate = value;
                await plugin.saveSettings();
            });
        });

    void refreshClassScan();
    return {
        reveal,
        refresh: () => { if (!disposed) void refreshClassScan(); },
        dispose: () => { disposed = true; }
    };
}
