import { addMarkdownContents, contentsDepth } from '../publishing/documentContents';
/*
 * CommandRegistrar
 * Encapsulates all command+ribbon registration.
 */

import { App, ItemView, Notice, TFile, type Menu } from 'obsidian';
import { logoMenuTitle } from '../utils/nativeMenus';
import { promises as fs } from 'fs'; // SAFE: local template and proof artifact fingerprints.
import { randomUUID } from 'crypto'; // SAFE: unique local proof job folders.
import { hashProofInput, getManuscriptProofConfigurationKey, type ManuscriptProofReceipt, type ManuscriptProofDependency } from '../publishing/manuscriptProof';
import { checkExportDelivery, ensureExportDestination } from '../publishing/exportDelivery';
import * as path from 'path'; // SAFE: Node path normalizes published export filenames on every desktop platform.
import type RadialTimelinePlugin from '../main';
import type { BookLayoutOptions, BookProfile, ManuscriptExportCleanupOptions, PublishingValidationSnapshot } from '../types';
import { assembleManuscript, countStoryWords, prependWordTitlePage, getSceneFilesByOrder, ManuscriptSceneSelection, type AssembledManuscript, type ManuscriptSceneHeadingMode, updateSceneWordCounts } from '../utils/manuscript';
import { openGossamerScoreEntry, runGossamerAiAnalysis } from '../GossamerCommands';
import { summarizePerfMeasurements, resetPerfMeasurements } from '../renderer/utils/Performance';
import { registerRuntimeCommands } from '../RuntimeCommands';
import type { SceneAnalysisService } from './SceneAnalysisService';
import { ManageSubplotsModal } from '../modals/ManageSubplotsModal';
import { ManuscriptOptionsModal, ManuscriptModalResult, type ManuscriptExportOutcome } from '../modals/ManuscriptOptionsModal';
import { PlanetaryTimeModal } from '../modals/PlanetaryTimeModal';
import { BookDesignerModal } from '../modals/BookDesignerModal';
import { OnboardingModal } from '../modals/OnboardingModal';
import { TimelineScaffoldModal } from '../modals/TimelineScaffoldModal';
import { TimelineAuditModal } from '../modals/TimelineAuditModal';
import { AuthorProgressModal } from '../modals/AuthorProgressModal';
import { TimelineImageExportModal } from '../modals/TimelineImageExportModal';
import { TimelineExportService } from './export/TimelineExportService';
import { CreateRtNoteModal, type RtNoteSubtypeId } from '../modals/CreateRtNoteModal';
import { buildEntityNoteContent, entityFolderFor, type EntityKind } from '../utils/entityNotes';
import { ensureActiveBookFolder } from '../modals/EnsureFirstBookModal';
import { generateSceneContent } from '../utils/sceneGenerator';
import { sanitizeSourcePath, buildInitialSceneFilename, buildInitialBackdropFilename } from '../utils/sceneCreation';
import { getSceneTemplate, getTemplateParts } from '../utils/yamlTemplateNormalize';
import { formatLocalDateKey } from '../utils/date';
import { ensureManuscriptOutputFolder, ensureOutlineOutputFolder } from '../utils/aiOutput';
import { BINDING_GUTTER_LATEX, buildExportFilename, buildPrecursorFilename, buildOutlineExport, getExportFormatExtension, getLayoutById, getStructuredFontDiagnostic, getTemplateFontDiagnostics, getVaultAbsolutePath, parseCustomPandocMetadata, resolveTemplatePath, runPandocOnContent, stemToReadable, validatePandocLayout } from '../utils/exportFormats';
import { ensureManuscriptReferenceDocxInstalled } from '../utils/pandocBundledLayouts';
import { getActiveBookExportContext, getReviewedManuscriptSelection } from '../utils/exportContext';
import { slugifyToFileStem } from '../utils/slug';
import { getActiveBook } from '../utils/books';
import { ensureReferenceIdTemplateFrontmatter, ensureSceneTemplateFrontmatter } from '../utils/sceneIds';
import { chunkScenesIntoParts } from '../utils/splitOutput';
import { resolveBookPages, type MatterNoteSummary } from '../utils/bookPagesResolver';
import { ensureBundledLayoutInstalledForExport } from '../utils/pandocBundledLayouts';
import { refreshDesignedLayoutFontsForExport } from '../publishing/designedLayoutFiles';
import { defaultLayoutForPreset, getLayoutAbbreviation } from '../publishing/templateTiering';
import { cleanupFormatForOutputFormat, getDefaultManuscriptCleanupOptions, normalizeManuscriptCleanupOptions, sanitizeCompiledManuscript, sanitizeCompiledManuscriptForPdf } from '../utils/manuscriptSanitize';
import { convertAuthorQueriesToWordComments } from '../utils/authorQueryComments';
import { resolveWordSceneDivider, wordChapterMarkers } from '../utils/wordManuscriptBlocks';
import { buildLayoutAssemblyOptions } from '../utils/manuscriptLayoutExport';
import { fontNameWithSpelling } from '../publishing/fontResolver';
import { describeImportedTemplateBlock } from '../publishing/importedTemplateState';
import { ExportFailure, categorizeExportError, extractLatexErrorLines, identifyLatexMissingCause } from '../utils/exportErrors';
import { getRuntimeSettings } from '../utils/runtimeEstimator';
import { t } from '../i18n';
import { writeManagedOutput } from '../utils/logVaultOps';
import { getExportValidationIssues } from './PublishingValidationService';
import { registerPromoteToScene } from './PromoteToSceneEntry';
import { registerCanvasSketches } from '../timetable/CanvasSketchEntry';
import { registerFormattingKey } from '../view/interactions/FormattingKey';
import { getMainPlotName } from '../utils/mainPlot';
import { openWritingStudio } from '../writingStudio/openWritingStudio';
import { openBookRenumber } from './BookRenumberService';

export class CommandRegistrar {
    constructor(private plugin: RadialTimelinePlugin, private app: App) { }

    // Single orchestration point for every command + ribbon registration.
    // All command paths (registrar-owned, scene-analysis, runtime) flow
    // through here so there is one canonical answer to "what does this
    // plugin register" — no parallel wiring in main.ts.
    registerAll(sceneAnalysisService: SceneAnalysisService): void {
        this.registerRibbon();
        this.registerCommands();
        sceneAnalysisService.registerCommands();
        registerRuntimeCommands(this.plugin);
        registerPromoteToScene(this.plugin);
        registerCanvasSketches(this.plugin);
        registerFormattingKey(this.plugin);
    }

    /** Opens the exporter; a note path opens it with that note as the source. */
    public openManuscriptExportModal(filePath?: string, start?: import('../utils/publishingProgress').PublishStart): void {
        new ManuscriptOptionsModal(this.app, this.plugin, (result) => this.handleManuscriptExport(result), filePath, start).open();
    }

    private registerRibbon(): void {
        this.plugin.addRibbonIcon('rt-logo', t('ribbon.openTimeline'), () => {
            void this.plugin.getTimelineService().activateView();
        });
        this.plugin.addRibbonIcon('ri-logo', t('ribbon.openInquiry'), () => {
            void this.plugin.getInquiryService().activateView();
        });
    }

    private registerCommands(): void {
        this.plugin.addCommand({
            id: 'toggle-pinned-scene-details',
            name: t('ui.sceneDetails.toggle'),
            checkCallback: checking => {
                const active = this.app.workspace.getActiveViewOfType(ItemView);
                const view = this.plugin.getTimelineViews().find(candidate => candidate === active);
                const file = view?.sceneDetails.commandTarget;
                if (!view || !file) return false;
                if (!checking) view.sceneDetails.toggle(file);
                return true;
            }
        });
        this.plugin.addCommand({
            id: 'open-timeline-view',
            name: t('commands.openTimeline'),
            callback: () => {
                void this.plugin.getTimelineService().activateView();
            },
        });
        // The welcome screen at any time, even in a book with scenes. It takes
        // the timeline's place until closed. No default hotkey.
        this.plugin.addCommand({
            id: 'welcome-screen',
            name: t('commands.welcomeScreen'),
            callback: async () => {
                await this.plugin.getTimelineService().activateView();
                this.plugin.getTimelineViews()[0]?.showWelcomeScreen();
            },
        });
        this.plugin.addCommand({
            id: 'open-inquiry-view',
            name: t('commands.openInquiry'),
            callback: () => {
                void this.plugin.getInquiryService().activateView();
            },
        });
        this.plugin.addCommand({
            id: 'inquiry-ask-every-question',
            name: t('commands.inquiryAskEveryQuestion'),
            callback: async () => {
                await this.plugin.getInquiryService().openAskEveryQuestion();
            },
        });
        this.plugin.addCommand({
            id: 'open-writing-studio',
            name: t('commands.openWritingStudio'),
            callback: () => {
                void openWritingStudio(this.app);
            },
        });
        if (this.plugin.betaFeatures) {
            // The Omnibus window stays for later (Eric, 2026-12-10): authors
            // use Ask every question in the Inquiry view.
            this.plugin.addCommand({
                id: 'inquiry-omnibus-pass',
                name: `Dev — ${t('commands.inquiryOmnibusPass')}`,
                callback: async () => {
                    await this.plugin.getInquiryService().runOmnibusPass();
                },
            });
        }

        this.plugin.addCommand({
            id: 'search-timeline',
            name: t('commands.searchTimeline'),
            callback: () => {
                this.plugin.openSearchPrompt();
            }
        });

        // Dev-only diagnostics: dump hover/render timings + a DOM census so
        // performance work starts from evidence, not guesses. Never ships in
        // release builds.
        if (this.plugin.betaFeatures) {
            this.plugin.addCommand({
                id: 'copy-performance-report',
                name: `Dev — ${t('commands.copyPerformanceReport')}`,
                callback: async () => {
                    const rows = summarizePerfMeasurements(this.plugin);
                    const view = this.plugin.getTimelineViews()[0];
                    const svg = view?.contentEl.querySelector<SVGSVGElement>('.radial-timeline-svg') ?? null;
                    const lines: string[] = ['# Radial Timeline performance report', `- generated: ${new Date().toISOString()}`];
                    if (view) {
                        lines.push(`- mode: ${view.currentMode}`);
                        lines.push(`- timeline items: ${view.sceneData?.length ?? 0}`); // SAFE: diagnostic report line — no scene data loaded reads as 0 items
                    }
                    lines.push('', '## Timings (ms) — *.js = handler cost, *.frame = through the paint after the mutation');
                    if (rows.length === 0) {
                        lines.push('No samples yet — hover scenes on the timeline, then run this again.');
                    } else {
                        lines.push('| label | count | median | p95 | max |', '| --- | ---: | ---: | ---: | ---: |');
                        rows.forEach(r => lines.push(`| ${r.label} | ${r.count} | ${r.median.toFixed(1)} | ${r.p95.toFixed(1)} | ${r.max.toFixed(1)} |`));
                    }
                    if (svg) {
                        const count = (selector: string) => svg.querySelectorAll(selector).length;
                        lines.push('', '## DOM census (active timeline SVG)');
                        lines.push(`- total elements: ${svg.getElementsByTagName('*').length}`);
                        lines.push(`- scene groups: ${count('.rt-scene-group')}`);
                        lines.push(`- scene paths: ${count('.rt-scene-path')}`);
                        lines.push(`- scene titles: ${count('.rt-scene-title')}`);
                        lines.push(`- curved text (textPath): ${count('textPath')}`);
                        lines.push(`- number squares: ${count('.rt-number-square')}`);
                        lines.push(`- number texts: ${count('.rt-number-text')}`);
                        lines.push(`- details panels: ${view.contentEl.querySelectorAll('.ert-scene-details').length}`);
                    }
                    await navigator.clipboard.writeText(lines.join('\n'));
                    resetPerfMeasurements(this.plugin);
                    new Notice(t('ui.commandRegistrar.perfReportCopied'));
                },
            });
        }

        this.plugin.addCommand({
            id: 'create-note',
            name: t('commands.createNote'),
            callback: () => {
                this.openCreateNoteModal();
            }
        });

        this.plugin.addCommand({
            id: 'manage-subplots',
            name: t('commands.subplotManager'),
            callback: () => {
                new ManageSubplotsModal(this.app, this.plugin).open();
            }
        });

        this.plugin.addCommand({
            id: 'book-designer',
            name: t('commands.bookDesigner'),
            callback: () => {
                new BookDesignerModal(this.app, this.plugin).open();
            }
        });

        this.plugin.addCommand({
            id: 'onboard-manuscript',
            name: t('commands.manuscriptImport'),
            callback: () => {
                new OnboardingModal(this.app, this.plugin).open();
            }
        });

        this.plugin.addCommand({
            id: 'timeline-date-scaffold',
            name: t('commands.timelineDateScaffold'),
            callback: () => {
                new TimelineScaffoldModal(this.app, this.plugin).open();
            }
        });

        this.plugin.addCommand({
            id: 'timeline-audit',
            name: t('commands.timelineAudit'),
            callback: () => {
                new TimelineAuditModal(this.app, this.plugin).open();
            }
        });

        this.plugin.addCommand({
            id: 'renumber-book',
            name: t('commands.renumberBook'),
            callback: () => {
                void openBookRenumber(this.plugin);
            }
        });

        this.plugin.addCommand({
            id: 'manuscript-export',
            name: t('commands.manuscriptExport'),
            callback: () => {
                this.openManuscriptExportModal();
            }
        });
        // Every Markdown note's menus (its ⋯ menu, the file list, a right-click
        // in the note) offer the exporter with that note as the source, in the
        // Radial Timeline section. The logo, or the name where native menus
        // hide it, says whose exporter it is: other plugins add export items too.
        const addExportItem = (menu: Menu, file: TFile) => menu.addItem(item => item
            .setTitle(logoMenuTitle(this.app, t('commands.manuscriptExport')))
            .setSection('radial-timeline')
            .setIcon('rt-logo')
            .onClick(() => this.openManuscriptExportModal(file.path)));
        this.plugin.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
            if (file instanceof TFile && file.extension === 'md') addExportItem(menu, file);
        }));
        this.plugin.registerEvent(this.app.workspace.on('editor-menu', (menu, _editor, info) => {
            if (info.file?.extension === 'md') addExportItem(menu, info.file);
        }));

        this.plugin.addCommand({
            id: 'planetary-time-settings',
            name: t('commands.planetaryTimeCalculator'),
            callback: () => {
                new PlanetaryTimeModal(this.app, this.plugin).open();
            }
        });

        this.plugin.addCommand({
            id: 'gossamer-score-manager',
            name: t('commands.gossamerScoreManager'),
            callback: () => {
                void openGossamerScoreEntry(this.plugin);
            }
        });

        // The in-plugin AI run. Hidden while AI is off, like the other AI
        // commands; the manual path (copy the prompt, enter scores by hand)
        // lives in the Gossamer score manager and works without AI.
        this.plugin.addCommand({
            id: 'gossamer-analysis',
            name: t('commands.gossamerAnalysis'),
            checkCallback: (checking) => {
                if (!this.plugin.settings.enableAiSceneAnalysis) return false;
                if (!checking) void runGossamerAiAnalysis(this.plugin);
                return true;
            }
        });

        // APR Command (Sentence case per Obsidian guidelines)
        this.plugin.addCommand({
            id: 'author-progress-report',
            name: t('commands.authorProgressReport'),
            callback: () => {
                new AuthorProgressModal(this.app, this.plugin).open();
            }
        });

        // Dev-only tooling: the image export feeds the web-engine fixture
        // corpus and has no use for authors, so it stays behind the same
        // beta-command gate as the other internal-testing commands above.
        // Never ships in release builds.
        if (this.plugin.betaFeatures) {
            // Export the currently rendered timeline as a self-contained image.
            this.plugin.addCommand({
                id: 'export-timeline-image',
                name: `Dev — ${t('commands.exportTimelineImage')}`,
                callback: () => {
                    new TimelineImageExportModal(this.app, async (choice) => {
                        const service = new TimelineExportService(this.plugin, this.app);
                        await service.exportImage(choice.format, choice.scale);
                    }).open();
                }
            });
        }
    }

    private resolveCleanupOptions(result: ManuscriptModalResult): ManuscriptExportCleanupOptions {
        const format = cleanupFormatForOutputFormat(result.outputFormat);
        const defaults = getDefaultManuscriptCleanupOptions(format);
        return normalizeManuscriptCleanupOptions(result.exportCleanup ?? defaults, format);
    }

    private buildSanitizedArtifactNames(baseMarkdownName: string): { compiledName: string; sanitizedName: string } {
        if (baseMarkdownName.toLowerCase().endsWith('.md')) {
            const stem = baseMarkdownName.slice(0, -3);
            return {
                compiledName: `${stem}__compiled__.md`,
                sanitizedName: `${stem}__sanitized__.md`
            };
        }
        return {
            compiledName: `${baseMarkdownName}__compiled__.md`,
            sanitizedName: `${baseMarkdownName}__sanitized__.md`
        };
    }

    /**
     * Block an export whose assembly lost content. A note that failed to read
     * is missing from `assembled.text` entirely, so any artifact written from
     * here would be an incomplete manuscript presented as a finished one.
     * Called before word-count writes and before any output is produced.
     */
    private assertNoSceneReadFailures(assembled: AssembledManuscript): void {
        if (assembled.readFailures.length === 0) return;
        const paths = assembled.readFailures.map(failure => failure.path);
        throw new ExportFailure({
            category: 'missing_files',
            message: t('ui.commandRegistrar.exportBlockedReadFailures', { count: paths.length }),
            detail: paths.join('\n'),
        });
    }

    private async handleManuscriptExport(result: ManuscriptModalResult): Promise<ManuscriptExportOutcome> {
        if (this.isUnsupportedExportConfig(result)) {
            new Notice(t('ui.commandRegistrar.exportConfigUnavailable'));
            return {};
        }

        // ── Source-folder guardrail (applies to Markdown and PDF) ───────
        const source = result.source ? structuredClone(result.source) : undefined;
        const plainSource = source && source.kind !== 'book' ? source : undefined;
        const activeBookAtStart = source
            ? source.kind === 'book' ? this.plugin.settings.books.find(book => book.id === source.bookId) || null : null
            : getActiveBook(this.plugin.settings);
        if (source?.kind === 'book' && !activeBookAtStart) throw new Error(t('ui.commandRegistrar.selectedBookUnavailable'));
        if (plainSource && result.exportType !== 'manuscript') throw new Error(t('ui.commandRegistrar.chooseManuscriptExport'));
        const ctx = plainSource
            ? { sourceFolder: plainSource.path, title: plainSource.title, fileStem: slugifyToFileStem(plainSource.title || plainSource.path.split('/').pop() || 'Manuscript') }
            : activeBookAtStart
                ? { sourceFolder: activeBookAtStart.sourceFolder, title: activeBookAtStart.title, fileStem: activeBookAtStart.fileStem || slugifyToFileStem(activeBookAtStart.title) }
                : getActiveBookExportContext(this.plugin);
        const bookSnapshot = activeBookAtStart ? structuredClone(activeBookAtStart) : null;
        const folder = ctx.sourceFolder.trim();
        if (!folder || !this.app.vault.getAbstractFileByPath(folder)) {
            if (plainSource) throw new ExportFailure({ category: 'missing_files', message: t('ui.commandRegistrar.manuscriptSourceMissing', { folder }) });
            const activeBook = getActiveBook(this.plugin.settings);
            if (activeBook) {
                console.warn(`[RT Export] Source folder missing or invalid for book "${activeBook.title}" (id=${activeBook.id}), folder="${folder}"`);
            }
            new Notice(t('ui.commandRegistrar.noValidSourceFolder'));
            return {};
        }

        const isProof = result.intent === 'proof';
        if (isProof && (result.exportType !== 'manuscript' || result.outputFormat !== 'pdf')) throw new Error(t('ui.commandRegistrar.proofRequiresPdf'));
        const dependencies = new Map<string, ManuscriptProofDependency>();
        const proofWordCounts: Record<string, number> = {};
        const capturedText = new Map<string, string>();
        const manuscriptVault = isProof ? { read: async (file: TFile) => {
            if (capturedText.has(file.path)) return capturedText.get(file.path)!;
            const content = await this.app.vault.read(file);
            capturedText.set(file.path, content);
            dependencies.set(file.path, { kind: 'vault', path: file.path, sha256: hashProofInput(content) });
            for (const embed of this.app.metadataCache.getFileCache(file)?.embeds || []) {
                const asset = this.app.metadataCache.getFirstLinkpathDest(embed.link, file.path);
                if (asset && !dependencies.has(asset.path)) {
                    dependencies.set(asset.path, { kind: 'vault', path: asset.path, sha256: hashProofInput(new Uint8Array(await this.app.vault.adapter.readBinary(asset.path))) }); // SAFE: proof byte reads and sidecar writes use exact local job paths, including PDFs not yet indexed by Obsidian.
                }
            }
            return content;
        } } : this.app.vault;
        const configurationKey = isProof ? getManuscriptProofConfigurationKey(this.plugin, result) : '';
        const savedPaths: string[] = [];
        const renderedPaths: string[] = [];
        let sourcePaths: string[] = [];
        let actualOutputFolder: string | undefined;
        let checkingDelivery = false;
        let protectedSourcePaths = new Set<string>();
        const writeOutput = async (vaultPath: string, content: string, operation: string): Promise<boolean> => {
            if (protectedSourcePaths.has(vaultPath)) throw new ExportFailure({ category: 'write_failure', message: t('ui.commandRegistrar.wouldOverwriteSource') });
            return this.writeVaultTextFile(vaultPath, content, operation);
        };
        const finish = async (outcome: ManuscriptExportOutcome): Promise<ManuscriptExportOutcome> => {
            checkingDelivery = true;
            const delivery = await checkExportDelivery(this.plugin, result, outcome, ctx.title, sourcePaths);
            new Notice(delivery.problems.length ? t('ui.commandRegistrar.deliveryNeedsAttention') : t('ui.commandRegistrar.deliveryChecksPassed'));
            return { ...outcome, delivery };
        };
        try {
            const selectedLayoutIdForExport = result.selectedLayoutId
                || (result.exportType === 'manuscript' && result.outputFormat === 'pdf'
                    ? defaultLayoutForPreset(this.plugin.settings.pandocLayouts || [], result.manuscriptPreset || 'novel')?.id
                    : undefined);

            const effectiveOrder = result.order;
            const effectiveSubplot = result.subplot;
            const includeMatter = !plainSource && result.exportType === 'manuscript' && (result.includeMatter ?? false);
            const scenes = plainSource
                ? getReviewedManuscriptSelection(this.app, plainSource)
                : await getSceneFilesByOrder(this.app, this.plugin, effectiveOrder, undefined, includeMatter, folder);
            const selection: ManuscriptSceneSelection = {
                files: scenes.files,
                titles: scenes.titles,
                whenDates: scenes.whenDates,
                acts: scenes.acts,
                sceneNumbers: scenes.sceneNumbers,
                subplots: scenes.subplots,
                synopses: scenes.synopses,
                runtimes: scenes.runtimes,
                wordCounts: scenes.wordCounts,
                matterMetaByPath: scenes.matterMetaByPath,
                chapterMarkersByScenePath: scenes.chapterMarkersByScenePath,
                sortOrder: scenes.sortOrder
            };

            let filteredSelection = selection;
            if (!plainSource && result.scenePathFilter && result.scenePathFilter.length > 0) {
                const pathSet = new Set(result.scenePathFilter);
                const indices = selection.files.map((f, i) => pathSet.has(f.path) ? i : -1).filter(i => i !== -1);
                filteredSelection = {
                    files: indices.map(i => selection.files[i]),
                    titles: indices.map(i => selection.titles[i]),
                    whenDates: indices.map(i => selection.whenDates[i]),
                    acts: indices.map(i => selection.acts[i]),
                    sceneNumbers: indices.map(i => selection.sceneNumbers[i]),
                    subplots: indices.map(i => selection.subplots[i]),
                    synopses: indices.map(i => selection.synopses[i]),
                    runtimes: indices.map(i => selection.runtimes[i]),
                    wordCounts: indices.map(i => selection.wordCounts[i]),
                    matterMetaByPath: selection.matterMetaByPath,
                    chapterMarkersByScenePath: selection.chapterMarkersByScenePath,
                    sortOrder: selection.sortOrder
                };
            } else if (!plainSource && effectiveSubplot && effectiveSubplot !== 'All Subplots') {
                const indices = selection.subplots.map((s, i) => s === effectiveSubplot ? i : -1).filter(i => i !== -1);
                filteredSelection = {
                    files: indices.map(i => selection.files[i]),
                    titles: indices.map(i => selection.titles[i]),
                    whenDates: indices.map(i => selection.whenDates[i]),
                    acts: indices.map(i => selection.acts[i]),
                    sceneNumbers: indices.map(i => selection.sceneNumbers[i]),
                    subplots: indices.map(i => selection.subplots[i]),
                    synopses: indices.map(i => selection.synopses[i]),
                    runtimes: indices.map(i => selection.runtimes[i]),
                    wordCounts: indices.map(i => selection.wordCounts[i]),
                    matterMetaByPath: selection.matterMetaByPath,
                    chapterMarkersByScenePath: selection.chapterMarkersByScenePath,
                    sortOrder: selection.sortOrder
                };
            }

            const slicedSelection = plainSource ? selection : this.sliceSelection(filteredSelection, result.rangeStart, result.rangeEnd, includeMatter);
            protectedSourcePaths = new Set(slicedSelection.files.map(file => file.path));
            sourcePaths = slicedSelection.files.map(file => file.path);
            const selectedScenePaths = sourcePaths.filter(path => !slicedSelection.matterMetaByPath?.has(path));
            if (result.reviewedSourcePaths && JSON.stringify(result.reviewedSourcePaths) !== JSON.stringify(selectedScenePaths)) {
                throw new ExportFailure({ category: 'missing_files', message: t('ui.commandRegistrar.selectionChanged') });
            }
            if (slicedSelection.files.length === 0) {
                new Notice(t('manuscriptModal.rangeEmpty'));
                return {};
            }

            const requestedParts = result.splitMode === 'parts'
                ? Math.max(2, Math.min(20, Math.floor(result.splitParts ?? 2)))
                : 1;

            if (requestedParts > slicedSelection.files.length) {
                new Notice(t('ui.commandRegistrar.notEnoughScenesToSplit', { count: requestedParts }));
                return {};
            }

            const preflightSnapshot = this.plugin.getPublishingValidationService().collect(bookSnapshot?.id, {
                exportType: result.exportType,
                outputFormat: result.outputFormat,
                manuscriptPreset: result.manuscriptPreset,
                selectedLayoutId: result.selectedLayoutId,
                includeMatter,
                manuscriptMetadata: plainSource ? { title: plainSource.title, author: plainSource.author } : undefined,
            });
            const preflightFailure = this.buildPreflightExportFailure(preflightSnapshot, {
                exportType: result.exportType,
                outputFormat: result.outputFormat,
                includeMatter,
            });
            if (preflightFailure) {
                throw preflightFailure;
            }

            if (isProof) {
                for (const file of slicedSelection.files) {
                    try { await manuscriptVault.read(file); }
                    catch (error) { throw new ExportFailure({ category: 'missing_files', message: t('ui.commandRegistrar.proofInputUnreadable', { path: file.path }), detail: error instanceof Error ? error.message : String(error) }); }
                }
            }
            const partRanges = requestedParts > 1
                ? chunkScenesIntoParts(Array.from({ length: slicedSelection.files.length }, (_unused, idx) => idx), requestedParts).ranges.filter(r => r.size > 0)
                : [{ part: 1, start: 1, end: slicedSelection.files.length, size: slicedSelection.files.length }];

            const isSplitRun = requestedParts > 1;
            const baseTitle = stemToReadable(ctx.fileStem);
            const statusMessages: string[] = [];
            if (result.exportType === 'outline') {
                const runtimeSettings = getRuntimeSettings(this.plugin.settings);
                const baseOutputFolder = result.outputFolder ? await ensureExportDestination(this.app, result.outputFolder) : await ensureOutlineOutputFolder(this.plugin);
                const outputFolder = isSplitRun
                    ? await this.createSplitOutputFolder(baseOutputFolder, baseTitle)
                    : baseOutputFolder;
                actualOutputFolder = outputFolder;

                for (const range of partRanges) {
                    const partSelection = this.sliceSelection(slicedSelection, range.start, range.end);
                    const outline = buildOutlineExport(
                        partSelection,
                        result.outlinePreset || 'beat-sheet',
                        result.includeSynopsis ?? false,
                        runtimeSettings
                    );
                    const filename = isSplitRun
                        ? `${baseTitle} - Part ${range.part}.${outline.extension}`
                        : buildExportFilename({
                            exportType: 'outline',
                            order: effectiveOrder,
                            subplotFilter: effectiveSubplot,
                            outlinePreset: result.outlinePreset,
                            extension: outline.extension
                        });
                    const vaultPath = `${outputFolder}/${filename}`;
                    const wrote = await writeOutput(vaultPath, outline.text, 'outline-export');
                    if (wrote) savedPaths.push(vaultPath);
                }

                if (savedPaths.length === 0) {
                    new Notice(t('ui.commandRegistrar.outlineExportCancelled'));
                    return { messages: statusMessages };
                }
                return await finish({
                    savedPath: savedPaths[0],
                    savedPaths,
                    outputFolder,
                    messages: statusMessages
                });
            }

            const bookMetaResolution = plainSource
                ? { bookMeta: { title: plainSource.title, author: plainSource.author } }
                : this.plugin.getPublishingValidationService().resolveBookMetaForBook(folder);
            const selectedMatterCount = slicedSelection.files.reduce((count, file) => (
                filteredSelection.matterMetaByPath?.has(file.path) ? count + 1 : count
            ), 0);
            const selectedMatterSummaries: MatterNoteSummary[] = slicedSelection.files.flatMap(file => {
                const meta = filteredSelection.matterMetaByPath?.get(file.path);
                if (!meta) return [];
                const side: 'frontmatter' | 'backmatter' = meta.side === 'back' ? 'backmatter' : 'frontmatter';
                return [{
                    role: typeof meta.role === 'string' ? meta.role : '',
                    path: file.path,
                    title: file.basename,
                    bodyMode: meta.bodyMode === 'latex' ? 'latex' : 'plain',
                    side,
                }];
            });
            const omittedGeneratedPages = bookSnapshot?.omittedGeneratedPages;
            const selectedBookPageCount = resolveBookPages(bookMetaResolution.bookMeta || undefined, selectedMatterSummaries, omittedGeneratedPages).length;
            if (includeMatter && selectedMatterCount === 0 && selectedBookPageCount === 0) {
                statusMessages.push(t('ui.commandRegistrar.noBookPagesFound'));
            }

            const extension = getExportFormatExtension(result.outputFormat);
            const baseOutputFolder = result.outputFolder ? await ensureExportDestination(this.app, result.outputFolder) : await ensureManuscriptOutputFolder(this.plugin);
            const outputFolder = isProof
                ? `${baseOutputFolder}/Proofs/${randomUUID()}`
                : isSplitRun ? await this.createSplitOutputFolder(baseOutputFolder, baseTitle) : baseOutputFolder;
            if (isProof) await this.ensureVaultFolderPath(outputFolder);
            actualOutputFolder = outputFolder;
            if (isProof && bookMetaResolution.bookMeta?.sourcePath) {
                const metadataPath = bookMetaResolution.bookMeta.sourcePath;
                dependencies.set(metadataPath, { kind: 'vault', path: metadataPath, sha256: hashProofInput(new Uint8Array(await this.app.vault.adapter.readBinary(metadataPath))) }); // SAFE: proof byte reads and sidecar writes use exact local job paths, including PDFs not yet indexed by Obsidian.
            }
            const cleanupOptions = this.resolveCleanupOptions(result);

            // The active book's saved Book Pages order (drag-reorder UI in
            // Settings → Publish persists this) drives matter page emission
            // order. Empty/undefined → resolver canonical order.
            const bookPageOrder = bookSnapshot?.bookPageOrder;
            if (result.outputFormat === 'markdown') {
                for (const range of partRanges) {
                    const partSelection = this.sliceSelection(slicedSelection, range.start, range.end);
                    const assembled = await assembleManuscript(
                        partSelection.files,
                        manuscriptVault,
                        undefined,
                        result.tocMode === 'markdown',
                        filteredSelection.sortOrder,
                        result.tocMode !== 'none' && result.tocMode !== 'document',
                        bookMetaResolution.bookMeta,
                        filteredSelection.matterMetaByPath,
                        {
                            sourceNotes: plainSource ? 'markdown' : undefined,
                            documentContents: result.tocMode === 'document' ? { format: 'markdown', depth: contentsDepth(result.tocDepth), chapters: filteredSelection.chapterMarkersByScenePath } : undefined,
                            chapterMarkersByScenePath: filteredSelection.chapterMarkersByScenePath,
                            sceneHeadingRenderMode: 'markdown-h2',
                            includeSceneIdInToc: result.includeSceneIdInToc === true,
                            includeSceneIdInHeading: result.includeSceneIdInHeading === true,
                            bookPageOrder,
                            omittedGeneratedPages,
                            includeMatterPages: includeMatter,
                        }
                    );
                    this.assertNoSceneReadFailures(assembled);

                    if (!isProof && result.updateWordCounts && !plainSource) {
                        await updateSceneWordCounts(this.app, partSelection.files, assembled.scenes);
                    }

                    const cleanedText = sanitizeCompiledManuscript(assembled.text, cleanupOptions);
                    const sanitizedText = result.tocMode === 'document' ? addMarkdownContents(cleanedText, contentsDepth(result.tocDepth)) : cleanedText;

                    const filename = isSplitRun
                        ? `${baseTitle} - Part ${range.part}.${extension}`
                        : buildExportFilename({
                            exportType: 'manuscript',
                            order: effectiveOrder,
                            subplotFilter: effectiveSubplot,
                            manuscriptPreset: result.manuscriptPreset,
                            extension,
                            fileStem: ctx.fileStem
                        });
                    const vaultPath = `${outputFolder}/${filename}`;
                    const wrote = await writeOutput(vaultPath, sanitizedText, 'manuscript-export');
                    if (wrote) savedPaths.push(vaultPath);
                }

                if (savedPaths.length === 0) {
                    new Notice(t('ui.commandRegistrar.manuscriptExportCancelled'));
                    return { messages: statusMessages };
                }
                return await finish({
                    savedPath: savedPaths[0],
                    savedPaths,
                    outputFolder,
                    messages: statusMessages
                });
            }

            if (result.outputFormat === 'docx') {
                // Submission-format Word export (Core). No LaTeX layout, font
                // policy, or template validation — those gates are PDF-only.
                // Pandoc styles the document from the bundled reference.docx
                // (standard manuscript format: TNR 12pt, double-spaced).
                const absoluteOutputFolder = getVaultAbsolutePath(this.plugin, outputFolder);
                if (!absoluteOutputFolder) {
                    new Notice(t('ui.commandRegistrar.wordExportUnsupported'));
                    return {};
                }
                const referenceDoc = ensureManuscriptReferenceDocxInstalled(this.plugin);
                if (!referenceDoc.path) {
                    const message = t('ui.commandRegistrar.docxReferenceUnavailable', { error: referenceDoc.error ?? '' }).trim(); // SAFE: the failure is already stated; the trailing detail is appended only when there is one
                    new Notice(message, 8000);
                    throw new Error(message);
                }
                // A Radial Timeline book opens with the manuscript title page,
                // which prints title, subtitle and author; Pandoc must not print
                // its own title block above it. Plain notes keep Pandoc's.
                const { title: _title, subtitle: _subtitle, author: _author, ...customMetadata } = parseCustomPandocMetadata(this.plugin.settings.customPandocMetadata);
                const commentAuthor = bookMetaResolution.bookMeta?.author;
                const docxMetadata: Record<string, string | undefined> = plainSource
                    ? { ...customMetadata, title: bookMetaResolution.bookMeta?.title, author: commentAuthor }
                    : customMetadata;
                const wordTitlePage = plainSource
                    ? undefined
                    : { contactLines: (this.plugin.settings.wordTitlePageContact ?? '').split(/\r?\n/) }; // SAFE: no contact details saved yet, so the title page has only the word count corner
                // Manuscript format marks scenes with a # between them; a book
                // without chapters gets a heading per scene unless the author chose otherwise.
                // A book whose author is still deciding where chapters break can leave chapters and
                // parts out; the export then treats it as a book without them.
                // A Prologue or Epilogue keeps its heading.
                const omitChapters = !plainSource && bookSnapshot?.wordOmitChapters === true;
                const wordChapters = wordChapterMarkers(filteredSelection.chapterMarkersByScenePath ?? {}, omitChapters); // SAFE: a selection with no chapter markers has no chapters
                const wordSceneDivider = resolveWordSceneDivider(bookSnapshot?.wordSceneDivider, wordChapters);

                new Notice(t('ui.commandRegistrar.runningPandoc'));
                // A manuscript split into parts opens with one title page, in
                // Part 1, giving the whole book's word count. Every part is
                // assembled first, so that count is known.
                const assembledParts: Array<{ range: typeof partRanges[number]; text: string }> = [];
                let bookStoryWords = 0;
                for (const range of partRanges) {
                    const partSelection = this.sliceSelection(slicedSelection, range.start, range.end);
                    const assembled = await assembleManuscript(
                        partSelection.files,
                        manuscriptVault,
                        undefined,
                        result.tocMode === 'markdown',
                        filteredSelection.sortOrder,
                        result.tocMode !== 'none' && result.tocMode !== 'document',
                        bookMetaResolution.bookMeta,
                        filteredSelection.matterMetaByPath,
                        {
                            sourceNotes: plainSource ? 'docx' : undefined,
                            documentContents: result.tocMode === 'document' ? { format: 'docx', depth: contentsDepth(result.tocDepth), chapters: wordChapters } : undefined,
                            chapterMarkersByScenePath: wordChapters,
                            omitPartHeadings: omitChapters,
                            sceneHeadingRenderMode: wordSceneDivider === 'scene-break' ? 'word-scene-break' : 'word-scene-heading',
                            sceneHeadingMode: wordSceneDivider === 'scene-break' ? undefined : wordSceneDivider,
                            includeSceneIdInToc: result.includeSceneIdInToc === true,
                            includeSceneIdInHeading: result.includeSceneIdInHeading === true,
                            bookPageOrder,
                            omittedGeneratedPages,
                            includeMatterPages: includeMatter,
                            wordTitlePage: isSplitRun ? undefined : wordTitlePage,
                        }
                    );
                    this.assertNoSceneReadFailures(assembled);

                    if (!isProof && result.updateWordCounts && !plainSource) {
                        await updateSceneWordCounts(this.app, partSelection.files, assembled.scenes);
                    }
                    bookStoryWords += countStoryWords(assembled.scenes);
                    assembledParts.push({ range, text: assembled.text });
                }

                for (const [partIndex, { range, text }] of assembledParts.entries()) {
                    const partText = isSplitRun && wordTitlePage && partIndex === 0
                        ? prependWordTitlePage(text, wordTitlePage, bookStoryWords, bookMetaResolution.bookMeta)
                        : text;
                    // Reader-facing cleanup posture (same as PDF): comments,
                    // links, callouts, task markers stripped per modal toggles.
                    const sanitizedText = sanitizeCompiledManuscriptForPdf(partText, cleanupOptions);
                    // Author queries kept for review become Word margin comments, so an
                    // editor can answer each one in its comment thread.
                    const docxText = convertAuthorQueriesToWordComments(sanitizedText, { author: commentAuthor });

                    const renderedFilename = isSplitRun
                        ? `${baseTitle} - Part ${range.part}.docx`
                        : buildExportFilename({
                            exportType: 'manuscript',
                            order: effectiveOrder,
                            subplotFilter: effectiveSubplot,
                            manuscriptPreset: result.manuscriptPreset,
                            extension,
                            fileStem: ctx.fileStem
                        });
                    const publishedPath = await runPandocOnContent(docxText, `${absoluteOutputFolder}/${renderedFilename}`, {
                        targetFormat: 'docx',
                        documentContents: result.tocMode === 'document',
                        tocDepth: result.tocDepth,
                        referenceDocPath: referenceDoc.path,
                        lineBreaksAsParagraphs: result.lineBreaksAsParagraphs === true,
                        workingDir: absoluteOutputFolder,
                        pandocPath: this.plugin.settings.pandocPath,
                        metadata: docxMetadata
                    });
                    renderedPaths.push(`${outputFolder}/${path.basename(publishedPath)}`);
                }

                return await finish({
                    renderedPath: renderedPaths[0],
                    renderedPaths,
                    outputFolder,
                    messages: statusMessages
                });
            }

            if (result.outputFormat !== 'pdf') {
                throw new Error(`Unsupported manuscript output format: ${result.outputFormat}`);
            }

            const layout = getLayoutById(this.plugin, selectedLayoutIdForExport);
            if (!layout) {
                new Notice(t('ui.commandRegistrar.noPandocLayout'));
                return {};
            }
            if (layout.bundled) {
                const bundledInstall = await ensureBundledLayoutInstalledForExport(this.plugin, layout);
                if (bundledInstall.installed) {
                    new Notice(t('ui.commandRegistrar.installedBundledLayout', { name: layout.name }));
                }
            }
            // A style saved by the design wizard loads an included font from
            // the vault by absolute path: make sure the files are there and
            // the path matches where this vault is now.
            await refreshDesignedLayoutFontsForExport(this.plugin, layout);
            let layoutValidation = validatePandocLayout(this.plugin, layout);
            if (!layoutValidation.valid && layout.bundled) {
                const bundledInstall = await ensureBundledLayoutInstalledForExport(this.plugin, layout);
                if (bundledInstall.installed) {
                    new Notice(t('ui.commandRegistrar.installedBundledLayout', { name: layout.name }));
                    layoutValidation = validatePandocLayout(this.plugin, layout);
                }
            }
            if (!layoutValidation.valid) {
                new Notice(t('ui.commandRegistrar.layoutInvalid', { name: layout.name, error: String(layoutValidation.error) }));
                return {};
            }
            // An imported template is the author's own LaTeX. It exports only
            // while the file is the one that last built a test PDF; the export
            // dialog already blocks this, and the runner refuses it as well.
            const isImportedLayout = layout.origin === 'imported';
            const importedBlock = isImportedLayout ? describeImportedTemplateBlock(this.plugin, layout) : null;
            if (importedBlock) {
                new Notice(importedBlock.message, 8000);
                return {};
            }

            const absoluteOutputFolder = getVaultAbsolutePath(this.plugin, outputFolder);
            if (!absoluteOutputFolder) {
                new Notice(t('ui.commandRegistrar.pandocExportUnsupported'));
                return {};
            }

            const templatePath = resolveTemplatePath(this.plugin, layout.path);
            const shouldSaveMarkdown = !isProof && (result.saveMarkdownArtifact ?? true);
            if (isProof) dependencies.set(templatePath, { kind: 'file', path: templatePath, sha256: hashProofInput(await fs.readFile(templatePath)) });
            // Headings, chapter and part markers, and structural macros are the
            // layout's decision (see buildLayoutAssemblyOptions).
            const modernClassicLayoutOptions = this.resolveModernClassicLayoutOptions(layout.id, bookSnapshot);
            const layoutAssemblyOptions = buildLayoutAssemblyOptions(layout, {
                chapterMarkersByScenePath: filteredSelection.chapterMarkersByScenePath,
                savedSceneHeadingMode: this.resolveLayoutSceneHeadingMode(layout.id, bookSnapshot),
                partEpigraphs: modernClassicLayoutOptions?.partEpigraphs,
                partEpigraphAttributions: modernClassicLayoutOptions?.partEpigraphAttributions,
            });
            // Base metadata from BookMeta; custom metadata layers on top but
            // never overrides title/author (BookMeta is the single source of
            // truth for those — running heads and the title page depend on it).
            const pandocMetadata: Record<string, string | undefined> = {
                ...parseCustomPandocMetadata(this.plugin.settings.customPandocMetadata),
                title: bookMetaResolution.bookMeta?.title,
                author: bookMetaResolution.bookMeta?.author,
            };
            // Preamble injection: opt-in binding gutter + custom LaTeX. User
            // preamble comes last so its definitions win.
            const headerIncludeParts: string[] = [];
            if (this.plugin.settings.pdfBindingGutter === true) {
                headerIncludeParts.push(BINDING_GUTTER_LATEX);
            }
            if (this.plugin.settings.customLatexPreamble?.trim()) {
                headerIncludeParts.push(this.plugin.settings.customLatexPreamble.trim());
            }
            const headerIncludes = headerIncludeParts.length > 0
                ? headerIncludeParts.join('\n')
                : undefined;
            const fontDiagnostics = getTemplateFontDiagnostics(templatePath);
            if (fontDiagnostics.fontsEmbeddedInPdf) {
                statusMessages.push(t('ui.commandRegistrar.fontEmbedding'));
            }
            // Not for an imported template: it built a test PDF with its fonts,
            // which says more than a scan of the font names in its file.
            if (!isImportedLayout && fontDiagnostics.missingRequiredFonts.length > 0) {
                const fontWarning = t('ui.commandRegistrar.missingSystemFonts', { fonts: fontDiagnostics.missingRequiredFonts.join(', ') });
                statusMessages.push(fontWarning);
                new Notice(fontWarning);
            }

            // ── STRICT FONT POLICY (Phase 1) ──────────────────────────────
            // Belt-and-suspenders defense — even if the modal's Export-button
            // gating is bypassed, the actual export call must refuse to
            // compile when the layout's required font is not installed. The
            // generator emits a hard `\PackageError` for the same condition,
            // but we surface a clean Obsidian-level error here so the user
            // never sees a raw LaTeX failure.
            //
            // Triggers only for PDF format. Markdown export already returned
            // earlier in this method.
            const structuredFontDiag = getStructuredFontDiagnostic(layout);
            if (structuredFontDiag.state !== 'ok') {
                const primary = structuredFontDiag.primaryFontName;
                const hint = structuredFontDiag.installHint?.message
                    ?? t('ui.commandRegistrar.installFontHint');
                const blockMessage = t('ui.commandRegistrar.requiredFontMissing', { font: primary, hint });
                new Notice(blockMessage, 8000);
                statusMessages.push(blockMessage);
                throw new Error(blockMessage);
            }

            new Notice(t('ui.commandRegistrar.runningPandoc'));
            for (const range of partRanges) {
                const partSelection = this.sliceSelection(slicedSelection, range.start, range.end);
                const assembled = await assembleManuscript(
                    partSelection.files,
                    manuscriptVault,
                    undefined,
                    result.tocMode === 'markdown',
                    filteredSelection.sortOrder,
                    result.tocMode !== 'none' && result.tocMode !== 'document',
                    bookMetaResolution.bookMeta,
                    filteredSelection.matterMetaByPath,
                    {
                        sourceNotes: plainSource ? 'pdf' : undefined,
                        documentContents: result.tocMode === 'document' ? { format: 'pdf', depth: contentsDepth(result.tocDepth), chapters: filteredSelection.chapterMarkersByScenePath } : undefined,
                        ...layoutAssemblyOptions,
                        includeSceneIdInToc: result.includeSceneIdInToc === true,
                        includeSceneIdInHeading: result.includeSceneIdInHeading === true,
                        sceneIdFormat: 'plain',
                        bookPageOrder,
                        omittedGeneratedPages,
                        includeMatterPages: includeMatter,
                    }
                );
                this.assertNoSceneReadFailures(assembled);
                if (isProof) {
                    assembled.scenes.forEach(scene => { if (scene.sourcePath) proofWordCounts[scene.sourcePath] = scene.wordCount; });
                }

                if (!isProof && result.updateWordCounts && !plainSource) {
                    await updateSceneWordCounts(this.app, partSelection.files, assembled.scenes);
                }

                const compiledMarkdown = assembled.text;
                const sanitizedMarkdown = sanitizeCompiledManuscriptForPdf(compiledMarkdown, cleanupOptions);

                if (shouldSaveMarkdown) {
                    const basePrecursorName = isSplitRun
                        ? `${baseTitle} - Part ${range.part}.md`
                        : buildPrecursorFilename(
                            ctx.fileStem,
                            result.manuscriptPreset || 'novel',
                            effectiveOrder,
                            effectiveSubplot
                        );
                    const artifactNames = this.buildSanitizedArtifactNames(basePrecursorName);
                    const compiledPath = `${outputFolder}/${artifactNames.compiledName}`;
                    const sanitizedPath = `${outputFolder}/${artifactNames.sanitizedName}`;
                    const wroteCompiled = await writeOutput(compiledPath, compiledMarkdown, 'manuscript-compiled-artifact');
                    const wroteSanitized = await writeOutput(sanitizedPath, sanitizedMarkdown, 'manuscript-sanitized-artifact');
                    if (wroteCompiled) savedPaths.push(compiledPath);
                    if (wroteSanitized) savedPaths.push(sanitizedPath);
                }

                const renderedFilename = isSplitRun
                    ? `${baseTitle} - Part ${range.part}.pdf`
                    : buildExportFilename({
                        exportType: 'manuscript',
                        order: effectiveOrder,
                        subplotFilter: effectiveSubplot,
                        manuscriptPreset: result.manuscriptPreset,
                        extension,
                        fileStem: ctx.fileStem,
                        layoutAbbreviation: getLayoutAbbreviation(layout)
                    });
                const renderedAbsolutePath = `${absoluteOutputFolder}/${renderedFilename}`;

                const publishedPath = await runPandocOnContent(sanitizedMarkdown, renderedAbsolutePath, {
                    targetFormat: 'pdf',
                    documentContents: result.tocMode === 'document',
                    tocDepth: result.tocDepth,
                    templatePath,
                    headerIncludes,
                    lineBreaksAsParagraphs: result.lineBreaksAsParagraphs === true,
                    disableShellEscape: isImportedLayout,
                    workingDir: isProof ? path.dirname(path.dirname(absoluteOutputFolder)) : absoluteOutputFolder,
                    pandocPath: this.plugin.settings.pandocPath,
                    metadata: pandocMetadata
                }).catch((error: unknown) => {
                    // Say whose LaTeX failed, and show what LaTeX printed.
                    if (!isImportedLayout) throw error;
                    const failure = categorizeExportError(error);
                    const latexLines = extractLatexErrorLines(failure.rawOutput ?? ''); // SAFE: a failure with no tool output has no LaTeX lines, so the error is not the template's
                    // Only a LaTeX error ("! ...") is the template's; anything
                    // else keeps the message it already has.
                    if (!latexLines[0]?.startsWith('!')) throw failure;
                    // A font or package this computer lacks is named outright.
                    const cause = identifyLatexMissingCause(failure.rawOutput ?? ''); // SAFE: no output means no cause to name
                    failure.message = cause?.kind === 'font' ? t('ui.commandRegistrar.importedTemplateMissingFont', { name: layout.name, font: fontNameWithSpelling(cause.name) })
                        : cause?.kind === 'package' ? t('ui.commandRegistrar.importedTemplateMissingPackage', { name: layout.name, package: cause.name })
                        : t('ui.commandRegistrar.importedTemplateFailed', { name: layout.name });
                    failure.detail = latexLines.join('\n');
                    throw failure;
                });

                renderedPaths.push(`${outputFolder}/${path.basename(publishedPath)}`);
            }

            if (isProof) {
                for (const proofPath of renderedPaths) {
                    dependencies.set(proofPath, { kind: 'vault', path: proofPath, sha256: hashProofInput(await fs.readFile(`${absoluteOutputFolder}/${path.basename(proofPath)}`)) });
                }
                const receipt: ManuscriptProofReceipt = {
                    schemaVersion: 1, generatedAt: new Date().toISOString(), configurationKey,
                    styleName: layout.name,
                    dependencies: [...dependencies.values()], renderedPaths, sourceWordCounts: proofWordCounts,
                    bookSourceFolder: bookSnapshot?.sourceFolder,
                };
                await this.app.vault.adapter.write(`${outputFolder}/proof.json`, JSON.stringify(receipt, null, 2)); // SAFE: proof byte reads and sidecar writes use exact local job paths, including PDFs not yet indexed by Obsidian.
                return { renderedPath: renderedPaths[0], renderedPaths, outputFolder, proof: receipt };
            }
            const activeBook = this.plugin.settings.books.find(book => book.id === bookSnapshot?.id);
            if (activeBook) {
                if (!activeBook.lastUsedPandocLayoutByPreset) {
                    activeBook.lastUsedPandocLayoutByPreset = {};
                }
                activeBook.lastUsedPandocLayoutByPreset[result.manuscriptPreset || 'novel'] = layout.id;
            }
            if (result.exportProfileId) {
                this.plugin.settings.lastUsedExportProfileId = result.exportProfileId;
                if (activeBook) {
                    const preferences = Array.isArray(this.plugin.settings.bookPublishingPreferences)
                        ? [...this.plugin.settings.bookPublishingPreferences]
                        : [];
                    const index = preferences.findIndex(entry => entry.bookId === activeBook.id);
                    if (index >= 0) {
                        preferences[index] = {
                            ...preferences[index],
                            lastUsedExportProfileId: result.exportProfileId,
                        };
                    } else {
                        preferences.push({
                            bookId: activeBook.id,
                            lastUsedExportProfileId: result.exportProfileId,
                            preferredTemplateProfileIdByContext: result.manuscriptPreset && result.exportProfileTemplateId
                                ? { [result.manuscriptPreset]: result.exportProfileTemplateId }
                                : undefined,
                        });
                    }
                    this.plugin.settings.bookPublishingPreferences = preferences;
                }
            }
            await this.plugin.saveSettings();

            return await finish({
                savedPath: savedPaths[0],
                renderedPath: renderedPaths[0],
                savedPaths,
                renderedPaths,
                outputFolder,
                messages: statusMessages
            });
        } catch (error) {
            const failure = categorizeExportError(error);
            failure.completedPaths = [...savedPaths, ...renderedPaths];
            if (!isProof && !checkingDelivery && actualOutputFolder && failure.completedPaths.length) {
                try {
                    failure.delivery = await checkExportDelivery(this.plugin, result, { savedPaths, renderedPaths, outputFolder: actualOutputFolder }, ctx.title, sourcePaths, failure.message);
                } catch (receiptError) {
                    failure.detail = `${failure.detail || ''}\n${t('ui.commandRegistrar.deliveryRecordNotSaved', { error: receiptError instanceof Error ? receiptError.message : String(receiptError) })}`.trim();
                }
            }
            new Notice(failure.message);
            console.error(error);
            throw failure;
        }
        return {};
    }

    private buildPreflightExportFailure(
        snapshot: PublishingValidationSnapshot,
        context: {
            exportType: 'manuscript' | 'outline';
            outputFormat: 'pdf' | 'markdown' | 'docx' | 'csv' | 'json';
            includeMatter?: boolean;
        }
    ): ExportFailure | null {
        const issues = getExportValidationIssues(snapshot, context);
        const blocking = issues.find(issue => issue.level === 'error');
        if (!blocking) return null;

        const detailLines = issues.map(issue => issue.message);

        let category: ConstructorParameters<typeof ExportFailure>[0]['category'] = 'pandoc_compile_failure';
        if (blocking.code.includes('pandoc') || blocking.code.includes('engine') || blocking.code.includes('font')) {
            category = 'missing_dependency';
        } else if (blocking.code.includes('layout') || blocking.code.includes('template') || blocking.code.includes('profile') || blocking.code.includes('compatibility')) {
            category = 'invalid_template';
        } else if (blocking.scope === 'book-meta') {
            category = 'missing_metadata';
        }

        return new ExportFailure({
            category,
            message: blocking.message,
            detail: detailLines.join('\n') || blocking.detail,
        });
    }

    private sliceSelection(
        selection: ManuscriptSceneSelection,
        start?: number,
        end?: number,
        keepMatterOutsideRange = false
    ): ManuscriptSceneSelection {
        if (!start && !end) return selection;

        if (!keepMatterOutsideRange) {
            const startIdx = (start || 1) - 1;
            const endIdx = end || selection.files.length;
            const indices = Array.from(
                { length: Math.max(0, endIdx - startIdx) },
                (_unused, offset) => startIdx + offset
            );
            return this.pickSelectionIndices(selection, indices);
        }

        const matterPaths = selection.matterMetaByPath;
        const sceneIndices: number[] = [];
        const matterIndices = new Set<number>();

        selection.files.forEach((file, index) => {
            const isMatter = !!(matterPaths && matterPaths.has(file.path));
            if (isMatter) {
                matterIndices.add(index);
            } else {
                sceneIndices.push(index);
            }
        });

        if (sceneIndices.length === 0) return selection;

        const normalizedStart = Math.max(1, Math.min(start || 1, sceneIndices.length));
        const normalizedEnd = Math.max(normalizedStart, Math.min(end || sceneIndices.length, sceneIndices.length));
        const selectedSceneIndices = new Set(sceneIndices.slice(normalizedStart - 1, normalizedEnd));

        const keepIndices: number[] = [];
        selection.files.forEach((_file, index) => {
            if (matterIndices.has(index) || selectedSceneIndices.has(index)) {
                keepIndices.push(index);
            }
        });

        return this.pickSelectionIndices(selection, keepIndices);
    }

    private pickSelectionIndices(selection: ManuscriptSceneSelection, indices: number[]): ManuscriptSceneSelection {
        const clamped = indices.filter(index => index >= 0 && index < selection.files.length);
        return {
            files: clamped.map(index => selection.files[index]),
            titles: clamped.map(index => selection.titles[index]),
            whenDates: clamped.map(index => selection.whenDates[index]),
            acts: clamped.map(index => selection.acts[index]),
            sceneNumbers: clamped.map(index => selection.sceneNumbers[index]),
            subplots: clamped.map(index => selection.subplots[index]),
            synopses: clamped.map(index => selection.synopses[index]),
            runtimes: clamped.map(index => selection.runtimes[index]),
            wordCounts: clamped.map(index => selection.wordCounts[index]),
            matterMetaByPath: selection.matterMetaByPath,
            chapterMarkersByScenePath: selection.chapterMarkersByScenePath,
            sortOrder: selection.sortOrder
        };
    }

    private async writeVaultTextFile(vaultPath: string, content: string, operation: string): Promise<boolean> {
        const managedMarker = vaultPath.toLowerCase().endsWith('.md')
            ? `<!-- Radial Timeline Managed Output: ${operation} -->`
            : undefined;
        const result = await writeManagedOutput(this.app, vaultPath, content, {
            operation,
            managedMarker,
            unmanagedOverwritePrompt: (file) => t('ui.commandRegistrar.overwriteOutputPrompt', { path: file.path })
        });
        if (result.skipped) {
            return false;
        }
        if (result.snapshotPath) {
            new Notice(t('ui.commandRegistrar.archivedBeforeOverwrite', { path: result.snapshotPath }));
        }
        return true;
    }

    /** Create the folder when the vault lacks it; unlike ensureVaultFolderPath, this does not walk each parent. */
    private async ensureFolder(path: string): Promise<void> {
        if (!this.app.vault.getAbstractFileByPath(path)) {
            await this.app.vault.createFolder(path);
        }
    }

    private async ensureVaultFolderPath(folderPath: string): Promise<void> {
        const parts = folderPath.split('/').filter(Boolean);
        let current = '';
        for (const part of parts) {
            current = current ? `${current}/${part}` : part;
            if (!this.app.vault.getAbstractFileByPath(current)) {
                await this.app.vault.createFolder(current);
            }
        }
    }

    private async createSplitOutputFolder(baseOutputFolder: string, baseTitle: string): Promise<string> {
        const safeStamp = new Date().toISOString().replace(/[:.]/g, '-');
        const splitFolder = `${baseOutputFolder}/${baseTitle} - Split ${safeStamp}`;
        await this.ensureVaultFolderPath(splitFolder);
        return splitFolder;
    }

    private resolveModernClassicLayoutOptions(layoutId: string, activeBook: BookProfile | null): BookLayoutOptions | undefined {
        if (!activeBook || !layoutId) return undefined;
        const scopedOptions = activeBook.layoutOptions?.[layoutId];
        if (!scopedOptions) return undefined;

        const normalizeList = (values: unknown): string[] | undefined => {
            if (!Array.isArray(values)) return undefined;
            const normalized = values.map(value => (typeof value === 'string' ? value.trim() : ''));
            return normalized.some(value => value.length > 0) ? normalized : undefined;
        };
        const partEpigraphs = normalizeList(scopedOptions.partEpigraphs);
        const partEpigraphAttributions = normalizeList(scopedOptions.partEpigraphAttributions);
        if (!partEpigraphs && !partEpigraphAttributions) return undefined;
        return {
            ...(partEpigraphs ? { partEpigraphs } : {}),
            ...(partEpigraphAttributions ? { partEpigraphAttributions } : {})
        };
    }

    private resolveLayoutSceneHeadingMode(layoutId: string, activeBook: BookProfile | null): ManuscriptSceneHeadingMode | undefined {
        if (!layoutId) return undefined;
        const mode = activeBook?.layoutOptions?.[layoutId]?.sceneHeadingMode;
        if (mode === 'scene-number' || mode === 'scene-number-title' || mode === 'title-only') {
            return mode;
        }
        return undefined;
    }

    private openCreateNoteModal(): void {
        new CreateRtNoteModal(this.app, async (subtypeId) => {
            await this.createNoteFromSubtype(subtypeId);
        }).open();
    }

    private async createNoteFromSubtype(subtypeId: RtNoteSubtypeId): Promise<void> {
        switch (subtypeId) {
            case 'basic-scene':
                await this.createSceneNote('base');
                return;
            case 'advanced-scene':
                await this.createSceneNote('advanced');
                return;
            case 'screenplay-scene':
                await this.createSceneNote('screenplay');
                return;
            case 'podcast-scene':
                await this.createSceneNote('podcast');
                return;
            case 'front-matter':
                await this.createMatterNote('Frontmatter');
                return;
            case 'back-matter':
                await this.createMatterNote('Backmatter');
                return;
            case 'backdrop':
                await this.createBackdropNote();
                return;
            case 'bookmeta':
                await this.createBookMetaNote();
                return;
            case 'beat':
                await this.createBeatNote();
                return;
            case 'character':
                await this.createEntityNote('character');
                return;
            case 'place':
                await this.createEntityNote('place');
                return;
        }
    }

    /**
     * Create a Character or Place profile note in the entity folder that sits
     * parallel to the active book's scene folder (author-vault convention).
     */
    private async createEntityNote(kind: EntityKind): Promise<void> {
        const book = await ensureActiveBookFolder(this.plugin);
        if (!book) return;
        try {
            const folderPath = entityFolderFor(sanitizeSourcePath(book.sourceFolder), kind);
            if (folderPath && !this.app.vault.getAbstractFileByPath(folderPath)) {
                await this.app.vault.createFolder(folderPath);
            }
            const label = kind === 'character' ? 'Character' : 'Place';
            let path = `${folderPath}/New ${label}.md`;
            for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) {
                path = `${folderPath}/New ${label} ${i}.md`;
            }
            const content = buildEntityNoteContent(kind, { book: book.title ?? '', sceneCount: 0 }); // SAFE: entity-note header field; an untitled book leaves the header blank rather than inventing a name
            const newFile = await this.app.vault.create(path, content);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(newFile);
            const createdName = String(path.split('/').pop());
            new Notice(kind === 'character'
                ? t('ui.commandRegistrar.createdCharacterNote', { name: createdName })
                : t('ui.commandRegistrar.createdPlaceNote', { name: createdName }));
        } catch (error) {
            const msg = (error as Error)?.message || String(error);
            new Notice(kind === 'character'
                ? t('ui.commandRegistrar.characterNoteFailed', { error: msg })
                : t('ui.commandRegistrar.placeNoteFailed', { error: msg }));
        }
    }

    private isUnsupportedExportConfig(options: ManuscriptModalResult): boolean {
        if (options.outputFormat !== 'markdown' && options.outputFormat !== 'pdf' && options.outputFormat !== 'docx') return true;
        return false;
    }

    /**
     * Create a new scene note with basic, advanced, screenplay, or podcast template.
     */
    private async createSceneNote(type: 'base' | 'advanced' | 'screenplay' | 'podcast'): Promise<void> {
        const book = await ensureActiveBookFolder(this.plugin);
        if (!book) return;
        const sourcePath = book.sourceFolder;

        try {
            const sanitizedPath = sanitizeSourcePath(sourcePath);

            const nameMap: Record<string, string> = {
                base: '1 Basic Scene.md',
                advanced: '1 Advanced Scene.md',
                screenplay: 'Screenplay Scene.md',
                podcast: 'Podcast Scene.md'
            };
            const defaultName = nameMap[type] || 'Basic Scene.md';
            const filename = buildInitialSceneFilename(defaultName);
            await this.ensureFolder(sanitizedPath);

            const path = `${sanitizedPath}/${filename}`;

            // Basic and Advanced are the author's explicit choice; the format scenes follow the setting.
            const template = type === 'base' || type === 'advanced'
                ? getSceneTemplate(this.plugin.settings, type === 'advanced')
                : getSceneTemplate(this.plugin.settings);

            // When is intentionally left blank — the author sets the scene's
            // chronology via Timeline Order Normalizer or by editing the YAML.
            const content = generateSceneContent(template, {
                act: 1,
                when: '',
                due: formatLocalDateKey(),
                sceneNumber: 1,
                subplots: [getMainPlotName()],
                character: type === 'podcast' ? 'HOST' : 'Hero',
                place: type === 'screenplay' ? 'INT. LOCATION' : 'Unknown',
                characterList: type === 'podcast' ? ['HOST', 'GUEST'] : ['Hero'],
                placeList: type === 'screenplay' ? ['INT. LOCATION'] : ['Unknown']
            });

            let finalContent = ensureSceneTemplateFrontmatter(content).frontmatter;

            if (type === 'screenplay') {
                finalContent = finalContent.replace(/^(Runtime:)\s*$/m, '$1 3:00');
            } else if (type === 'podcast') {
                finalContent = finalContent.replace(/^(Runtime:)\s*$/m, '$1 8:00');
            }

            let body = '';
            if (type === 'screenplay') {
                body = SCREENPLAY_BODY_SCAFFOLD;
            } else if (type === 'podcast') {
                body = PODCAST_BODY_SCAFFOLD;
            }

            const fileContent = `---\n${finalContent}\n---\n\n${body}`;

            const newFile = await this.app.vault.create(path, fileContent);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(newFile);

            const createdMessages: Record<typeof type, string> = {
                base: t('ui.commandRegistrar.createdCoreSceneNote', { name: filename }),
                advanced: t('ui.commandRegistrar.createdAdvancedSceneNote', { name: filename }),
                screenplay: t('ui.commandRegistrar.createdScreenplaySceneNote', { name: filename }),
                podcast: t('ui.commandRegistrar.createdPodcastSceneNote', { name: filename })
            };
            new Notice(createdMessages[type]);
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            new Notice(t('ui.commandRegistrar.sceneNoteFailed', { error: msg }));
        }
    }

    /**
     * Create a new front-matter or back-matter note.
     */
    private async createMatterNote(classValue: 'Frontmatter' | 'Backmatter'): Promise<void> {
        const book = await ensureActiveBookFolder(this.plugin);
        if (!book) return;
        const sourcePath = book.sourceFolder;

        try {
            const sanitizedPath = sanitizeSourcePath(sourcePath);
            const isFront = classValue === 'Frontmatter';
            const defaultPrefix = isFront ? '0.01' : '200.01';
            const defaultLabel = isFront ? 'Front Matter' : 'Back Matter';
            const defaultName = `${defaultPrefix} ${defaultLabel}.md`;
            const filename = buildInitialSceneFilename(defaultName);
            await this.ensureFolder(sanitizedPath);

            const filePath = `${sanitizedPath}/${filename}`;
            const yaml = `Class: ${classValue}`;

            const fileContent = `---\n${yaml}\n---\n\n`;

            const newFile = await this.app.vault.create(filePath, fileContent);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(newFile);
            new Notice(isFront
                ? t('ui.commandRegistrar.createdFrontMatterNote', { name: filename })
                : t('ui.commandRegistrar.createdBackMatterNote', { name: filename }));
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            new Notice(classValue === 'Frontmatter'
                ? t('ui.commandRegistrar.frontmatterNoteFailed', { error: msg })
                : t('ui.commandRegistrar.backmatterNoteFailed', { error: msg }));
        }
    }

    private async createBookMetaNote(): Promise<void> {
        const targetFolder = await this.resolveBookMetaFolder();
        if (targetFolder === null) return;

        try {
            if (targetFolder && !this.app.vault.getAbstractFileByPath(targetFolder)) {
                await this.app.vault.createFolder(targetFolder);
            }

            const filePath = this.buildCopySafeVaultPath(targetFolder, '000 BookMeta.md');
            const currentYear = new Date().getFullYear();
            const yaml = [
                'Class: BookMeta',
                'Book:',
                '  title: "Untitled Manuscript"',
                '  subtitle: ""',
                '  author: "Author"',
                'Rights:',
                '  copyright_holder: "Copyright Holder"',
                `  year: ${currentYear}`,
                'Identifiers:',
                '  isbn_paperback: "000-0-00-000000-0"',
                'Publisher:',
                '  name: "Publisher"',
                '  imprint: "Imprint"',
                '  edition: "1"',
                'Frontmatter:',
                '  title_page_note: ""',
                '  dedication: ""',
                '  epigraph_quote: ""',
                '  epigraph_attribution: ""',
                'Backmatter:',
                '  acknowledgments: ""',
                '  about_author: ""',
                '  author_note: ""',
                '  other_works: ""',
                'Production:',
                '  imprint: "Imprint"',
                '  edition: "1"',
                '  print_location: "City, Country"'
            ].join('\n');

            const fileContent = `---\n${yaml}\n---\n\n`;
            const newFile = await this.app.vault.create(filePath, fileContent);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(newFile);
            new Notice(t('ui.commandRegistrar.createdBookMetaNote', { name: newFile.name }));
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            new Notice(t('ui.commandRegistrar.bookMetaNoteFailed', { error: msg }));
        }
    }

    private async resolveBookMetaFolder(): Promise<string | null> {
        const activeSource = getActiveBookExportContext(this.plugin).sourceFolder.trim();
        if (activeSource) {
            return sanitizeSourcePath(activeSource);
        }

        const book = await ensureActiveBookFolder(this.plugin);
        if (!book) return null;
        return sanitizeSourcePath(book.sourceFolder);
    }

    private buildCopySafeVaultPath(folderPath: string, baseFilename: string): string {
        const extIdx = baseFilename.lastIndexOf('.');
        const stem = extIdx > 0 ? baseFilename.slice(0, extIdx) : baseFilename;
        const ext = extIdx > 0 ? baseFilename.slice(extIdx) : '';
        const join = (name: string): string => folderPath ? `${folderPath}/${name}` : name;

        let attempt = 0;
        let candidateName = baseFilename;
        let candidatePath = join(candidateName);
        while (this.app.vault.getAbstractFileByPath(candidatePath)) {
            attempt += 1;
            candidateName = attempt === 1
                ? `${stem} (copy)${ext}`
                : `${stem} (copy ${attempt})${ext}`;
            candidatePath = join(candidateName);
        }
        return candidatePath;
    }

    /**
     * Create a new backdrop note.
     */
    private async createBackdropNote(): Promise<void> {
        const book = await ensureActiveBookFolder(this.plugin);
        if (!book) return;
        const sourcePath = book.sourceFolder;

        try {
            const sanitizedPath = sanitizeSourcePath(sourcePath);
            const filename = buildInitialBackdropFilename();
            await this.ensureFolder(sanitizedPath);

            const path = `${sanitizedPath}/${filename}`;

            // Build backdrop template from single source of truth
            const template = getTemplateParts('Backdrop', this.plugin.settings).merged;

            // When/End are left blank — the author sets backdrop dates explicitly.
            const content = template
                .replace(/{{When}}/g, '')
                .replace(/{{End}}/g, '');
            const withReferenceId = ensureReferenceIdTemplateFrontmatter(content, 'Backdrop');

            const fileContent = `---\n${withReferenceId.frontmatter}\n---\n\n`;

            const newFile = await this.app.vault.create(path, fileContent);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(newFile);
            new Notice(t('ui.commandRegistrar.createdBackdropNote', { name: filename }));
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            new Notice(t('ui.commandRegistrar.backdropNoteFailed', { error: msg }));
        }
    }

    /**
     * Create a single beat note with the active beat template.
     */
    private async createBeatNote(): Promise<void> {
        const book = await ensureActiveBookFolder(this.plugin);
        if (!book) return;
        const sourcePath = book.sourceFolder;

        try {
            const sanitizedPath = sanitizeSourcePath(sourcePath);
            await this.ensureFolder(sanitizedPath);

            const template = getTemplateParts('Beat', this.plugin.settings).merged;
            const content = template
                .replace(/{{Act}}/g, '1')
                .replace(/{{Purpose}}/g, '""')
                .replace(/{{Description}}/g, '""')
                .replace(/{{BeatModel}}/g, '')
                .replace(/{{Range}}/g, '');
            const withReferenceId = ensureReferenceIdTemplateFrontmatter(content, 'Beat');

            const filePath = this.buildCopySafeVaultPath(sanitizedPath, 'Beat.md');
            const fileContent = `---\n${withReferenceId.frontmatter}\n---\n\n`;

            const newFile = await this.app.vault.create(filePath, fileContent);
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(newFile);
            new Notice(t('ui.commandRegistrar.createdBeatNote'));
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            new Notice(t('ui.commandRegistrar.beatNoteFailed', { error: msg }));
        }
    }

}

// ═══════════════════════════════════════════════════════════════════════════════
// BODY SCAFFOLDS — appended after YAML frontmatter for format-specific scenes
// ═══════════════════════════════════════════════════════════════════════════════

const SCREENPLAY_BODY_SCAFFOLD = [
    'INT. LOCATION - DAY',
    '',
    'Action description.',
    '',
    '                    CHARACTER',
    '          Dialogue here.',
    '',
    ''
].join('\n');

const PODCAST_BODY_SCAFFOLD = [
    '[SEGMENT: INTRODUCTION - 0:00]',
    '',
    'HOST: Opening line.',
    '',
    '[SFX: Theme music]',
    '',
    '[SEGMENT: MAIN DISCUSSION - 2:00]',
    '',
    'HOST: Question or transition.',
    '',
    'GUEST: Response.',
    '',
    '[SEGMENT: CLOSING]',
    '',
    'HOST: Closing remarks.',
    '',
    '[END]',
    '',
    ''
].join('\n');
