/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The review panel beside the book's timeline: the book, its acts, its
 * subplots and every scene, each open to change before any note exists.
 * Drawing only. Each control hands its change to `commit`; the view redraws.
 */

import { ButtonComponent, DropdownComponent, setIcon, TextComponent, ToggleComponent, type Component } from 'obsidian';
import { isTitleCut } from '../communityShare/bookTransferPlan';
import { missingOutlineText, renderTargetSelect, truncate } from '../modals/OnboardingScrivenerReview';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { bareFieldName, isDerivedOutlineField, mappingConflicts } from '../onboarding/adapters/scrivenerAdapter';
import { t, tCount } from '../i18n';
import { STAGE_ORDER, type Stage } from '../utils/constants';
import { timelineSetup } from '../utils/bookSetup';
import { colorChoices } from '../utils/colorThemes';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import type { RadialTimelineSettings } from '../types/settings';
import {
    addSubplot, editScene, moveScene, restoreActs, setColumnTarget, setIncluded, setSubplotColumn, spreadOver, startChapter, startNextActAt, subplotColumn, toggleSubplot,
    type DraftBook, type DraftScene, type ImportEdits,
} from './importDraft';
import type { DoubtfulText, ManuscriptReading } from './readManuscript';
import { SPREADS, type Spread } from './spreadActs';

/** Parts of the panel the author opened. They stay as left while the review is open. */
export interface ReviewFolds {
    columns: boolean;
    addingSubplot: boolean;
    /** The acts whose scenes the list shows. They start folded. */
    acts: Set<number>;
}

export interface ReviewHost {
    scope: Component;
    reading: Extract<ManuscriptReading, { kind: 'read' }>;
    /** The book and its edits as they are now, typing included. */
    readonly book: DraftBook;
    readonly edits: ImportEdits;
    folds: ReviewFolds;
    /** The scene open for editing. Set it, then `commit` or `redraw`; `open` does both. */
    openScene: number | null;
    actLabel: (act: number) => string;
    colorOf: (subplot: string) => string;
    /** `typingIn` names the text box a change came from, so the panel is not redrawn under the author. */
    commit: (next: ImportEdits, typingIn?: string) => void;
    endTyping: () => void;
    redraw: () => void;
    open: (sceneId: number | null) => void;
    /** Light a scene on the wheel while the pointer is on its row. */
    light: (sceneId: number | null) => void;
}

/** Acts offered as buttons; a source that names more adds its own count. */
const OFFERED_ACTS = [3, 4, 5, 6];

export const wordsText = (words: number): string => tCount('word', words);

/** A control's name across redraws, so the keyboard stays where it was. */
function keep<T extends HTMLElement>(control: T, key: string): T {
    control.dataset.keep = key;
    return control;
}

function labelled(parent: HTMLElement, text: string): HTMLElement {
    const field = parent.createEl('label', { cls: 'ert-one-drop__field' });
    field.createSpan({ cls: 'ert-one-drop__label', text });
    return field;
}

function subplotDot(parent: HTMLElement, color: string): void {
    parent.createSpan({ cls: 'ert-one-drop__dot' }).setCssProps({ '--ert-one-drop-color': color });
}

/** The columns or properties the author can send somewhere. */
const columnsOf = (reading: ReviewHost['reading']): string[] => reading.model.customFields.filter(field => !reading.fromScrivener || !isDerivedOutlineField(field));

function renderBook(host: ReviewHost, panel: HTMLElement): void {
    const { edits, commit } = host;
    const row = panel.createDiv({ cls: 'ert-one-drop__bookrow' });
    const title = new TextComponent(labelled(row, t('ui.onboardingScrivenerReview.bookTitle'))).setValue(edits.title)
        .onChange(value => commit({ ...host.edits, title: value }, 'title'));
    keep(title.inputEl, 'title').addClass('ert-input');
    host.scope.registerDomEvent(title.inputEl, 'blur', host.endTyping);
    const stage = new DropdownComponent(labelled(row, t('ui.onboardingScrivenerReview.stage')))
        .addOptions(Object.fromEntries(STAGE_ORDER.map(name => [name, name]))).setValue(edits.stage)
        .onChange(value => commit({ ...host.edits, stage: value as Stage })); // SAFE: the options are exactly STAGE_ORDER
    keep(stage.selectEl, 'stage');

    const notes = [...host.reading.warnings, ...(host.reading.fromScrivener && !host.reading.outlineName ? [missingOutlineText()] : [])];
    for (const note of notes) panel.createDiv({ cls: 'ert-onb-warn', text: note });
    warnLongTitles(panel.createDiv({ cls: 'ert-one-drop__long-titles' }), host.book);
}

function warnLongTitles(place: HTMLElement, book: DraftBook): void {
    place.empty();
    const count = book.proposals.filter(proposal => isTitleCut(proposal.title)).length;
    if (count > 0) place.createDiv({ cls: 'ert-onb-warn', text: t('ui.oneDrop.longTitles', { scenes: tCount('scene', count) }) });
}

export const isLeftOut = (edits: ImportEdits, doubt: DoubtfulText): boolean => doubt.scenes.every(id => edits.leftOut.includes(id));

/** Text that may not be part of the book, each with a switch. */
function renderDoubts(host: ReviewHost, panel: HTMLElement): void {
    const { doubts } = host.reading;
    if (doubts.length === 0) return;
    const section = panel.createDiv({ cls: 'ert-one-drop__section' });
    section.createDiv({ cls: 'ert-one-drop__label', text: t('ui.oneDrop.checkText') });
    section.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.checkTextMeans') });
    const nameOf = ({ kind, heading }: DoubtfulText): string => ({
        before: t('ui.oneDrop.doubtBefore'), first: t('ui.oneDrop.doubtFirst', { heading }), repeat: t('ui.oneDrop.doubtRepeat', { heading }), contents: t('ui.oneDrop.doubtContents'), properties: t('ui.oneDrop.doubtProperties'),
    })[kind];
    for (const [index, doubt] of doubts.entries()) {
        const isIn = !isLeftOut(host.edits, doubt);
        const row = section.createDiv({ cls: 'ert-one-drop__doubt' });
        row.toggleClass('is-out', !isIn);
        const about = row.createDiv({ cls: 'ert-one-drop__doubt-about' });
        about.createDiv({ text: nameOf(doubt) });
        about.createDiv({ cls: 'ert-one-drop__muted', text: truncate(doubt.text.replace(/\s+/g, ' '), 160) });
        row.createSpan({ cls: 'ert-one-drop__count', text: wordsText(doubt.words) });
        const change = (): ImportEdits | null => setIncluded(host.edits, host.book, doubt.scenes, !isIn);
        const toggle = new ToggleComponent(row).setValue(isIn).setDisabled(change() === null).onChange(() => {
            const next = change();
            if (!next) return;
            if (host.openScene !== null && next.leftOut.includes(host.openScene)) host.openScene = null;
            host.commit(next);
        });
        setAccessibleLabel(keep(toggle.toggleEl, `doubt-${index}`), t('ui.oneDrop.keepText', { name: nameOf(doubt) }));
    }
}

function segments(host: ReviewHost, parent: HTMLElement, name: string, choices: Array<{ key: string; text: string; label: string; on: boolean; disabled?: boolean; pick: () => void }>): void {
    const row = parent.createDiv({ cls: 'ert-one-drop__acts', attr: { role: 'group' } });
    setAccessibleLabel(row, name);
    row.createSpan({ cls: 'ert-one-drop__label', text: name });
    const buttons = row.createDiv({ cls: 'ert-one-drop__segments' });
    for (const choice of choices) {
        const button = keep(buttons.createEl('button', { cls: 'ert-one-drop__segment', text: choice.text, attr: { type: 'button', 'aria-pressed': String(choice.on) } }), choice.key);
        button.disabled = choice.disabled === true;
        setAccessibleLabel(button, choice.label);
        host.scope.registerDomEvent(button, 'click', () => { if (!choice.on) choice.pick(); });
    }
}

/** How many of a set's colors its strip shows: the outer rings', which most books have. */
const STRIP_COLORS = 5;

/** The book's ring colors, under the wheel that wears them: a strip for each theme and each of the author's own sets, and the name of the one in use. */
export function renderRingColors(host: ReviewHost, place: HTMLElement, settings: RadialTimelineSettings): void {
    const focused = place.ownerDocument.activeElement;
    const key = focused?.instanceOf(HTMLElement) && place.contains(focused) ? focused.dataset.keep : undefined;
    place.empty();
    const openBooks = timelineSetup(settings).subplotColors;
    const { choices, inUse } = colorChoices(settings, 'rings', host.edits.ringColors ?? openBooks, host.edits.ringColorSet, openBooks);
    const strips = place.createDiv({ cls: 'ert-one-drop__strips', attr: { role: 'group' } });
    setAccessibleLabel(strips, t('ui.colorsSection.subplotColorsHeading'));
    for (const choice of choices) {
        const strip = keep(strips.createEl('button', { cls: 'ert-one-drop__colors', attr: { type: 'button', 'aria-pressed': String(choice === inUse) } }), `colors-${choice.key}`);
        setTooltip(strip, choice.name);
        for (const color of choice.colors.slice(0, STRIP_COLORS)) strip.createSpan().setCssProps({ '--ert-one-drop-color': color });
        host.scope.registerDomEvent(strip, 'click', () => { if (choice !== inUse) host.commit({ ...host.edits, ringColors: choice.colors, ringColorSet: choice.setId }); });
    }
    place.createSpan({ cls: 'ert-one-drop__colors-name', text: inUse.name });
    if (key) place.querySelector<HTMLElement>(`[data-keep="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function renderActs(host: ReviewHost, panel: HTMLElement): void {
    const { book, folds } = host;
    const section = panel.createDiv({ cls: 'ert-one-drop__section' });
    // Folded again, so the new acts are all in sight at once.
    const change = (next: ImportEdits): void => {
        folds.acts.clear();
        host.openScene = null;
        host.commit(next);
    };
    const counts = [...new Set([...OFFERED_ACTS, book.actCount, book.fileActCount])].sort((a, b) => a - b);
    segments(host, section, t('ui.onboardingScrivenerReview.acts'), counts.map(count => ({
        key: `acts-${count}`, text: String(count), label: t('ui.oneDrop.acts', { count }),
        on: count === book.actCount, disabled: count !== book.actCount && count > book.scenes.length,
        pick: () => change(spreadOver(host.edits, host.book, count, host.edits.spread)),
    })));
    if (book.scenes.length > 1 && (!book.namesActs || book.canRestoreActs)) {
        const names: Record<Spread, { text: string; means: string }> = {
            length: { text: t('ui.oneDrop.spreadLength'), means: t('ui.oneDrop.spreadLengthMeans') },
            scenes: { text: t('ui.oneDrop.spreadScenes'), means: t('ui.oneDrop.spreadScenesMeans') },
            middle: { text: t('ui.oneDrop.spreadMiddle'), means: t('ui.oneDrop.spreadMiddleMeans') },
        };
        segments(host, section, t('ui.oneDrop.spread'), SPREADS.map(way => ({
            key: `spread-${way}`, text: names[way].text, label: `${names[way].text}: ${names[way].means}`,
            on: way === book.spread, pick: () => change(spreadOver(host.edits, host.book, book.actCount, way)),
        })));
    }
    if (book.canRestoreActs) {
        const restore = keep(section.createEl('button', { cls: 'ert-one-drop__quiet', attr: { type: 'button' } }), 'restore-acts');
        setIcon(restore.createSpan(), 'rotate-ccw');
        restore.createSpan({ text: t('ui.oneDrop.actsOfFile') });
        host.scope.registerDomEvent(restore, 'click', () => change(restoreActs(host.edits)));
    }
}

function renderSubplots(host: ReviewHost, panel: HTMLElement): void {
    const { book, edits, folds, reading } = host;
    const section = panel.createDiv({ cls: 'ert-one-drop__section' });
    const head = section.createDiv({ cls: 'ert-one-drop__sectionhead' });
    head.createSpan({ cls: 'ert-one-drop__label', text: t('ui.onboardingScrivenerReview.subplots') });
    const columns = columnsOf(reading);
    if (columns.length > 0) {
        const from = head.createEl('label', { cls: 'ert-one-drop__from' });
        from.createSpan({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.subplotsFrom') });
        const current = subplotColumn(edits.mapping);
        const several = !current && Object.values(edits.mapping).some(target => target.target === 'subplot-flag' || target.target === 'rt-key' && target.key === 'Subplot');
        const select = new DropdownComponent(from);
        if (!current) select.addOption('', several ? t('ui.oneDrop.subplotsFromSeveral') : t('ui.oneDrop.subplotsFromNone'));
        for (const field of columns) select.addOption(field, bareFieldName(field));
        select.setValue(current ?? '').onChange(field => { if (field) host.commit(setSubplotColumn(host.edits, field)); }); // SAFE: the empty value is the unanswered choice added just above
        keep(select.selectEl, 'subplot-column');
    }
    const list = section.createDiv({ cls: 'ert-one-drop__subplots' });
    for (const subplot of book.subplots) {
        const item = list.createDiv({ cls: 'ert-one-drop__subplot' });
        subplotDot(item, host.colorOf(subplot.name));
        item.createSpan({ cls: 'ert-one-drop__subplot-name', text: subplot.name });
        item.createSpan({ cls: 'ert-one-drop__count', text: String(subplot.scenes) });
    }
    if (!folds.addingSubplot) {
        const add = keep(section.createEl('button', { cls: 'ert-one-drop__quiet', attr: { type: 'button' } }), 'add-subplot');
        setIcon(add.createSpan(), 'plus');
        add.createSpan({ text: t('ui.oneDrop.addSubplot') });
        host.scope.registerDomEvent(add, 'click', () => { folds.addingSubplot = true; host.redraw(); });
        return;
    }
    const form = section.createEl('form', { cls: 'ert-one-drop__folder' });
    const name = new TextComponent(form).setPlaceholder(t('ui.oneDrop.subplotName'));
    keep(name.inputEl, 'add-subplot').addClass('ert-input');
    setAccessibleLabel(name.inputEl, t('ui.oneDrop.subplotName'));
    new ButtonComponent(form).setButtonText(t('ui.oneDrop.add')).buttonEl.type = 'submit';
    host.scope.registerDomEvent(form, 'submit', (event) => {
        event.preventDefault();
        folds.addingSubplot = false;
        const next = addSubplot(host.edits, book, name.getValue());
        if (next) host.commit(next);
        else host.redraw();
    });
}

/** Every column of the outline and where it goes, plus the notes for characters and places. */
function renderColumns(host: ReviewHost, panel: HTMLElement): void {
    const { edits, reading } = host;
    const columns = columnsOf(reading);
    if (columns.length > 0) {
        const fold = panel.createEl('details', { cls: 'ert-one-drop__fold' });
        fold.open = host.folds.columns;
        keep(fold.createEl('summary', { text: t('ui.oneDrop.propertiesFold') }), 'columns');
        host.scope.registerDomEvent(fold, 'toggle', () => { host.folds.columns = fold.open; });
        const grid = fold.createDiv({ cls: 'ert-onb-map' });
        const scenes = flattenScenes(reading.model);
        for (const field of columns) {
            const cell = grid.createDiv({ cls: 'ert-onb-map__field' });
            cell.createDiv({ text: bareFieldName(field) });
            const samples = [...new Set(scenes.map(scene => scene.knownMetadata[field]).filter(value => value?.trim()))].slice(0, 3);
            if (samples.length) cell.createDiv({ cls: 'ert-section-desc', text: truncate(samples.join(' · '), 70) });
            const choice = grid.createDiv({ cls: 'ert-onb-map__choice' });
            renderTargetSelect(choice, field, edits.mapping[field] ?? { target: 'custom' }, target => host.commit(setColumnTarget(host.edits, field, target))); // SAFE: a column with no decision is kept under its own name, as the import does
            const select = choice.querySelector('select');
            if (select) keep(select, `column-${field}`);
        }
        for (const key of mappingConflicts(edits.mapping)) fold.createDiv({ cls: 'ert-onb-warn', text: t('ui.onboardingScrivenerReview.mappingConflict', { field: key }) });
    }
}

function renderOpenScene(host: ReviewHost, scene: DraftScene, body: HTMLElement): void {
    const { book } = host;
    const typed = (box: HTMLInputElement | HTMLTextAreaElement, key: string, value: string, change: (value: string) => ImportEdits): void => {
        box.value = value;
        keep(box, key).addClass('ert-input');
        host.scope.registerDomEvent(box, 'input', () => host.commit(change(box.value), key));
        host.scope.registerDomEvent(box, 'blur', host.endTyping);
    };
    const title = labelled(body, t('ui.oneDrop.title'));
    typed(title.createEl('input', { type: 'text' }), `title-${scene.id}`, scene.title, value => editScene(host.edits, scene.id, { title: value }));
    const synopsis = labelled(body, t('ui.oneDrop.synopsis'));
    typed(synopsis.createEl('textarea', { attr: { rows: 3 } }), `synopsis-${scene.id}`, scene.synopsis, value => editScene(host.edits, scene.id, { synopsis: value }));
    if (scene.chapter) {
        const chapter = labelled(body, t('ui.oneDrop.chapterTitle'));
        const box = chapter.createEl('input', { type: 'text' });
        // An emptied box keeps the chapter as it was: Remove chapter start is what takes it away.
        typed(box, `chapter-${scene.id}`, scene.chapter, value => value.trim() ? editScene(host.edits, scene.id, { chapter: value }) : host.edits);
    }

    const pills = body.createDiv({ cls: 'ert-one-drop__pills', attr: { role: 'group' } });
    setAccessibleLabel(pills, t('ui.onboardingScrivenerReview.subplots'));
    for (const { name } of book.subplots) {
        const pill = keep(pills.createEl('button', { cls: 'ert-one-drop__pill', attr: { type: 'button', 'aria-pressed': String(scene.subplots.includes(name)) } }), `pill-${name}`);
        subplotDot(pill, host.colorOf(name));
        pill.createSpan({ text: name });
        host.scope.registerDomEvent(pill, 'click', () => host.commit(toggleSubplot(host.edits, scene, name)));
    }

    const actions = body.createDiv({ cls: 'ert-one-drop__actions' });
    // Worked out again at the click: text typed since this was drawn is in the edits by then.
    const action = (key: string, text: string, next: () => ImportEdits | null): void => {
        const button = new ButtonComponent(actions).setButtonText(text).setDisabled(next() === null).onClick(() => {
            const change = next();
            if (change) host.commit(change);
        });
        keep(button.buttonEl, key);
    };
    action('up', t('ui.oneDrop.moveUp'), () => moveScene(host.edits, host.book, scene, -1));
    action('down', t('ui.oneDrop.moveDown'), () => moveScene(host.edits, host.book, scene, 1));
    const startsAct = book.scenes[scene.number - 2]?.act !== scene.act;
    if (!startsAct && scene.act < book.actCount) action('act', t('ui.oneDrop.startAct', { act: host.actLabel(scene.act + 1) }), () => startNextActAt(host.edits, host.book, scene));
    action('chapter', scene.chapter ? t('ui.oneDrop.removeChapter') : t('ui.oneDrop.startChapter'),
        () => scene.chapter ? editScene(host.edits, scene.id, { chapter: '' }) : startChapter(host.edits, scene.id));
}

/** An act's heading. Folded, it has a bar for each scene: as wide as the scene is long, in its first subplot's color. */
function renderActHeading(host: ReviewHost, section: HTMLElement, act: number, scenes: DraftScene[], fold: { isFolded: boolean; toggle: () => void } | null): void {
    const words = scenes.reduce((sum, scene) => sum + scene.words, 0);
    const heading = fold
        ? keep(section.createEl('button', { cls: 'ert-one-drop__act', attr: { type: 'button', 'aria-expanded': String(!fold.isFolded) } }), `act-${act}`)
        : section.createDiv({ cls: 'ert-one-drop__act' });
    if (fold) {
        setIcon(heading.createSpan({ cls: 'ert-one-drop__chevron' }), 'chevron-right');
        host.scope.registerDomEvent(heading, 'click', fold.toggle);
    }
    heading.createSpan({ text: host.actLabel(act) });
    heading.createSpan({ cls: 'ert-one-drop__act-size', text: t('ui.oneDrop.bookSize', { scenes: tCount('scene', scenes.length), words: wordsText(words) }) });
    if (!fold?.isFolded) return;
    const strip = heading.createSpan({ cls: 'ert-one-drop__strip', attr: { 'aria-hidden': 'true' } });
    for (const scene of scenes) {
        strip.createSpan({ cls: 'ert-one-drop__bar-scene' }).setCssProps({ '--ert-one-drop-color': host.colorOf(scene.subplots[0]), '--ert-one-drop-share': String(Math.max(scene.words, 1)) });
    }
}

function renderScenes(host: ReviewHost, panel: HTMLElement): void {
    const { book, folds } = host;
    const section = panel.createDiv({ cls: 'ert-one-drop__section' });
    section.createDiv({ cls: 'ert-one-drop__label', text: t('ui.oneDrop.bookSize', { scenes: tCount('scene', book.scenes.length), words: wordsText(book.words) }) });
    const longest = Math.max(1, ...book.scenes.map(scene => scene.words));
    // One act has nothing to fold. The scene being edited is always in sight, also after it moves to another act.
    const canFold = book.scenes.some(scene => scene.act !== book.scenes[0].act);
    const openAct = book.scenes.find(scene => scene.id === host.openScene)?.act;
    if (openAct !== undefined) folds.acts.add(openAct);
    const toggle = (act: number): void => {
        if (!folds.acts.delete(act)) folds.acts.add(act);
        if (act === openAct && !folds.acts.has(act)) host.open(null);
        else host.redraw();
    };
    for (const [index, scene] of book.scenes.entries()) {
        const { act } = scene;
        const isFolded = canFold && !folds.acts.has(act);
        if (book.scenes[index - 1]?.act !== act) {
            const next = book.scenes.findIndex((other, at) => at > index && other.act !== act);
            renderActHeading(host, section, act, book.scenes.slice(index, next < 0 ? undefined : next), canFold ? { isFolded, toggle: () => toggle(act) } : null);
        }
        if (isFolded) continue;
        const isOpen = host.openScene === scene.id;
        const item = section.createDiv({ cls: 'ert-one-drop__scene', attr: { 'data-scene': String(scene.id) } });
        item.toggleClass('is-open', isOpen);
        const row = keep(item.createEl('button', { cls: 'ert-one-drop__scenerow', attr: { type: 'button', 'aria-expanded': String(isOpen) } }), `scene-${scene.id}`);
        row.createSpan({ cls: 'ert-one-drop__number', text: String(scene.number) });
        row.createSpan({ cls: 'ert-one-drop__scene-title', text: scene.title });
        const dots = row.createSpan({ cls: 'ert-one-drop__dots' });
        for (const subplot of scene.subplots) subplotDot(dots, host.colorOf(subplot));
        row.createSpan({ cls: 'ert-one-drop__length' }).setCssProps({ '--ert-one-drop-length': `${(scene.words / longest) * 100}%` });
        setAccessibleLabel(row, `${scene.number} ${scene.title}. ${scene.subplots.join(', ')}. ${wordsText(scene.words)}`);
        host.scope.registerDomEvent(row, 'click', () => host.open(isOpen ? null : scene.id));
        host.scope.registerDomEvent(item, 'pointerenter', () => host.light(scene.id));
        host.scope.registerDomEvent(item, 'pointerleave', () => host.light(null));
        if (isOpen) renderOpenScene(host, scene, item.createDiv({ cls: 'ert-one-drop__editor' }));
    }
}

/** After typing: the rows show the new titles while the box the author is in stays as it is. */
/** While a title is typed: the list's names, and the warning, without a redraw. */
export function refreshSceneTitles(panel: HTMLElement, book: DraftBook): void {
    const warning = panel.querySelector<HTMLElement>('.ert-one-drop__long-titles');
    if (warning) warnLongTitles(warning, book);
    for (const scene of book.scenes) {
        panel.querySelector(`[data-scene="${scene.id}"] .ert-one-drop__scene-title`)?.setText(scene.title);
    }
}

/** Redraw the panel, keeping its scroll and the control the author was on. */
export function renderReviewPanel(host: ReviewHost, panel: HTMLElement): void {
    const active = panel.ownerDocument.activeElement;
    const key = active?.instanceOf(HTMLElement) && panel.contains(active) ? active.dataset.keep : undefined;
    const scroll = panel.scrollTop;
    panel.empty();
    renderBook(host, panel);
    renderDoubts(host, panel);
    renderActs(host, panel);
    renderSubplots(host, panel);
    renderColumns(host, panel);
    renderScenes(host, panel);
    panel.scrollTop = scroll;
    if (key) panel.querySelector<HTMLElement>(`[data-keep="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
