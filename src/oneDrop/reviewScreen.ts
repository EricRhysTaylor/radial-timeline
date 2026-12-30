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
import { missingOutlineText, renderTargetSelect, truncate } from '../modals/OnboardingScrivenerReview';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { bareFieldName, isDerivedOutlineField, mappingConflicts } from '../onboarding/adapters/scrivenerAdapter';
import { summarizeImport } from '../onboarding/importSummary';
import { getFormattingLocale, t, tCount } from '../i18n';
import { STAGE_ORDER, type Stage } from '../utils/constants';
import { setAccessibleLabel } from '../utils/domTooltip';
import {
    addSubplot, editScene, moveScene, setActCount, setColumnTarget, setSubplotColumn, startNextActAt, subplotColumn, toggleSubplot,
    type DraftBook, type DraftScene, type ImportEdits,
} from './importDraft';
import type { ManuscriptReading } from './readManuscript';

/** Parts of the panel the author opened. They stay as left while the review is open. */
export interface ReviewFolds { columns: boolean; addingSubplot: boolean }

export interface ReviewHost {
    scope: Component;
    reading: Extract<ManuscriptReading, { kind: 'read' }>;
    /** The book and its edits as they are now, typing included. */
    readonly book: DraftBook;
    readonly edits: ImportEdits;
    folds: ReviewFolds;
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

export const wordsText = (words: number): string => t('ui.oneDrop.words', { count: new Intl.NumberFormat(getFormattingLocale()).format(words) });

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
}

function renderActs(host: ReviewHost, panel: HTMLElement): void {
    const { book } = host;
    const row = panel.createDiv({ cls: 'ert-one-drop__acts', attr: { role: 'group' } });
    setAccessibleLabel(row, t('ui.onboardingScrivenerReview.acts'));
    row.createSpan({ cls: 'ert-one-drop__label', text: t('ui.onboardingScrivenerReview.acts') });
    const choices = row.createDiv({ cls: 'ert-one-drop__segments' });
    const counts = [...new Set([...OFFERED_ACTS, book.actCount, ...(book.highestSourceAct > 6 ? [book.highestSourceAct] : [])])].sort((a, b) => a - b);
    for (const count of counts) {
        const button = keep(choices.createEl('button', { cls: 'ert-one-drop__segment', text: String(count), attr: { type: 'button', 'aria-pressed': String(count === book.actCount) } }), `acts-${count}`);
        setAccessibleLabel(button, t('ui.oneDrop.acts', { count }));
        host.scope.registerDomEvent(button, 'click', () => { if (count !== book.actCount) host.commit(setActCount(host.edits, count)); });
    }
}

function renderSubplots(host: ReviewHost, panel: HTMLElement): void {
    const { book, edits, folds, reading } = host;
    const section = panel.createDiv({ cls: 'ert-one-drop__section' });
    const head = section.createDiv({ cls: 'ert-one-drop__sectionhead' });
    head.createSpan({ cls: 'ert-one-drop__label', text: t('ui.onboardingScrivenerReview.subplots') });
    const columns = reading.model.customFields.filter(field => !isDerivedOutlineField(field));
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
    const columns = reading.model.customFields.filter(field => !isDerivedOutlineField(field));
    const summary = summarizeImport(host.book.proposals);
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
    const notes = [
        { names: summary.characters, text: t('ui.onboardingScrivenerReview.createCharacterNotesCount', { count: summary.characters.length }), key: 'createCharacterNotes' as const },
        { names: summary.places, text: t('ui.onboardingScrivenerReview.createPlaceNotesCount', { count: summary.places.length }), key: 'createPlaceNotes' as const },
    ].filter(note => note.names.length > 0);
    for (const note of notes) {
        const row = panel.createDiv({ cls: 'ert-onb-check' });
        const toggle = new ToggleComponent(row).setValue(edits[note.key]).onChange(on => host.commit({ ...host.edits, [note.key]: on }));
        keep(toggle.toggleEl, note.key);
        setAccessibleLabel(toggle.toggleEl, note.text);
        row.createSpan({ cls: 'ert-one-drop__muted', text: note.text });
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
    const chapters = book.scenes.filter(other => other.chapter && other.number < scene.number).length;
    action('chapter', scene.chapter ? t('ui.oneDrop.removeChapter') : t('ui.oneDrop.startChapter'),
        () => editScene(host.edits, scene.id, { chapter: scene.chapter ? '' : t('ui.oneDrop.newChapter', { number: chapters + 1 }) }));
}

function renderScenes(host: ReviewHost, panel: HTMLElement): void {
    const { book } = host;
    const section = panel.createDiv({ cls: 'ert-one-drop__section' });
    section.createDiv({ cls: 'ert-one-drop__label', text: t('ui.oneDrop.bookSize', { scenes: tCount('scene', book.scenes.length), words: wordsText(book.words) }) });
    const longest = Math.max(1, ...book.scenes.map(scene => scene.words));
    let act = 0;
    for (const scene of book.scenes) {
        if (scene.act !== act) section.createDiv({ cls: 'ert-one-drop__act', text: host.actLabel(act = scene.act) });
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
export function refreshSceneTitles(panel: HTMLElement, book: DraftBook): void {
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
    renderActs(host, panel);
    renderSubplots(host, panel);
    renderColumns(host, panel);
    renderScenes(host, panel);
    panel.scrollTop = scroll;
    if (key) panel.querySelector<HTMLElement>(`[data-keep="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
