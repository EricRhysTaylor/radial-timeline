import { setAccessibleLabel, setTooltip } from '../../utils/domTooltip';
import { buildPresetClassConfig } from './inquiry/sourcePresets';
import { renderInstrumentHeader } from '../../ui/ErtModal';
import { docsUrl } from '../../utils/docsUrl';
import { getActiveBook } from '../../utils/books';
import { renderQuestionLibrary, type QuestionSession } from './inquiry/questionLibrary';
import { App, ButtonComponent, Component, Setting as Settings, TextAreaComponent, normalizePath, Notice, setIcon } from 'obsidian';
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

export const normalizeCorpusThresholds = (raw?: InquiryCorpusThresholds): InquiryCorpusThresholds => {
    const fallback = DEFAULT_SETTINGS.inquiryCorpusThresholds || {
        emptyMax: 10,
        sketchyMin: 11,
        mediumMin: 300,
        substantiveMin: 1000
    };
    const emptyMax = Number.isFinite(raw?.emptyMax ?? fallback.emptyMax)
        ? Number(raw?.emptyMax ?? fallback.emptyMax)
        : fallback.emptyMax;
    const mediumMin = Number.isFinite(raw?.mediumMin ?? fallback.mediumMin)
        ? Number(raw?.mediumMin ?? fallback.mediumMin)
        : fallback.mediumMin;
    const substantiveMin = Number.isFinite(raw?.substantiveMin ?? fallback.substantiveMin)
        ? Number(raw?.substantiveMin ?? fallback.substantiveMin)
        : fallback.substantiveMin;
    // Four contiguous tiers share three boundaries; Sketchy spans (emptyMax + 1) through (mediumMin - 1).
    const sketchyMin = Math.max(0, emptyMax) + 1;
    return { emptyMax, sketchyMin, mediumMin, substantiveMin };
};

export const validateCorpusThresholds = (next: InquiryCorpusThresholds): string | null => {
    if (!Number.isInteger(next.emptyMax) || next.emptyMax < 0) return t('settings.inquiry.corpus.errorEmptyMax');
    if (!Number.isInteger(next.mediumMin) || next.mediumMin <= next.emptyMax + 1) {
        return t('ui.inquirySection.errorMediumAboveEmpty');
    }
    if (!Number.isInteger(next.substantiveMin) || next.substantiveMin <= next.mediumMin) {
        return t('settings.inquiry.corpus.errorSubstantiveMin');
    }
    return null;
};

/** Live readable summary of active Book, Saga, and support-class rules shown on the Material preset row. */
export const describeMaterialRulesSummary = (classes: InquiryClassConfig[] | undefined): string => {
    const list = classes ?? [];
    const byName = new Map(list.map(entry => [entry.className.toLowerCase(), entry]));
    const scene = byName.get('scene');
    const outline = byName.get('outline');
    const scenePart = scene && scene.enabled && (scene.bookScope !== 'excluded' || scene.sagaScope !== 'excluded')
        ? t('ui.inquirySection.presetSummaryScene', {
            book: getContributionLabel(normalizeContributionMode(scene.bookScope, 'scene')),
            saga: getContributionLabel(normalizeContributionMode(scene.sagaScope, 'scene'))
        })
        : t('ui.inquirySection.presetSummarySceneOff');
    const outlinePart = outline && outline.enabled && (outline.bookScope !== 'excluded' || outline.sagaScope !== 'excluded')
        ? t('ui.inquirySection.presetSummaryOutline', {
            book: getContributionLabel(normalizeContributionMode(outline.bookScope, 'outline')),
            saga: getContributionLabel(normalizeContributionMode(outline.sagaScope, 'outline'))
        })
        : t('ui.inquirySection.presetSummaryOutlineOff');
    const supportCount = list.filter(
        entry => !isSynopsisCapableClass(entry.className) && entry.enabled && entry.referenceScope !== 'excluded'
    ).length;
    const supportPart = supportCount === 0
        ? t('ui.inquirySection.noFolders')
        : supportCount === 1
            ? t('ui.inquirySection.presetSummarySupportOne')
            : t('ui.inquirySection.presetSummarySupportMany', { count: supportCount });
    return [scenePart, outlinePart, supportPart].join(' · ');
};

/** Quiet header when healthy (matching Core and Social); tag appears only when setup or AI needs attention. */
export function inquiryHeaderTag(
    ready: boolean,
    statusLabel: string,
    aiEnabled: boolean
): { text: string; tone: 'warn' | 'neutral'; icon?: string } | undefined {
    if (!ready) {
        return { text: statusLabel, tone: 'warn', icon: 'alert-triangle' };
    }
    if (!aiEnabled) {
        return { text: t('ui.inquirySection.aiOff'), tone: 'neutral' };
    }
    return undefined;
}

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

export type InquiryBookStatusAction = 'none' | 'class-rules' | 'manage-books';

export interface InquiryBookStatusInfo {
    label: string;
    ready: boolean;
    action: InquiryBookStatusAction;
}

export function inquiryBookStatus(
    classCounts: Record<string, number>,
    rules: InquiryClassConfig[]
): InquiryBookStatusInfo {
    const sceneCount = classCounts.scene || 0;
    const outlineCount = classCounts.outline || 0;
    const outlineIncluded = rules.some(rule => rule.className === 'outline' && rule.enabled && rule.bookScope !== 'excluded');
    if (inquirySourcesReady(classCounts, rules)) {
        return { label: t('settings.inquiry.bookStatus.ready'), ready: true, action: 'none' };
    }
    if (sceneCount <= 0 && outlineIncluded && outlineCount <= 0) {
        return { label: t('settings.inquiry.bookStatus.missingScenesAndOutline'), ready: false, action: 'manage-books' };
    }
    if (sceneCount <= 0) {
        return { label: t('settings.inquiry.bookStatus.missingScenes'), ready: false, action: 'manage-books' };
    }
    if (!rules.some(rule => rule.className === 'scene' && rule.enabled && rule.bookScope !== 'excluded')) {
        return { label: t('ui.inquirySection.sceneRule'), ready: false, action: 'class-rules' };
    }
    return { label: t('settings.inquiry.bookStatus.missingOutline'), ready: false, action: 'class-rules' };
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
    const drawHeader = (tag?: { text: string; tone: 'ok' | 'warn' | 'neutral'; icon?: string }) => {
        header.empty();
        const bar = renderInstrumentHeader(header, {
            title: t('ui.inquirySection.title'),
            context: plugin.getActiveBookTitle(),
            tag,
            wikiUrl: docsUrl('Settings-Inquiry'),
            subtitle: t('ui.settingsTab.inquiryHelper')
        });
        const right = bar.querySelector<HTMLElement>('.ert-modal-header__right');
        if (right) {
            const sep = right.createSpan({ cls: 'ert-settings-inquiry-headerDot', text: '·', attr: { 'aria-hidden': 'true' } });
            const ai = right.createEl('button', {
                cls: 'ert-settings-inquiry-link',
                attr: { type: 'button' }
            });
            ai.createSpan({ text: t('ui.inquirySection.ai') });
            setIcon(ai.createSpan({ cls: 'ert-settings-inquiry-linkIcon' }), 'arrow-right');
            ai.onclick = () => plugin.settingsTab?.setActiveTab('ai');
            right.prepend(sep);
            right.prepend(ai);
        }
    };
    drawHeader();

    // Full-width underline workspace rail: Questions FIRST, Sources & corpus SECOND
    const tabsRail = containerEl.createDiv({ cls: 'ert-settings-inquiry-tabs' });
    const tabs = tabsRail.createDiv({ cls: 'ert-mini-tabs' });
    const questions = tabs.createEl('button', {
        cls: 'ert-mini-tab',
        text: t('ui.inquirySection.questions'),
        attr: { type: 'button' }
    });
    const count = questions.createSpan({ cls: 'ert-settings-inquiry-tabCount' });
    const sources = tabs.createEl('button', {
        cls: 'ert-mini-tab',
        text: t('ui.inquirySection.sources'),
        attr: { type: 'button' }
    });
    const warning = sources.createSpan({ cls: 'ert-settings-inquiry-warning' });

    const promptsBody = containerEl.createDiv({ cls: 'ert-settings-inquiry-pane' });
    const sourcesBody = containerEl.createDiv({
        cls: 'ert-settings-inquiry-pane',
        attr: { 'data-ert-role': 'inquiry-setting:sources-heading' }
    });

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

    const disclosure = (name: string, subtitle: string) => {
        const panel = sourcesBody.createEl('details', { cls: 'ert-settings-inquiry-disclosure' });
        const summary = panel.createEl('summary');
        const left = summary.createDiv({ cls: 'ert-settings-inquiry-disclosureLead' });
        const titleRow = left.createDiv({ cls: 'ert-settings-inquiry-disclosureTitle' });
        const chevron = titleRow.createSpan({ cls: 'ert-settings-inquiry-chevron', attr: { 'aria-hidden': 'true' } });
        setIcon(chevron, 'chevron-right');
        titleRow.createSpan({ text: name });
        left.createDiv({ cls: 'setting-item-description', text: subtitle });
        const detail = summary.createSpan({ cls: 'ert-settings-inquiry-disclosureMeta' });
        const body = panel.createDiv({ cls: 'ert-settings-inquiry-disclosureBody' });
        const syncChevron = () => setIcon(chevron, panel.open ? 'chevron-down' : 'chevron-right');
        panel.addEventListener('toggle', syncChevron);
        return { panel, body, detail, syncChevron };
    };

    let scanRootsInput: TextAreaComponent | null = null;
    const scanRootActionSyncers: Array<() => void> = [];
    const autoResizeTextAreaRows = (inputEl: HTMLTextAreaElement, minRows: number) => {
        const style = inputEl.ownerDocument.win.getComputedStyle(inputEl);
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

    // 1. Flush Instrument Panel section: Books for Inquiry
    const booksForInquirySection = sourcesBody.createDiv({
        cls: 'ert-settings-inquiry-books',
        attr: { 'data-preview': 'inquiry-books-for-inquiry' }
    });
    const booksForInquiryHeader = booksForInquirySection.createDiv({
        cls: 'ert-settings-inquiry-booksHeader'
    });
    const booksForInquiryInfo = booksForInquiryHeader.createDiv({ cls: 'ert-settings-inquiry-setInfo' });
    const booksForInquiryTitleRow = booksForInquiryInfo.createDiv({ cls: 'ert-settings-inquiry-titleRow' });
    booksForInquiryTitleRow.createSpan({
        cls: 'ert-settings-inquiry-rowTitle',
        text: t('settings.inquiry.booksForInquiry.name')
    });
    const booksForInquiryCount = booksForInquiryTitleRow.createSpan({
        cls: 'ert-settings-inquiry-tabCount'
    });
    booksForInquiryInfo.createDiv({
        cls: 'setting-item-description',
        text: t('ui.inquirySection.sequence')
    });
    const manageBooksBtn = booksForInquiryHeader.createEl('button', {
        cls: 'ert-settings-inquiry-link',
        attr: { type: 'button' }
    });
    manageBooksBtn.createSpan({ text: t('ui.inquirySection.books') });
    setIcon(manageBooksBtn.createSpan({ cls: 'ert-settings-inquiry-linkIcon', attr: { 'aria-hidden': 'true' } }), 'arrow-right');
    setTooltip(manageBooksBtn, t('settings.inquiry.booksForInquiry.ariaLabel'));
    setAccessibleLabel(manageBooksBtn, t('ui.inquirySection.books'));
    plugin.registerDomEvent(manageBooksBtn, 'click', (evt) => {
        evt.preventDefault();
        plugin.settingsTab?.revealSettingsSection('core', 'general', { force: true });
    });
    const booksForInquiryList = booksForInquirySection.createDiv({
        cls: 'ert-settings-inquiry-bookList'
    });

    // 2. Material preset row (segmented Default | Light | Deep + Custom badge + live summary)
    const presetRow = sourcesBody.createDiv({
        cls: 'ert-settings-inquiry-setRow ert-settings-inquiry-presetRow',
        attr: { 'data-ert-role': 'inquiry-setting:class-presets' }
    });
    const presetInfo = presetRow.createDiv({ cls: 'ert-settings-inquiry-setInfo' });
    const presetTitleRow = presetInfo.createDiv({ cls: 'ert-settings-inquiry-titleRow' });
    presetTitleRow.createSpan({ cls: 'ert-settings-inquiry-rowTitle', text: t('ui.inquirySection.preset') });
    const presetCustomBadge = presetTitleRow.createSpan({
        cls: 'ert-settings-inquiry-badge ert-settings-inquiry-badge--custom',
        text: t('ui.inquirySection.custom')
    });
    const presetSummaryEl = presetInfo.createDiv({ cls: 'setting-item-description' });
    const presetControls = presetRow.createDiv({ cls: 'ert-settings-inquiry-segmented' });
    const presetButtons = new Map<InquirySourcesPreset, HTMLButtonElement>();

    // 3. Supporting material folders disclosure (placed before Class rules so added folders feed class discovery below)
    const folders = disclosure(t('settings.inquiry.scanRoots.name'), t('ui.inquirySection.foldersSubtitle'));
    folders.body.setAttribute('data-ert-role', 'inquiry-setting:scan-roots');

    const scanRootActions = folders.body.createDiv({
        cls: 'ert-settings-inquiry-chipBar'
    });

    const scanRootsWrap = folders.body.createDiv({ cls: 'ert-settings-inquiry-textareaWrap' });
    const scanRootsText = new TextAreaComponent(scanRootsWrap);
    scanRootsText.setValue(listToText(inquirySources.scanRoots));
    scanRootsText.setPlaceholder(t('ui.inquirySection.foldersPlaceholder'));
    scanRootsText.inputEl.rows = 2;
    scanRootsText.inputEl.addClass('ert-textarea--wide', 'mod-styled-scrollbar');
    setAccessibleLabel(scanRootsText.inputEl, t('settings.inquiry.scanRoots.name'));
    scanRootsInput = scanRootsText;
    const autoResizeScanRootsInput = () => autoResizeTextAreaRows(scanRootsText.inputEl, 2);
    folders.panel.addEventListener('toggle', autoResizeScanRootsInput);
    autoResizeScanRootsInput();

    plugin.registerDomEvent(scanRootsText.inputEl, 'input', () => {
        autoResizeScanRootsInput();
    });
    plugin.registerDomEvent(scanRootsText.inputEl, 'blur', () => {
        const nextRoots = parseScanRootInput(scanRootsText.getValue());
        applyScanRoots(nextRoots);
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
            cls: 'ert-settings-inquiry-chip',
            attr: { type: 'button' }
        });
        const iconEl = btn.createSpan({ cls: 'ert-settings-inquiry-chipIcon', attr: { 'aria-hidden': 'true' } });
        btn.createSpan({ text: label });
        const syncButtonState = () => {
            const roots = normalizeScanRootPatterns(resolveRoots());
            const hasRoots = roots.length > 0;
            const selectedRoots = normalizeScanRootPatterns(inquirySources.scanRoots || []);
            const rootSet = new Set(selectedRoots);
            const explicitlyActive = hasRoots && roots.every(root => rootSet.has(root));
            const isActive = explicitlyActive || (hasRoots && isScanPresetCovered(roots, selectedRoots));
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            setIcon(iconEl, isActive ? 'check' : 'plus');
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

    // 4. Class rules disclosure
    const rules = disclosure(t('ui.inquirySection.rules'), t('ui.inquirySection.rulesSubtitle'));
    rules.panel.setAttribute('data-ert-role', 'inquiry-setting:material-rules');
    const tableCard = rules.body.createDiv({ attr: { 'data-ert-role': 'inquiry-setting:class-scope' } });
    const classTableWrap = tableCard.createDiv({
        cls: 'ert-settings-inquiry-classTable'
    });

    // 5. Corpus thresholds (CC) disclosure
    const corpus = disclosure(t('ui.inquirySection.thresholds'), t('ui.inquirySection.thresholdsSubtitle'));

    let resolvedRootCache: { signature: string; resolvedRoots: string[] } | null = null;
    let scanId = 0;
    let disposed = false;
    let classTableScope = new Component();
    classTableScope.load();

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
        presetCustomBadge.hidden = activePreset !== null;
        presetSummaryEl.setText(describeMaterialRulesSummary(inquirySources.classes));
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
        // Every rescan rebuilds these inputs, so their listeners live on a scope
        // that is dropped with the old rows, not on the plugin until unload.
        classTableScope.unload();
        classTableScope = new Component();
        classTableScope.load();
        const container = classTableWrap.ownerDocument.win.createDiv();
        const headerRow = container.createDiv({ cls: 'ert-settings-inquiry-classRow ert-settings-inquiry-classRow--header' });
        headerRow.createDiv({ cls: 'ert-settings-inquiry-classCell ert-settings-inquiry-classCell--toggle', attr: { 'aria-hidden': 'true' } });
        headerRow.createDiv({ cls: 'ert-settings-inquiry-classCell', text: t('settings.inquiry.classTable.class') });
        headerRow.createDiv({ cls: 'ert-settings-inquiry-classCell', text: t('settings.inquiry.classTable.book') });
        headerRow.createDiv({ cls: 'ert-settings-inquiry-classCell', text: t('settings.inquiry.classTable.saga') });
        headerRow.createDiv({ cls: 'ert-settings-inquiry-classCell', text: t('settings.inquiry.classTable.reference') });
        headerRow.createDiv({ cls: 'ert-settings-inquiry-classCell ert-settings-inquiry-classCell--matches', text: t('settings.inquiry.classTable.matches') });

        configs.forEach(config => {
            const rowDisabled = !config.enabled;
            const row = container.createDiv({
                cls: rowDisabled ? 'ert-settings-inquiry-classRow is-disabled' : 'ert-settings-inquiry-classRow'
            });
            const enabledCell = row.createDiv({ cls: 'ert-settings-inquiry-classCell ert-settings-inquiry-classCell--toggle' });
            const enabledToggle = enabledCell.createEl('input', { type: 'checkbox' });
            setAccessibleLabel(enabledToggle, config.className);
            enabledToggle.checked = config.enabled;
            classTableScope.registerDomEvent(enabledToggle, 'change', () => {
                inquirySources = {
                    ...inquirySources,
                    preset: undefined,
                    classes: (inquirySources.classes || []).map(entry =>
                        entry.className === config.className ? { ...entry, enabled: enabledToggle.checked } : entry
                    )
                };
                void refreshClassScan();
            });

            const nameCell = row.createDiv({ cls: 'ert-settings-inquiry-classCell ert-settings-inquiry-classCell--name' });
            nameCell.createEl('strong', { cls: 'ert-settings-inquiry-className', text: config.className });
            const discoveredIn = classSources?.[config.className];
            if (discoveredIn?.size) {
                const sourceLabel = Array.from(discoveredIn).sort().join(', ');
                nameCell.createSpan({
                    cls: 'ert-settings-inquiry-classSource',
                    text: t('ui.inquirySection.classSourceMeta', { sources: sourceLabel })
                });
            }

            const isSynopsisCapable = isSynopsisCapableClass(config.className);
            const isReference = !isSynopsisCapable;

            const buildScopeCell = (
                columnLabel: string,
                applicable: boolean,
                value: SceneInclusion,
                modes: SceneInclusion[],
                onChange: (next: SceneInclusion) => void
            ) => {
                const cell = row.createDiv({
                    cls: 'ert-settings-inquiry-classCell ert-settings-inquiry-classCell--scope',
                    attr: { 'data-label': columnLabel }
                });
                if (!applicable) {
                    cell.createSpan({ cls: 'ert-settings-inquiry-classDash', text: '—' });
                    return;
                }
                if (rowDisabled) {
                    cell.createSpan({
                        cls: 'ert-settings-inquiry-classExcluded',
                        text: getContributionLabel('excluded')
                    });
                    return;
                }
                const selectEl = cell.createEl('select', { cls: 'dropdown ert-settings-inquiry-classSelect' });
                modes.forEach(mode => {
                    selectEl.createEl('option', { value: mode, text: getContributionLabel(mode) });
                });
                setAccessibleLabel(selectEl, [config.className, columnLabel].join(' · '));
                selectEl.value = value;
                classTableScope.registerDomEvent(selectEl, 'change', () => {
                    onChange(selectEl.value as SceneInclusion);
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

            const modes = getContributionModesForClass(config.className);
            buildScopeCell(
                t('settings.inquiry.classTable.book'),
                isSynopsisCapable,
                normalizeContributionMode(config.bookScope, config.className),
                modes,
                next => updateClassConfig({ bookScope: normalizeContributionMode(next, config.className) })
            );
            buildScopeCell(
                t('settings.inquiry.classTable.saga'),
                isSynopsisCapable,
                normalizeContributionMode(config.sagaScope, config.className),
                modes,
                next => updateClassConfig({ sagaScope: normalizeContributionMode(next, config.className) })
            );
            buildScopeCell(
                t('settings.inquiry.classTable.reference'),
                isReference,
                normalizeContributionMode(config.referenceScope, config.className),
                modes,
                next => updateClassConfig({ referenceScope: normalizeContributionMode(next, config.className) })
            );

            const matchCount = counts[config.className] ?? 0;
            const matchLabel = t('settings.inquiry.classTable.matchCount', { count: matchCount });
            const countCell = row.createDiv({
                cls: 'ert-settings-inquiry-classCell ert-settings-inquiry-classCell--matches'
            });
            // The bare number sits under the Matches header. At 420 px and below the
            // header is hidden, so CSS swaps in the full "N matches" label.
            countCell.createSpan({ cls: 'ert-settings-inquiry-matchNumber', text: String(matchCount) });
            countCell.createSpan({ cls: 'ert-settings-inquiry-matchLabel', text: matchLabel });
            setTooltip(countCell, matchLabel);
            setTooltip(nameCell, config.className);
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

    const getInquiryBookStatus = (classCounts: Record<string, number>) =>
        inquiryBookStatus(classCounts, inquirySources.classes ?? []);

    const renderBooksForInquiry = (
        resolution: InquiryBookResolution,
        containerClassCounts: Record<string, Record<string, number>>
    ) => {
        const container = booksForInquiryList.ownerDocument.win.createDiv();
        const activeFolder = getActiveBook(plugin.settings)?.sourceFolder?.trim();
        const activeBookPath = activeFolder ? normalizePath(activeFolder) : '';
        booksForInquiryCount.setText(resolution.candidates.length > 0 ? String(resolution.candidates.length) : '');

        if (!resolution.candidates.length) {
            container.createDiv({
                cls: 'ert-settings-inquiry-bookEmpty',
                text: t('settings.inquiry.booksTable.empty')
            });
        } else {
            const showActiveTag = resolution.candidates.length > 1;
            resolution.candidates.forEach(book => {
                const normalizedBookPath = normalizePath(book.rootPath);
                const managerMatch = (plugin.settings.books || []).find(entry => {
                    const folder = (entry.sourceFolder || '').trim();
                    return Boolean(folder) && normalizePath(folder) === normalizedBookPath;
                });
                const isActive = showActiveTag && normalizedBookPath === activeBookPath;

                const row = container.createDiv({ cls: 'ert-settings-inquiry-bookRow' });

                row.createSpan({
                    cls: isActive ? 'ert-settings-inquiry-bookSeq is-active' : 'ert-settings-inquiry-bookSeq',
                    text: t('ui.inquirySection.bookSequenceBadge', { number: book.bookNumber ?? '?' })
                });

                const bookPath = toDisplayRoot(book.rootPath);
                const bookTitle = managerMatch?.title?.trim() || bookPath.split('/').filter(Boolean).pop() || bookPath;
                const bookMeta = row.createDiv({ cls: 'ert-settings-inquiry-bookMeta' });
                const nameRow = bookMeta.createDiv({ cls: 'ert-settings-inquiry-bookNameRow' });
                nameRow.createEl('strong', {
                    cls: 'ert-settings-inquiry-bookName',
                    text: bookTitle
                });
                if (isActive) {
                    nameRow.createSpan({
                        cls: 'ert-settings-inquiry-tabCount',
                        text: t('ui.inquirySection.activeBook')
                    });
                }
                bookMeta.createDiv({
                    cls: 'ert-settings-inquiry-bookPath',
                    text: bookPath
                });

                const counts = containerClassCounts[book.rootPath] || {};
                const sceneCount = counts.scene || 0;
                const outlineCount = counts.outline || 0;
                row.createSpan({
                    cls: 'ert-settings-inquiry-bookCounts',
                    text: t('settings.inquiry.booksTable.materialCounts', { sceneCount, outlineCount })
                });

                const status = getInquiryBookStatus(counts);
                const statusCell = row.createDiv({ cls: 'ert-settings-inquiry-bookStatusCell' });
                if (status.ready) {
                    const statusEl = statusCell.createSpan({ cls: 'ert-settings-inquiry-bookStatus is-ready' });
                    const statusIcon = statusEl.createSpan({ cls: 'ert-settings-inquiry-statusIcon', attr: { 'aria-hidden': 'true' } });
                    setIcon(statusIcon, 'check-circle-2');
                    statusEl.createSpan({ text: status.label });
                } else {
                    const statusBtn = statusCell.createEl('button', {
                        cls: 'ert-settings-inquiry-bookStatus is-warn',
                        attr: { type: 'button' }
                    });
                    const statusIcon = statusBtn.createSpan({ cls: 'ert-settings-inquiry-statusIcon', attr: { 'aria-hidden': 'true' } });
                    setIcon(statusIcon, 'alert-triangle');
                    statusBtn.createSpan({ text: status.label });
                    const actionTip = status.action === 'class-rules'
                        ? t('ui.inquirySection.fixClassRules')
                        : t('settings.inquiry.booksForInquiry.ariaLabel');
                    setTooltip(statusBtn, actionTip);
                    setAccessibleLabel(statusBtn, `${bookTitle}: ${status.label} — ${actionTip}`);
                    statusBtn.onclick = status.action === 'class-rules'
                        ? () => reveal('class-scope')
                        : () => plugin.settingsTab?.revealSettingsSection('core', 'general', { force: true });
                }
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
        const bookRootSet = new Set(bookVaultRoots);
        const exclusiveSupportRoots = supportVaultRoots.filter(root => !bookRootSet.has(root));
        const supportScan = await scanInquiryClasses(exclusiveSupportRoots);

        if (disposed || id !== scanId) return;
        const rulesClasses = Array.from(new Set([
            ...CORE_CLASSES,
            ...supportScan.discoveredClasses
        ]));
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
        const changed = inquirySourcesContent(scanned) !== inquirySourcesContent(plugin.settings.inquirySources);
        inquirySources = changed ? scanned : { ...scanned, lastScanAt: plugin.settings.inquirySources?.lastScanAt };
        plugin.settings.inquirySources = inquirySources;
        renderClassTable(merged, rulesCounts, supportScan.classSources);
        syncPresetButtons();
        renderBooksForInquiry(bookResolution, fullScan.containerClassCounts);
        rules.detail.setText(t('ui.inquirySection.enabled', {
            count: merged.filter(item => item.enabled).length,
            total: merged.length
        }));
        folders.detail.setText(rawRoots.length > 0
            ? (rawRoots.length <= 2 ? rawRoots.join(', ') : t('ui.inquirySection.folders', { count: rawRoots.length }))
            : t('ui.inquirySection.noFolders'));

        const active = getActiveBook(plugin.settings);
        const path = active?.sourceFolder?.trim();
        const inventory = path && fullScan.containerClassCounts[normalizePath(path)];
        const status = inventory ? getInquiryBookStatus(inventory) : undefined;
        const ready = status?.ready ?? false;
        const label = status?.label ?? t('ui.inquirySection.setup');
        const aiEnabled = plugin.settings.enableAiSceneAnalysis === true;
        drawHeader(inquiryHeaderTag(ready, label, aiEnabled));

        warning.empty();
        warning.hidden = ready;
        if (!ready) {
            setIcon(warning.createSpan({ cls: 'ert-settings-inquiry-warningIcon' }), 'alert-triangle');
            warning.createSpan({ text: t('ui.inquirySection.setupNeeded') });
        }
        show(inquiryWorkspace(session.workspace, ready));
        if (changed) {
            await plugin.saveSettings();
            plugin.getInquiryService().notifySourcesSettingsChanged();
        }
    };

    const reveal = (target: InquirySettingsTarget) => {
        select('sources');
        const element = sourcesBody.querySelector<HTMLElement>(`[data-ert-role="inquiry-setting:${target}"]`) ?? sourcesBody;
        const panel = element.closest('details');
        if (panel) {
            panel.open = true;
            for (const d of [folders, rules, corpus]) {
                if (d.panel === panel) d.syncChevron();
            }
        }
        sourcesBody.ownerDocument.win.requestAnimationFrame(() => {
            if (disposed || sourcesBody.hidden) return;
            element.scrollIntoView({ block: 'start' });
            element.tabIndex = -1;
            element.focus({ preventScroll: true });
        });
    };

    const renderCorpusCcSettings = (targetEl: HTMLElement) => {
        const thresholdDefaults = normalizeCorpusThresholds(plugin.settings.inquiryCorpusThresholds);
        plugin.settings.inquiryCorpusThresholds = thresholdDefaults;

        const grid = targetEl.createDiv({ cls: 'ert-settings-inquiry-tierGrid' });

        const rangeSpans = {
            empty: null as HTMLElement | null,
            sketchy: null as HTMLElement | null,
            medium: null as HTMLElement | null,
            substantive: null as HTMLElement | null
        };
        const doc = targetEl.ownerDocument;
        const inputs = {
            emptyMax: doc.win.createEl('input'),
            mediumMin: doc.win.createEl('input'),
            substantiveMin: doc.win.createEl('input')
        };

        const createTierCard = (options: {
            tone: 'empty' | 'sketchy' | 'medium' | 'substantive';
            icon: string;
            label: string;
            cutoffLabel?: string;
            inputKey?: keyof typeof inputs;
        }) => {
            const card = grid.createDiv({
                cls: `ert-settings-inquiry-tierCard ert-settings-inquiry-tierCard--${options.tone}`
            });
            const head = card.createDiv({ cls: 'ert-settings-inquiry-tierHead' });
            const iconWrap = head.createSpan({ cls: 'ert-settings-inquiry-tierIcon', attr: { 'aria-hidden': 'true' } });
            setIcon(iconWrap, options.icon);
            const meta = head.createDiv({ cls: 'ert-settings-inquiry-tierMeta' });
            meta.createDiv({ cls: 'ert-settings-inquiry-tierName', text: options.label });
            rangeSpans[options.tone] = meta.createDiv({ cls: 'ert-settings-inquiry-tierRange' });

            if (options.inputKey && options.cutoffLabel) {
                const field = card.createEl('label', { cls: 'ert-settings-inquiry-tierField' });
                field.createSpan({ cls: 'ert-settings-inquiry-tierCutoff', text: options.cutoffLabel });
                const input = inputs[options.inputKey];
                input.type = 'number';
                input.min = '0';
                input.step = '1';
                input.classList.add('ert-input', 'ert-input--sm', 'ert-settings-inquiry-tierInput');
                field.appendChild(input);
                setAccessibleLabel(input, `${options.label} · ${options.cutoffLabel}`);
            } else {
                card.createDiv({
                    cls: 'ert-settings-inquiry-tierDerived',
                    text: t('ui.inquirySection.tierBetween')
                });
            }
        };

        createTierCard({
            tone: 'empty',
            icon: 'circle-dashed',
            label: t('settings.inquiry.corpusTier.empty'),
            cutoffLabel: t('ui.inquirySection.tierCutoffMax'),
            inputKey: 'emptyMax'
        });
        createTierCard({
            tone: 'sketchy',
            icon: 'file-pen-line',
            label: t('settings.inquiry.corpusTier.sketchy')
        });
        createTierCard({
            tone: 'medium',
            icon: 'file-text',
            label: t('settings.inquiry.corpusTier.medium'),
            cutoffLabel: t('ui.inquirySection.tierCutoffMin'),
            inputKey: 'mediumMin'
        });
        createTierCard({
            tone: 'substantive',
            icon: 'check-circle-2',
            label: t('settings.inquiry.corpusTier.substantive'),
            cutoffLabel: t('ui.inquirySection.tierCutoffMin'),
            inputKey: 'substantiveMin'
        });

        const footer = targetEl.createDiv({ cls: 'ert-settings-inquiry-tierFooter' });
        footer.createSpan({ cls: 'setting-item-description', text: t('ui.inquirySection.tierFrontmatterNote') });
        new ButtonComponent(footer)
            .setButtonText(t('ui.inquirySection.reset'))
            .onClick(() => void commitThresholds(normalizeCorpusThresholds(DEFAULT_SETTINGS.inquiryCorpusThresholds)));

        const syncUi = (values: InquiryCorpusThresholds) => {
            inputs.emptyMax.value = String(values.emptyMax);
            inputs.mediumMin.value = String(values.mediumMin);
            inputs.substantiveMin.value = String(values.substantiveMin);

            const sketchyStart = values.emptyMax + 1;
            const sketchyEnd = Math.max(sketchyStart, values.mediumMin - 1);
            const mediumEnd = Math.max(values.mediumMin, values.substantiveMin - 1);

            rangeSpans.empty?.setText(t('ui.inquirySection.tierRangeEmpty', { max: values.emptyMax }));
            rangeSpans.sketchy?.setText(t('ui.inquirySection.tierRangeSpan', { min: sketchyStart, max: sketchyEnd }));
            rangeSpans.medium?.setText(t('ui.inquirySection.tierRangeSpan', { min: values.mediumMin, max: mediumEnd }));
            rangeSpans.substantive?.setText(t('ui.inquirySection.tierRangePlus', { min: values.substantiveMin.toLocaleString() }));

            corpus.detail.setText(t('ui.inquirySection.words', {
                empty: values.emptyMax,
                sketchyStart,
                sketchyEnd,
                medium: values.mediumMin,
                substantive: values.substantiveMin.toLocaleString()
            }));
        };
        syncUi(thresholdDefaults);

        const commitThresholds = async (candidate: InquiryCorpusThresholds) => {
            const error = validateCorpusThresholds(candidate);
            if (error) {
                new Notice(error);
                syncUi(thresholdDefaults);
                return;
            }
            const next = normalizeCorpusThresholds(candidate);
            if (next.emptyMax === thresholdDefaults.emptyMax
                && next.sketchyMin === thresholdDefaults.sketchyMin
                && next.mediumMin === thresholdDefaults.mediumMin
                && next.substantiveMin === thresholdDefaults.substantiveMin) {
                syncUi(thresholdDefaults);
                return;
            }
            (Object.keys(next) as Array<keyof InquiryCorpusThresholds>).forEach(key => {
                thresholdDefaults[key] = next[key];
            });
            plugin.settings.inquiryCorpusThresholds = { ...next };
            await plugin.saveSettings();
            syncUi(next);
        };

        (Object.keys(inputs) as Array<keyof typeof inputs>).forEach(key => {
            const input = inputs[key];
            plugin.registerDomEvent(input, 'blur', () => {
                const raw = input.value.trim();
                const parsed = raw === '' || input.validity?.badInput ? Number.NaN : Number(raw);
                const nextEmpty = key === 'emptyMax' ? parsed : thresholdDefaults.emptyMax;
                void commitThresholds({
                    ...thresholdDefaults,
                    [key]: parsed,
                    sketchyMin: Number.isInteger(nextEmpty) && nextEmpty >= 0 ? nextEmpty + 1 : Number.NaN
                });
            });
        });
    };

    renderCorpusCcSettings(corpus.body);

    // 6. Ongoing behavior switch: Auto-populate Pending Edits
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
        dispose: () => {
            disposed = true;
            classTableScope.unload();
        }
    };
}
