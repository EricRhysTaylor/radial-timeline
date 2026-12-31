/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * One drop: a manuscript becomes a timeline in one tab. The drop screen, then
 * the review beside the book's own timeline. It works in memory and stops
 * before the import: writing the notes waits for the file reader Community and
 * the plugin will share.
 */

import { ButtonComponent, Component, ItemView, Notice, setIcon, type WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { renderScrivenerProblems } from '../modals/OnboardingScrivenerReview';
import { proposeScrivenerAutomap } from '../onboarding/adapters/scrivenerAdapter';
import { OnboardingService } from '../onboarding/OnboardingService';
import { basename } from '../onboarding/paths';
import { t, tCount } from '../i18n';
import type { BookProfile } from '../types/settings';
import { parseActLabels, resolveActLabel } from '../utils/acts';
import { timelineSetup } from '../utils/bookSetup';
import { setAccessibleLabel } from '../utils/domTooltip';
import { draftBook, EditHistory, startingEdits, type DraftBook, type ImportEdits } from './importDraft';
import { draftSubplotColors, drawImportWheel, importWheelSettings, type ImportWheel } from './importWheel';
import { renderDropPanel, renderDropWheel } from './dropScreen';
import { readManuscript, titleFromSource, type ManuscriptChoice, type ManuscriptFiles, type ManuscriptReading } from './readManuscript';
import { refreshSceneTitles, renderReviewPanel, wordsText, type ReviewFolds, type ReviewHost } from './reviewScreen';

export const ONE_DROP_VIEW_TYPE = 'radial-timeline-one-drop';

/** How long the wheel waits for the next keystroke before it is drawn again. */
const TYPING_PAUSE_MS = 200;

interface Review {
    source: ManuscriptFiles;
    reading: Extract<ManuscriptReading, { kind: 'read' }>;
    history: EditHistory;
    folds: ReviewFolds;
    openScene: number | null;
}

/** The review as it was left. Closing the tab by mistake loses nothing; choosing another manuscript lets it go. */
let keptReview: Review | null = null;

/** Scrivener's own bookkeeping columns stay out. In notes the same names are the author's properties. */
function startingMapping(reading: Review['reading']): ImportEdits['mapping'] {
    const proposed = proposeScrivenerAutomap(reading.model.customFields);
    if (reading.fromScrivener) return proposed;
    return Object.fromEntries(Object.entries(proposed).map(([field, target]) => [field, target.target === 'ignore' ? { target: 'custom' } : target]));
}

export class OneDropView extends ItemView {
    navigation = false;
    private readonly service: OnboardingService;
    /** Listeners of the screen on show. */
    private screen = new Component();
    /** Listeners inside the review panel, let go each time it is redrawn. */
    private panelEvents = new Component();
    private wheelTimer: number | null = null;
    private playing: number | null = null;

    constructor(leaf: WorkspaceLeaf, private readonly plugin: RadialTimelinePlugin) {
        super(leaf);
        this.service = new OnboardingService(plugin);
    }

    getViewType(): string { return ONE_DROP_VIEW_TYPE; }
    getDisplayText(): string { return t('ui.onboardingModal.importTitle'); }
    getIcon(): string { return 'import'; }

    onOpen(): Promise<void> {
        this.contentEl.addClasses(['ert-ui', 'ert-one-drop']);
        if (keptReview) this.showReview(keptReview);
        else this.showDrop(null);
        return Promise.resolve();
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
    }

    /** The bar, the wheel, the side panel and the foot that every screen has. */
    private frame(title: string, tag: string): { head: HTMLElement; wheel: HTMLElement; stage: HTMLElement; panel: HTMLElement; foot: HTMLElement } {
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
        return { head, wheel, stage, panel, foot: this.contentEl.createDiv({ cls: 'ert-one-drop__foot' }) };
    }

    private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLButtonElement {
        const button = parent.createEl('button', { cls: 'clickable-icon ert-one-drop__icon-button', attr: { type: 'button' } });
        setIcon(button, icon);
        setAccessibleLabel(button, label);
        this.screen.registerDomEvent(button, 'click', onClick);
        return button;
    }

    private showDrop(trouble: { message: string; showExportHelp: boolean } | null): void {
        const { wheel, panel, foot } = this.frame(t('ui.onboardingModal.importTitle'), t('ui.onboardingModal.importBadge'));
        const host = { app: this.app, plugin: this.plugin, scope: this.screen, trouble, choose: (choice: ManuscriptChoice) => { void this.read(choice); } };
        renderDropWheel(host, wheel);
        renderDropPanel(host, panel);
        foot.createDiv({ cls: 'ert-one-drop__spacer' });
        new ButtonComponent(foot).setButtonText(t('common.cancel')).onClick(() => this.leaf.detach());
    }

    private async read(choice: ManuscriptChoice, importAnyway = false): Promise<void> {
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
        if (reading.kind === 'stopped') { this.showDrop(reading); return; }
        if (reading.kind === 'problems') {
            renderScrivenerProblems(panel, source.name, reading.problems, {
                onRecheck: () => {
                    if (choice.canReload) void this.read(choice);
                    else this.showDrop({ message: t('ui.oneDrop.chooseAgain'), showExportHelp: false });
                },
                onChangeSource: () => this.showDrop(null),
                onContinue: () => { void this.read(choice, true); },
            });
            foot.createDiv({ cls: 'ert-one-drop__spacer' });
            new ButtonComponent(foot).setButtonText(t('common.cancel')).onClick(() => this.leaf.detach());
            return;
        }
        const edits = startingEdits(reading.model, {
            title: titleFromSource(source.name),
            mapping: startingMapping(reading),
        });
        keptReview = { source, reading, history: new EditHistory(edits), folds: { columns: false, addingSubplot: false, acts: new Set() }, openScene: null };
        this.showReview(keptReview);
    }

    private showReview(review: Review): void {
        const { source, reading, history, folds } = review;
        const { head, wheel: wheelHost, stage, panel, foot } = this.frame(t('ui.onboardingScrivenerReview.reviewTitle'),
            reading.fromScrivener ? t('ui.onboardingScrivenerReview.badge') : t('ui.onboardingModal.importBadge'));
        const makeBook = (): DraftBook => draftBook(reading.model, history.current, (model, options) => this.service.buildStructureOnlyProposals(model, options));
        const actLabel = (act: number): string => resolveActLabel(act - 1, parseActLabels(importWheelSettings(this.plugin.settings, '', book.actCount), undefined));
        let book = makeBook();
        let wheel: ImportWheel;
        let lit: number | null = null;

        const undo = this.iconButton(head, 'undo-2', t('ui.oneDrop.undo'), () => { history.undo(); redraw(); });
        const redo = this.iconButton(head, 'redo-2', t('ui.oneDrop.redo'), () => { history.redo(); redraw(); });
        const play = new ButtonComponent(stage).setClass('ert-one-drop__play');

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
            wheel = drawImportWheel(this.plugin, wheelHost, book, {
                title, stage: publishStage, openScene: review.openScene,
                label: t('ui.oneDrop.wheelLabel', { title, scenes: tCount('scene', book.scenes.length) }),
            });
            wheel.light(lit);
            showHub();
        };
        const drawFoot = (): void => {
            foot.empty();
            new ButtonComponent(foot).setButtonText(t('ui.onboardingModal.chooseAnotherManuscript')).onClick(() => { keptReview = null; this.showDrop(null); });
            foot.createDiv({ cls: 'ert-one-drop__spacer' });
            const target: BookProfile = { id: 'import', title: history.current.title.trim(), sourceFolder: source.vaultFolder };
            const taken = this.service.destinationExists(target);
            const where = foot.createDiv({ cls: 'ert-one-drop__where' });
            where.toggleClass('is-problem', !target.title || taken);
            setIcon(where.createSpan(), 'folder');
            const destination = this.service.destinationFor(target);
            where.createSpan({ text: !target.title ? t('ui.onboardingScrivenerReview.needTitle')
                : taken ? t('ui.onboardingScrivenerReview.folderTaken', { name: basename(destination) })
                    : t('ui.onboardingScrivenerReview.createsDestination', { destination }) });
            new ButtonComponent(foot).setButtonText(t('common.cancel')).onClick(() => this.leaf.detach());
            new ButtonComponent(foot).setCta().setDisabled(!target.title || taken)
                .setButtonText(t('ui.onboardingScrivenerReview.importScenes', { scenes: tCount('scene', book.scenes.length) }))
                // Writing the notes waits for the shared file reader. Until then this says so.
                .onClick(() => { new Notice(t('ui.oneDrop.importNotBuilt'), 8000); });
        };
        const drawPanel = (): void => {
            this.screen.removeChild(this.panelEvents);
            this.panelEvents = this.screen.addChild(new Component());
            renderReviewPanel(host, panel);
        };
        const drawHistory = (): void => { undo.disabled = !history.canUndo; redo.disabled = !history.canRedo; };
        const redraw = (): void => {
            if (this.wheelTimer !== null) { window.clearTimeout(this.wheelTimer); this.wheelTimer = null; }
            this.stopPlaying();
            book = makeBook();
            host.colorOf = draftSubplotColors(book, timelineSetup(this.plugin.settings).subplotColors);
            drawWheel();
            drawPanel();
            drawFoot();
            drawHistory();
        };
        const open = (sceneId: number | null, reveal = false): void => {
            this.stopPlaying();
            review.openScene = sceneId;
            lit = null;
            drawWheel();
            drawPanel();
            if (reveal && sceneId !== null) panel.querySelector(`[data-scene="${sceneId}"]`)?.scrollIntoView({ block: 'nearest' });
        };
        const view = this;
        const host: ReviewHost = {
            get scope() { return view.panelEvents; },
            get book() { return book; },
            get edits() { return history.current; },
            reading, folds, actLabel, light, open, redraw,
            get openScene() { return review.openScene; },
            set openScene(sceneId) { review.openScene = sceneId; },
            colorOf: draftSubplotColors(book, timelineSetup(this.plugin.settings).subplotColors),
            endTyping: () => history.endTyping(),
            commit: (next, typingIn) => {
                history.commit(next, typingIn);
                if (!typingIn) { redraw(); return; }
                book = makeBook();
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
