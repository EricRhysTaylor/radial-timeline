/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * One drop: a manuscript becomes a timeline in one tab. The drop screen, then
 * the review beside the book's own timeline. The review works in memory.
 * Import writes the notes (importBook.ts), and the timeline opens on the book.
 */

import { ButtonComponent, Component, ItemView, Notice, setIcon, TFile, TFolder, type WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { nameList, renderScrivenerProblems } from '../modals/OnboardingScrivenerReview';
import { OnboardingService } from '../onboarding/OnboardingService';
import { basename } from '../onboarding/paths';
import { t, tCount } from '../i18n';
import type { BookProfile } from '../types/settings';
import { getConfiguredActCount, parseActLabels, resolveActLabel } from '../utils/acts';
import { paintPalette } from '../renderer/utils/subplotColors';
import { timelineSetup } from '../utils/bookSetup';
import { setAccessibleLabel } from '../utils/domTooltip';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { clockImpact, reviewText } from '../manuscriptReview/clockImpact';
import { renderTools } from '../manuscriptReview/reviewTools';
import { placeZoneNotes } from '../utils/sceneTiming';
import { Sections, inventory, renderCast, sectionPicker, words } from '../manuscriptReview/castPanel';
import { renderDraftStructure } from './structurePanel';
import { draftCast, withCast } from './draftCast';
import { draftBook, editScene, EditHistory, startingEdits, startingMapping, type DraftBook } from './importDraft';
import { TimelineMode } from '../modes/ModeDefinition';
import { draftMatches, draftTimings } from './draftTiming';
import { coverage, renderChronology, timeRows, timeButton, type TimeReview } from './timeReview';
import { resumeTiming, saveTiming, timingKey } from './timingCheckpoint';
import { getOverlappingBook } from '../utils/books';
import { countWritten, finishImport, importBook, obsidianImportDeps, planImport, undoImport, unfinishedImport, type ImportDeps, type ImportOutcome, type Allowed, type PlannedImport } from './importBook';
import { draftSubplotColors, drawImportWheel, importWheelSettings, type ImportWheel } from './importWheel';
import { renderDropPanel, renderDropWheel } from './dropScreen';
import { importNotice } from './importNotice';
import { FolderReview, pendingFolderWrite } from './FolderReview';
import { countSceneNotes } from '../onboarding/discovery';
import { readManuscript, titleFromSource, vaultChoice, type ManuscriptChoice, type ManuscriptFiles, type ManuscriptReading } from './readManuscript';
import { isLeftOut, refreshSceneTitles, renderReviewPanel, renderRingColors, wordsText, type ReviewFolds, type ReviewHost } from './reviewScreen';

export const ONE_DROP_VIEW_TYPE = 'radial-timeline-one-drop';

/** How long the wheel waits for the next keystroke before it is drawn again. */
const TYPING_PAUSE_MS = 200;

interface Review {
    /** Runs once the book is in. */
    onImported?: () => void;
    source: ManuscriptFiles;
    reading: Extract<ManuscriptReading, { kind: 'read' }>;
    history: EditHistory;
    time: TimeReview;
    cast: Sections;
    checkpoint?: string;
    confirmed?: boolean;
    resumePending?: boolean;
    folds: ReviewFolds;
    openScene: number | null;
}

/** The review as it was left. Closing the tab by mistake loses nothing; choosing another manuscript lets it go. */
let keptReview: Review | null = null;

/** The import being written. Closing the tab doesn't stop it, and opening it again shows this one. */
interface Writing {
    title: string;
    written: number;
    total: number;
    onProgress: () => void;
    outcome: Promise<ImportOutcome>;
}
let writing: Writing | null = null;
/** The undo under way. The next step waits for it, in this tab or another. */
let undoing: Promise<unknown> = Promise.resolve();

const NOT_STARTED = new Promise<ImportOutcome>(() => {});

/** Write a book, or the rest of one. When it is whole, the timeline opens on it. */
function startWriting(plugin: RadialTimelinePlugin, plan: PlannedImport, write: typeof importBook, onImported?: () => void): Writing {
    if (writing) return writing;
    const job: Writing = { title: plan.title, written: 0, total: plan.notes.length, onProgress: () => {}, outcome: NOT_STARTED };
    job.outcome = undoing.then(() => write(obsidianImportDeps(plugin), plan, written => { job.written = written; job.onProgress(); }))
        .catch((error: unknown): ImportOutcome => {
            console.error('One drop: the import stopped:', error);
            return { kind: 'stopped', plan, message: t('ui.oneDrop.importStopped', { message: error instanceof Error ? error.message : String(error) }) };
        })
        .then(async outcome => {
            writing = null;
            if (outcome.kind !== 'done') return outcome;
            if (plan.checkpoint?.startsWith('radial-timeline:drop-time:')) saveTiming(plugin.app, plan.checkpoint);
            keptReview = null;
            onImported?.();
            const result = t(outcome.keptChanges ? 'ui.dropTime.changedSummary' : 'ui.dropTime.checked');
            importNotice(plugin, outcome.plan.folder, t('ui.onboardingModal.importedNotice', { count: outcome.plan.notes.length, folder: outcome.plan.folder }) + '\n' + result);
            await plugin.getTimelineService().activateView();
            if (plugin.getActiveBook()?.id === plan.bookId) {
                const view = plugin.getTimelineViews()[0];
                await view?.getModeManager().switchMode(plan.chronologue ? TimelineMode.CHRONOLOGUE : TimelineMode.NARRATIVE);
            }
            return outcome;
        });
    writing = job;
    return job;
}

export class OneDropView extends ItemView {
    navigation = false;
    private readonly service: OnboardingService;
    private readonly deps: ImportDeps;
    /** Listeners of the screen on show. */
    private screen = new Component();
    /** Listeners inside the review panel, let go each time it is redrawn. */
    private panelEvents = new Component();
    private wheelTimer: number | null = null;
    private playing: number | null = null;
    /** The first screen, once it is on show. */
    private started: Promise<void> = Promise.resolve();
    private isAtDrop = false;

    constructor(leaf: WorkspaceLeaf, private readonly plugin: RadialTimelinePlugin) {
        super(leaf);
        this.service = new OnboardingService(plugin);
        this.deps = obsidianImportDeps(plugin);
    }

    getViewType(): string { return ONE_DROP_VIEW_TYPE; }
    getDisplayText(): string { return t('ui.onboardingModal.importTitle'); }
    getIcon(): string { return 'import'; }

    onOpen(): Promise<void> {
        this.contentEl.addClasses(['ert-ui', 'ert-one-drop']);
        // A tab Obsidian reopens at startup comes before the vault's file list, which says what an import wrote.
        this.app.workspace.onLayoutReady(() => { this.started = this.start(); });
        return Promise.resolve();
    }

    private async start(): Promise<void> {
        if (writing) { this.showWriting(writing); return; }
        const screen = this.screen;
        try {
            await undoing;
            await pendingFolderWrite;
            if (screen !== this.screen) return;
            const unfinished = await unfinishedImport(this.deps);
            if (screen !== this.screen) return; // The author closed the tab.
            if (unfinished) await this.showUnfinished(unfinished, null);
            else this.showStart();
        } catch (error) {
            if (screen === this.screen) this.showDrop({ message: error instanceof Error ? error.message : String(error), showExportHelp: false });
        }
    }

    /** Read a manuscript the author chose elsewhere. An import or a review already here stays. */
    async bring(path: string, onImported?: () => void): Promise<void> {
        await this.started;
        const item = this.app.vault.getAbstractFileByPath(path);
        if (!this.isAtDrop) new Notice(t('ui.oneDrop.oneAtATime'));
        else if (item instanceof TFolder && countSceneNotes(this.app, item.path)) this.showFolder(item.path, true, false, onImported);
        else if (item instanceof TFolder || item instanceof TFile) await this.read(vaultChoice(this.app, item), { onImported });
    }

    /** The review as it was left, or a new drop. */
    private showStart(): void {
        if (keptReview) this.showReview(keptReview);
        else this.showDrop(null);
    }

    private showWriting(job: Writing): void {
        const { wheel } = this.frame(t('ui.onboardingModal.importTitle'), t('ui.onboardingModal.importBadge'));
        const screen = this.screen;
        const { center } = drawImportWheel(this.plugin, wheel, null, { title: '', stage: 'Zero', openScene: null, label: t('ui.oneDrop.starterLabel') });
        center.createDiv({ cls: 'ert-one-drop-hub__title', text: job.title });
        const line = center.createDiv({ cls: 'ert-one-drop-hub__line', attr: { role: 'status' } });
        job.onProgress = () => line.setText(t('ui.oneDrop.writing', { written: job.written, total: job.total }));
        job.onProgress();
        void job.outcome.then(async outcome => {
            if (outcome.kind === 'done') { this.leaf.detach(); return; }
            if (screen !== this.screen) return; // The author closed the tab.
            if (outcome.kind === 'stopped') { await this.showUnfinished(outcome.plan, outcome.message, outcome.goAhead); return; }
            if (outcome.pending) {
                keptReview = null;
                this.showDrop({ message: outcome.message, showExportHelp: false });
                return;
            }
            new Notice(outcome.message, 10000);
            this.showStart();
        });
    }

    /** An import that stopped partway: write the rest, or take back what it made. */
    private async showUnfinished(plan: PlannedImport, trouble: string | null, goAhead?: { label: string; allowed: Allowed }): Promise<void> {
        const before = this.screen;
        // A note that can't be read now must not hide the two ways out.
        const written = await countWritten(this.deps, plan).catch((error: unknown) => error instanceof Error ? error : new Error(String(error)));
        if (before !== this.screen) return; // The author closed the tab.
        const { wheel, panel, foot } = this.frame(t('ui.onboardingModal.importTitle'), t('ui.onboardingModal.importBadge'));
        const screen = this.screen;
        drawImportWheel(this.plugin, wheel, null, { title: '', stage: 'Zero', openScene: null, label: t('ui.oneDrop.starterLabel') })
            .center.createDiv({ cls: 'ert-one-drop-hub__title', text: plan.title });
        const intro = panel.createDiv({ cls: 'ert-one-drop__intro' });
        setIcon(intro.createDiv({ cls: 'ert-one-drop__intro-icon' }), 'import');
        intro.createDiv({ cls: 'ert-one-drop__heading', text: t('ui.oneDrop.unfinishedTitle', { title: plan.title }) });
        intro.createDiv({ cls: 'ert-one-drop__muted', text: written instanceof Error ? written.message : t('ui.oneDrop.unfinishedCount', { written, scenes: tCount('scene', plan.notes.length), folder: plan.folder }) });
        intro.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.finishMeans') });
        intro.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.undoMeans') });
        if (trouble) intro.createDiv({ cls: 'ert-onb-warn', text: trouble, attr: { role: 'alert' } });
        const buttons: ButtonComponent[] = [];
        const act = (run: () => void) => () => { for (const button of buttons) button.setDisabled(true); run(); };
        buttons.push(new ButtonComponent(foot).setButtonText(t('ui.oneDrop.undoImport')).onClick(act(() => {
            if (writing) { this.showWriting(writing); return; }
            const undo = undoImport(this.deps, plan);
            undoing = undo.catch(() => undefined);
            void undo.then(({ kept, hasFolder }) => {
                new Notice(kept.length > 0 ? t('ui.oneDrop.undoneKept', { names: nameList(kept.map(basename)) }) : t(hasFolder ? 'ui.oneDrop.undoneFolderLeft' : 'ui.oneDrop.undone', { title: plan.title, folder: plan.folder }), 10000);
                if (screen === this.screen) this.showStart();
            }, (error: unknown) => {
                if (screen === this.screen) void this.showUnfinished(plan, t('ui.oneDrop.undoFailed', { message: error instanceof Error ? error.message : String(error) }));
            });
        })));
        foot.createDiv({ cls: 'ert-one-drop__spacer' });
        const finish = (allowed?: Allowed) => act(() => this.showWriting(startWriting(this.plugin, plan, (deps, book, onProgress) => finishImport(deps, book, onProgress, allowed))));
        if (goAhead) buttons.push(new ButtonComponent(foot).setButtonText(goAhead.label).onClick(finish(goAhead.allowed)));
        buttons.push(new ButtonComponent(foot).setButtonText(t('ui.oneDrop.finishImport')).setCta().onClick(finish()));
    }

    onClose(): Promise<void> {
        this.leaveScreen();
        return Promise.resolve();
    }

    private leaveScreen(): void {
        this.stopPlaying();
        if (this.wheelTimer !== null) window.clearTimeout(this.wheelTimer);
        this.wheelTimer = null;
        this.removeChild(this.screen);
        this.screen = this.addChild(new Component());
        this.panelEvents = this.screen.addChild(new Component());
        this.contentEl.empty();
        this.isAtDrop = false;
    }

    /** The bar, the wheel, the side panel and the foot that every screen has. */
    private frame(title: string, tag: string): { head: HTMLElement; body: HTMLElement; wheel: HTMLElement; stage: HTMLElement; panel: HTMLElement; foot: HTMLElement } {
        this.leaveScreen();
        const bar = this.contentEl.createDiv({ cls: 'ert-one-drop__bar' });
        bar.createDiv({ cls: 'ert-one-drop__title', text: title });
        const head = bar.createDiv({ cls: 'ert-one-drop__history' });
        bar.createSpan({ cls: 'ert-one-drop__tag', text: tag });
        this.iconButton(bar, 'x', t('ui.oneDrop.close'), () => this.leaf.detach());
        const body = this.contentEl.createDiv({ cls: 'ert-one-drop__body' });
        const stage = body.createDiv({ cls: 'ert-one-drop__stage' });
        const wheel = stage.createDiv({ cls: 'ert-one-drop__wheel' });
        const panel = body.createDiv({ cls: 'ert-one-drop__panel' });
        return { head, body, wheel, stage, panel, foot: this.contentEl.createDiv({ cls: 'ert-one-drop__foot' }) };
    }

    private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLButtonElement {
        const button = parent.createEl('button', { cls: 'clickable-icon ert-one-drop__icon-button', attr: { type: 'button' } });
        setIcon(button, icon);
        setAccessibleLabel(button, label);
        this.screen.registerDomEvent(button, 'click', onClick);
        return button;
    }

    /** Registration and advanced extraction share the tab's lifetime. They never open a second importer. */
    private showFolder(folder: string, existing: boolean, advanced: boolean, onImported?: () => void): void {
        const { body, wheel, panel, foot } = this.frame(t('ui.onboardingModal.importTitle'), t('ui.onboardingModal.importBadge'));
        const screen = this.screen;
        if (existing) {
            drawImportWheel(this.plugin, wheel, null, { title: '', stage: 'Zero', openScene: null, label: t('ui.oneDrop.starterLabel') })
                .center.createDiv({ cls: 'ert-one-drop-hub__title', text: basename(folder) });
        } else {
            body.empty();
            body.addClass('ert-one-drop__folder-stage');
        }
        foot.remove();
        const shell = (existing ? panel : body).createDiv({ cls: 'ert-ui ert-folder-review' });
        const review = new FolderReview(this.app, this.plugin, {
            folder, existing, contentEl: shell.createDiv(),
            back: () => { if (this.screen === screen) this.showDrop(null, advanced); },
            onBookShown: () => {
                if (this.screen === screen) this.leaf.detach();
                onImported?.();
            },
        });
        screen.register(() => review.onClose());
        review.onOpen();
    }

    private showDrop(trouble: { message: string; showExportHelp: boolean } | null, advanced = false): void {
        const { wheel, panel, foot } = this.frame(t('ui.onboardingModal.importTitle'), t('ui.onboardingModal.importBadge'));
        const host = {
            app: this.app, plugin: this.plugin, scope: this.screen, trouble, advanced,
            choose: (choice: ManuscriptChoice) => { void this.read(choice); },
            showFolders: () => this.showDrop(null, true),
            reviewFolder: (path: string, existing: boolean, fromAdvanced: boolean) => this.showFolder(path, existing, fromAdvanced),
        };
        renderDropWheel(host, wheel);
        renderDropPanel(host, panel);
        this.isAtDrop = !advanced;
        if (advanced) new ButtonComponent(foot).setButtonText(t('ui.oneDrop.backToDrop')).onClick(() => this.showDrop(null));
        foot.createDiv({ cls: 'ert-one-drop__spacer' });
        new ButtonComponent(foot).setButtonText(t('common.cancel')).onClick(() => this.leaf.detach());
    }

    private async read(choice: ManuscriptChoice, { importAnyway = false, onImported }: { importAnyway?: boolean; onImported?: () => void } = {}): Promise<void> {
        const { wheel, panel, foot } = this.frame(t('ui.onboardingModal.importTitle'), t('ui.onboardingModal.importBadge'));
        const screen = this.screen;
        drawImportWheel(this.plugin, wheel, null, { title: '', stage: 'Zero', openScene: null, label: t('ui.oneDrop.starterLabel') })
            .center.createDiv({ cls: 'ert-one-drop-hub__title', text: t('ui.oneDrop.reading', { name: choice.name }) });
        let source: ManuscriptFiles;
        let reading: ManuscriptReading;
        try {
            source = await choice.load();
            reading = await readManuscript(source, { importAnyway });
        } catch (error) {
            if (screen === this.screen) this.showDrop({ message: t('ui.oneDrop.readFailed', { name: choice.name, message: error instanceof Error ? error.message : String(error) }), showExportHelp: false });
            return;
        }
        if (screen !== this.screen) return; // The author closed the tab or chose again while this was read.
        if (reading.kind === 'stopped') {
            this.showDrop(reading);
            const omitted = reading.omit;
            const next = this.contentEl.querySelector<HTMLElement>('.ert-one-drop__panel');
            if (omitted && next && source.files.length > 1) {
                timeButton(next, t('ui.dropTime.omit', { name: omitted }), () => {
                    const load = async (): Promise<ManuscriptFiles> => {
                        const fresh = choice.canReload ? await choice.load() : source;
                        const files = fresh.files.filter(item => item.path !== omitted);
                        return { ...fresh, files, omitted: [...(fresh.omitted ?? []), omitted] };
                    };
                    void this.read({ ...choice, load }, { onImported });
                });
            }
            return;
        }
        if (reading.kind === 'read' && source.omitted?.length) reading.warnings.push(t('ui.oneDrop.leftOut', { names: source.omitted.join(', ') }));
        if (reading.kind === 'problems') {
            renderScrivenerProblems(panel, source.name, reading.problems, {
                onRecheck: () => {
                    if (choice.canReload) void this.read(choice, { onImported });
                    else this.showDrop({ message: t('ui.oneDrop.chooseAgain'), showExportHelp: false });
                },
                onChangeSource: () => this.showDrop(null),
                onContinue: () => { void this.read(choice, { importAnyway: true, onImported }); },
            });
            foot.createDiv({ cls: 'ert-one-drop__spacer' });
            new ButtonComponent(foot).setButtonText(t('common.cancel')).onClick(() => this.leaf.detach());
            return;
        }
        const edits = startingEdits(reading.model, {
            title: titleFromSource(source.name),
            mapping: startingMapping(reading.model, reading.fromScrivener),
            startingActs: getConfiguredActCount(this.plugin.settings, undefined),
        }, reading.doubts);
        const checkpoint = await timingKey(reading.model, edits.mapping);
        if (screen !== this.screen) return;
        const time: TimeReview = { active: false, clock: false, hideWheel: false, flagged: false, evidence: new Map() };
        keptReview = { source, reading, onImported, checkpoint, time, cast: new Sections(), history: new EditHistory(edits), folds: { columns: false, addingSubplot: false, acts: new Set() }, openScene: null };
        this.showReview(keptReview);
    }

    private showReview(review: Review): void {
        const { source, reading, history, folds, time, cast } = review;
        const { head, body, wheel: wheelHost, stage, panel, foot } = this.frame(t('ui.onboardingScrivenerReview.reviewTitle'),
            reading.fromScrivener ? t('ui.onboardingScrivenerReview.badge') : t('ui.onboardingModal.importBadge'));
        const makeBook = (): DraftBook => draftBook(reading.model, history.current, (model, options) => this.service.buildStructureOnlyProposals(model, options), getActiveFrontmatterMappings(this.plugin.settings));
        const bookColors = (): readonly string[] => history.current.ringColors ?? timelineSetup(this.plugin.settings).subplotColors;
        const actLabel = (act: number): string => resolveActLabel(act - 1, parseActLabels(importWheelSettings(this.plugin.settings, '', book.actCount), undefined));
        let book = makeBook();
        const destination = () => this.service.destinationFor({ id: 'import', title: history.current.title.trim(), sourceFolder: source.vaultFolder });
        const project = () => {
            const proposals = withCast(this.app, book, history.current, getActiveFrontmatterMappings(this.plugin.settings), destination(), true);
            return proposals ? { ...book, proposals } : book;
        };
        const readTimes = () => draftTimings(this.plugin, project(), destination());
        let times = readTimes();
        if (review.checkpoint && review.resumePending === undefined) {
            try { review.resumePending = !!resumeTiming(this.app, review.checkpoint, history.current, times); }
            catch { review.checkpoint = undefined; }
        }
        const heading = this.contentEl.querySelector<HTMLElement>('.ert-one-drop__title');
        const controls = head.createDiv({ cls: 'ert-review-time__tools' });
        let local = !!review.checkpoint;
        let savedEdits = history.current;
        let normalScroll = 0;
        let enteredTime = false;
        let wheel: ImportWheel;
        let lit: number | null = null;

        const undo = this.iconButton(head, 'undo-2', t('ui.oneDrop.undo'), () => { history.undo(); redraw(); });
        const redo = this.iconButton(head, 'redo-2', t('ui.oneDrop.redo'), () => { history.redo(); redraw(); });
        const under = stage.createDiv({ cls: 'ert-one-drop__under' });
        const play = new ButtonComponent(under);
        const ringColors = under.createDiv({ cls: 'ert-one-drop__ring-colors' });

        const showHub = (): void => {
            const { center } = wheel;
            center.empty();
            const scene = book.scenes.find(other => other.id === (lit ?? review.openScene));
            center.createDiv({ cls: 'ert-one-drop-hub__title', text: scene ? scene.title : history.current.title });
            center.createDiv({ cls: 'ert-one-drop-hub__line', text: scene
                ? t('ui.oneDrop.sceneInAct', { number: scene.number, act: actLabel(scene.act) })
                : `${tCount('scene', book.scenes.length)} · ${t('ui.oneDrop.acts', { count: book.actCount })}` });
            if (!scene) center.createDiv({ cls: 'ert-one-drop-hub__line', text: wordsText(book.words) });
        };
        const light = (sceneId: number | null): void => {
            if (sceneId === lit) return;
            lit = sceneId;
            wheel.light(sceneId);
            showHub();
        };
        const drawWheel = (): void => {
            const { title, stage: publishStage } = history.current;
            const colors = bookColors();
            paintPalette(body, colors);
            wheel = drawImportWheel(this.plugin, wheelHost, book, {
                timings: time.clock ? times : undefined,
                title, stage: publishStage, openScene: review.openScene, ringColors: colors,
                label: t('ui.oneDrop.wheelLabel', { title, scenes: tCount('scene', book.scenes.length) }),
            });
            wheel.light(lit);
            showHub();
        };
        const drawFoot = (): void => {
            foot.empty();
            if (time.active) {
                timeButton(foot, t('ui.dropTime.back'), () => {
                    time.active = false;
                    redraw();
                    panel.scrollTop = normalScroll;
                    panel.querySelector<HTMLElement>('.ert-review-time__enter')?.focus({ preventScroll: true });
                });
                foot.createDiv({ cls: 'ert-one-drop__spacer' });
                foot.createDiv({ cls: 'ert-one-drop__muted', text: t(history.current.structure ? 'ui.reviewStructure.session' : local ? 'ui.dropTime.local' : 'ui.dropTime.session') });
                return;
            }
            new ButtonComponent(foot).setButtonText(t('ui.onboardingModal.chooseAnotherManuscript')).onClick(() => {
                if (history.canUndo || history.canRedo) {
                    foot.empty();
                    foot.createSpan({ text: t('ui.dropTime.abandon') });
                    timeButton(foot, t('common.cancel'), drawFoot);
                    timeButton(foot, t('ui.dropTime.discard'), () => {
                        saveTiming(this.app, review.checkpoint);
                        keptReview = null;
                        this.showDrop(null);
                    });
                    return;
                }
                keptReview = null;
                this.showDrop(null);
            });
            foot.createDiv({ cls: 'ert-one-drop__spacer' });
            const target: BookProfile = { id: 'import', title: history.current.title.trim(), sourceFolder: source.vaultFolder };
            const destination = this.service.destinationFor(target);
            const overlap = getOverlappingBook(this.plugin.settings.books, destination)?.title;
            const taken = this.service.destinationExists(target);
            const where = foot.createDiv({ cls: 'ert-one-drop__where' });
            where.toggleClass('is-problem', !target.title || taken || !!overlap);
            setIcon(where.createSpan(), 'folder');
            where.createSpan({ text: !target.title ? t('ui.onboardingScrivenerReview.needTitle')
                : taken ? t('ui.onboardingScrivenerReview.folderTaken', { name: basename(destination) })
                    : overlap ? t('ui.onboardingModal.containsRegisteredBook', { title: overlap })
                        : t('ui.onboardingScrivenerReview.createsDestination', { destination }) });
            const leftOut = reading.doubts.filter(doubt => isLeftOut(history.current, doubt)).length;
            if (leftOut > 0) foot.createDiv({ cls: 'ert-one-drop__where', text: tCount('pieceLeftOut', leftOut) });
            new ButtonComponent(foot).setButtonText(t('common.cancel')).onClick(() => this.leaf.detach());
            const matches = draftMatches(reading.model, history.current, book);
            if (!matches) foot.createDiv({ cls: 'ert-onb-warn', text: t('ui.dropTime.mismatch') });
            new ButtonComponent(foot).setCta().setDisabled(!matches || !target.title || taken || !!overlap || !!review.resumePending || (!!reading.needsConfirmation && !review.confirmed))
                .setButtonText(t('ui.onboardingScrivenerReview.importScenes', { scenes: tCount('scene', book.scenes.length) }))
                .onClick(() => {
                    try {
                        const proposals = withCast(this.app, book, history.current, getActiveFrontmatterMappings(this.plugin.settings), destination);
                        if (!proposals) { new Notice(words('draftConflict')); return; }
                        const plan = planImport({ title: target.title, folder: destination, actCount: book.actCount, subplotColors: bookColors(), proposals }, this.plugin.settings, this.deps.computer);
                        plan.chronologue = time.clock && times.some(row => row.when);
                        plan.checkpoint = review.checkpoint;
                        this.showWriting(startWriting(this.plugin, plan, importBook, review.onImported));
                    } catch (error) {
                        console.error('One drop: the notes could not be made:', error);
                        new Notice(error instanceof Error ? error.message : String(error), 10000);
                    }
                });
        };
        const drawPanel = (): void => {
            this.screen.removeChild(this.panelEvents);
            this.panelEvents = this.screen.addChild(new Component());
            controls.empty();
            head.toggleClass('ert-review-time__history', time.active);
            heading?.setText(time.active ? t('ui.dropTime.review') : t('ui.onboardingScrivenerReview.reviewTitle'));
            const badge = this.contentEl.querySelector<HTMLElement>('.ert-one-drop__tag');
            badge?.setText(time.active ? t('ui.dropTime.draft') : reading.fromScrivener ? t('ui.onboardingScrivenerReview.badge') : t('ui.onboardingModal.importBadge'));
            body.toggleClass('ert-review-time', time.active);
            body.toggleClass('ert-review-time--solo', time.active && time.hideWheel);
            under.toggleClass('ert-review-time--hidden', time.active);
            if (time.active) {
                for (const clock of [false, true]) {
                    timeButton(controls, t(clock ? 'ui.dropTime.chrono' : 'ui.dropTime.narrative'), () => {
                        time.clock = clock;
                        drawWheel();
                        drawPanel();
                        controls.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
                    }, time.clock === clock);
                }
                timeButton(controls, t(time.hideWheel ? 'ui.dropTime.show' : 'ui.dropTime.hide'), () => {
                    time.hideWheel = !time.hideWheel;
                    drawPanel();
                    controls.querySelector<HTMLElement>('button:last-child')?.focus();
                });
                const mapping = getActiveFrontmatterMappings(this.plugin.settings);
                const scenes = draftCast(book, history.current, mapping, destination());
                const places = draftCast(book, history.current, mapping, destination(), 'Place');
                if (cast.tab === 'time') renderChronology(host, panel, times, time);
                else panel.empty();
                const section = panel.createDiv();
                panel.prepend(section);
                sectionPicker(section, cast, inventory(scenes, this.app).length, inventory(places, this.app).length, drawPanel);
                if (cast.tab === 'time') return;
                panel.createDiv({ cls: 'ert-one-drop__heading', text: history.current.title });
                if (cast.tab === 'structure') {
                    renderDraftStructure(panel, this.plugin, host, times);
                    return;
                }
                const complete = withCast(this.app, book, history.current, mapping, destination());
                const projected = complete ? { ...book, proposals: complete } : project();
                const rows = places.map((scene, i) => ({ ...scene, frontmatter:
                    normalizeFrontmatterKeys(projected.proposals[i].frontmatter ?? {}, mapping) }));
                if (cast.tab === 'details' || cast.tab === 'ai') {
                    const flags = timeRows(book, times, time);
                    const origin = history.current;
                    const context = (row: typeof rows[number]) => JSON.stringify([row.path, row.edits,
                        origin.structure?.parts[Number(row.id)],
                        placeZoneNotes(this.app, this.plugin.settings, row, row.frontmatter)]);
                    const inputs = rows.map((row, i) => ({ ...row, flagged: flags[i].attention, context: context(row) }));
                    renderTools(panel, this.plugin, host.scope, cast, inputs,
                        id => origin === history.current && inputs.every(row => (id !== undefined && row.id !== id) ||
                            context(row) === row.context) && (id !== undefined || !!withCast(this.app, book, origin, mapping, destination(), true)),
                        (id, edit) => {
                            cast.tab = 'time';
                            if (edit) time.active = false;
                            open(Number(id), true);
                            drawFoot();
                        });
                    return;
                }
                const place = cast.tab === 'places';
                renderCast(panel, { app: this.app, state: cast[cast.tab], settings: this.plugin.settings, mapping,
                    scenes: place ? places : scenes, scope: host.scope, draft: true,
                    impact: place ? (scene, entries) => {
                        const index = places.indexOf(scene);
                        return clockImpact(this.plugin, destination(), rows, index, { ...rows[index].frontmatter, Place: entries }, true);
                    } : undefined,
                    redraw: drawPanel, show: id => open(Number(id)),
                    choose: (id, edits) => {
                        review.openScene = Number(id);
                        host.commit(editScene(history.current, Number(id), place ? { places: edits } : { cast: edits }));
                    } });
                return;
            }
            renderReviewPanel(host, panel);
            const line = panel.createDiv({ cls: 'ert-review-time__tools' });
            panel.querySelector('.ert-one-drop__bookrow')?.after(line);
            if (reading.needsConfirmation) {
                const warning = panel.querySelectorAll('.ert-onb-warn');
                warning.item(warning.length - 1)?.after(line);
                const label = line.createEl('label', { cls: 'ert-review-time__ack' });
                const ack = label.createEl('input', { type: 'checkbox' });
                ack.checked = !!review.confirmed;
                label.createSpan({ text: t('ui.dropTime.exclude') });
                host.scope.registerDomEvent(ack, 'change', () => { review.confirmed = ack.checked; drawFoot(); });
            }
            if (review.resumePending) {
                line.createSpan({ text: t('ui.dropTime.saved') });
                timeButton(line, t('ui.dropTime.resume'), () => {
                    if (review.checkpoint) {
                        const restored = resumeTiming(this.app, review.checkpoint, history.current, times);
                        if (!restored) {
                            new Notice(t('ui.dropTime.stale'));
                            return;
                        }
                        history.commit(restored);
                    }
                    review.resumePending = false;
                    redraw();
                });
                timeButton(line, t('ui.dropTime.discard'), () => {
                    review.resumePending = false;
                    saveTiming(this.app, review.checkpoint);
                    redraw();
                });
            } else {
                timeButton(line, t('ui.dropTime.enter'), () => {
                    normalScroll = panel.scrollTop;
                    time.active = true;
                    time.flagged = false;
                    time.hideWheel = body.clientWidth <= 820;
                    if (!enteredTime) time.clock = true;
                    enteredTime = true;
                    redraw();
                    panel.scrollTop = 0;
                    panel.querySelector<HTMLElement>('[data-time=all]')?.focus();
                    panel.querySelector<HTMLElement>('.ert-review-time__item.is-open')?.scrollIntoView({ block: 'nearest' });
                }).addClass('ert-review-time__enter');
                const placeCount = book.scenes.filter(scene => history.current.scenes[scene.id]?.places?.length).length;
                if (placeCount) line.createSpan({ cls: 'ert-one-drop__muted', text: reviewText('changed', { scenes: tCount('scene', placeCount) }) });
                const castCount = book.scenes.filter(scene => history.current.scenes[scene.id]?.cast?.length).length;
                if (castCount) line.createSpan({ cls: 'ert-one-drop__muted', text: words('changed', { scenes: tCount('scene', castCount) }) });
                if (times.some(row => row.When || row.Duration)) line.createSpan({ cls: 'ert-one-drop__muted', text: coverage(times) });
            }
            renderRingColors(host, ringColors, this.plugin.settings);
        };
        const drawHistory = (): void => { undo.disabled = !history.canUndo; redo.disabled = !history.canRedo; };
        const redraw = (): void => {
            if (this.wheelTimer !== null) { window.clearTimeout(this.wheelTimer); this.wheelTimer = null; }
            this.stopPlaying();
            if (savedEdits.structure !== history.current.structure) {
                time.evidence.clear();
            }
            book = makeBook();
            if (!book.scenes.some(scene => scene.id === review.openScene)) review.openScene = null;
            times = readTimes();
            if (savedEdits !== history.current && !review.resumePending) {
                // A source-only checkpoint must never restore a split decision against unsplit prose.
                if (!history.current.structure) local = saveTiming(this.app, review.checkpoint, history.current);
                savedEdits = history.current;
            }
            host.colorOf = draftSubplotColors(book, bookColors());
            drawWheel();
            drawPanel();
            drawFoot();
            drawHistory();
        };
        const open = (sceneId: number | null, reveal = false): void => {
            this.stopPlaying();
            if (time.active && reveal) {
                time.flagged = false;
                if (body.clientWidth <= 820) time.hideWheel = true;
            }
            review.openScene = sceneId;
            lit = null;
            drawWheel();
            drawPanel();
            if (reveal && sceneId !== null) panel.querySelector(`[data-scene="${sceneId}"]`)?.scrollIntoView({ block: 'nearest' });
        };
        const panelEvents = (): Component => this.panelEvents;
        const host: ReviewHost = {
            get scope() { return panelEvents(); },
            get book() { return book; },
            get edits() { return history.current; },
            reading, folds, actLabel, light, open, redraw,
            get openScene() { return review.openScene; },
            set openScene(sceneId) { review.openScene = sceneId; },
            colorOf: draftSubplotColors(book, bookColors()),
            endTyping: () => history.endTyping(),
            commit: (next, typingIn) => {
                history.commit(next, typingIn);
                if (!typingIn) { redraw(); return; }
                book = makeBook();
                if (typingIn === 'title' || time.clock) times = readTimes();
                refreshSceneTitles(panel, book);
                drawFoot();
                drawHistory();
                if (this.wheelTimer !== null) window.clearTimeout(this.wheelTimer);
                this.wheelTimer = window.setTimeout(() => { this.wheelTimer = null; drawWheel(); }, TYPING_PAUSE_MS);
            },
        };

        const setPlay = (): void => { play.setButtonText(this.playing === null ? t('ui.oneDrop.play') : t('ui.oneDrop.stop')); };
        play.onClick(() => {
            if (this.playing !== null) { this.stopPlaying(); return; }
            let next = 0;
            const pace = Math.min(500, Math.max(120, 20000 / book.scenes.length));
            const step = (): void => {
                if (next >= book.scenes.length) { this.stopPlaying(); return; }
                light(book.scenes[next++].id);
            };
            step();
            this.playing = window.setInterval(step, pace);
            this.onStopPlaying = () => { light(null); setPlay(); };
            setPlay();
        });
        setPlay();

        this.screen.registerDomEvent(wheelHost, 'pointermove', (event: PointerEvent) => { if (this.playing === null) light(wheel.sceneAt(event)); });
        this.screen.registerDomEvent(wheelHost, 'pointerleave', () => { if (this.playing === null) light(null); });
        this.screen.registerDomEvent(wheelHost, 'click', (event: MouseEvent) => {
            const scene = wheel.sceneAt(event);
            if (scene !== null) open(scene, true);
        });
        redraw();
    }

    private onStopPlaying: () => void = () => {};

    private stopPlaying(): void {
        if (this.playing === null) return;
        window.clearInterval(this.playing);
        this.playing = null;
        this.onStopPlaying();
    }
}
