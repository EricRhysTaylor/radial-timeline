import { ButtonComponent, type App, type Component } from 'obsidian';
import { setAccessibleLabel } from '../utils/domTooltip';
import { getBookIdForPath } from '../utils/books';
import type { RadialTimelineSettings } from '../types';
import { t, tCount } from '../i18n';
import { timeButton } from '../oneDrop/timeReview';
import { Choices, type Completed } from './assistance';
import { reviewText, type Impact } from './clockImpact';
import type { Mapping } from './duration';
import { directory, excerpt, linkFor, parts, revise, validName, verifiedCast, type CastEdit, type CastField } from './cast';

export const words = (key: string, vars?: Record<string, string | number>) => t('ui.castLinks.' + key, vars);

export class CastState {

    name = '';
    target = '';
    mode: CastEdit['mode'] = 'alias';
    view: 'list' | 'matches' | 'selected' = 'list';
}

export class Sections {
    readonly choices = new Choices();
    tab: 'time' | 'structure' | 'cast' | 'places' | 'details' | 'ai' = 'time';
    cast = new CastState();
    places = new CastState();
    focus?: string;
    readonly completed = new Map<string, Completed>();
}

export interface CastScene {
    id: string;
    title: string;
    path: string;
    body: string;
    field: CastField | null;
    edits: CastEdit[];
    locked?: boolean;
}
interface Options {
    impact?: (scene: CastScene, entries: string[]) => Impact;
    state: CastState;
    scenes: CastScene[];
    app: App;
    scope: Component;
    mapping: Mapping;
    draft: boolean;
    settings: RadialTimelineSettings;
    redraw: () => void;
    show: (id: string) => void;
    choose: (id: string, edits: CastEdit[]) => void;
}

export function sectionPicker(host: HTMLElement, state: Sections, count: number, places: number, draw: () => void): void {
    const line = host.createDiv({ cls: 'ert-review-time__tools ert-cast-sections' });
    const titles = { structure: t('ui.reviewStructure.title'), time: t('ui.dropTime.title'), cast: words('cast', { count }), places: reviewText('places', { count: places }),
        details: reviewText('details'), ai: reviewText('ai') };
    for (const tab of ['time', 'structure', 'cast', 'places', 'details', 'ai'] as const) {
        timeButton(line, titles[tab], () => {
            if (tab === state.tab) return;
            state.tab = tab;
            const panel = host.closest('.ert-one-drop__panel');
            draw();
            if (panel) {
                panel.scrollTop = 0;
                panel.querySelector<HTMLElement>('.ert-cast-sections [aria-pressed=true]')?.focus();
            }
        }, state.tab === tab);
    }
}

export function inventory(scenes: CastScene[], app: App) {
    const cast = new Map<string, { target: string; names: Set<string>; ids: Set<string> }>();
    for (const scene of scenes) {
        const entries = scene.field?.entries ?? [];
        for (const entry of revise(entries, scene.edits) ?? entries) {
            const { target, display } = parts(entry);
            const resolved = app.metadataCache.getFirstLinkpathDest(target, scene.path);
            const key = (resolved?.path ?? target).normalize('NFC').toLowerCase();
            const person = cast.get(key) ?? { target, names: new Set<string>(), ids: new Set<string>() };
            person.names.add(display);
            person.ids.add(scene.id);
            cast.set(key, person);
        }
    }
    return [...cast.values()].sort((a, b) => b.ids.size - a.ids.size || a.target.localeCompare(b.target));
}

/** Possible names only. Terms from prose never populate a Character property on their own. */
function cues(scenes: CastScene[]) {
    const counts = new Map<string, number>();
    const ignore = /^(The|When|This|There|With|She|His|Her|Then|And|You|They|That|But|For|Had|All|What|How|Not|Was|Now|Have|Has|From|Chapter|One|After|Before|Can|Are|Here|Who|Yes|Miss|Mrs|Sir|Mr)$/i;
    for (const scene of scenes) {
        const terms = scene.body.match(/\b(?:Mrs?\. |Miss |Sir |Lady |Dr\. )?\p{Lu}[\p{L}’'-]{2,}(?: \p{Lu}[\p{L}’'-]{2,})?/gu) ?? [];
        for (const term of new Set(terms)) {
            if (!ignore.test(term) && validName(term)) counts.set(term, (counts.get(term) ?? 0) + 1);
        }
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12);
}

export function renderCast(panel: HTMLElement, options: Options): void {
    const { state, scenes, app, scope, mapping, draft, redraw, show, choose } = options;
    const place = !!options.impact;
    const index = directory(app, mapping, place ? 'Place' : 'Character');
    const copy = (key: string, vars?: Record<string, string | number>) =>
        place && ['guide', 'nameExample', 'target', 'targetExample', 'known', 'people', 'possible', 'searchHint', 'display',
            'canonical', 'needTarget', 'propertyOnly', 'first', 'conflict'].includes(key)
            ? reviewText(key, vars) : words(key, vars);
    const cast = inventory(scenes, app);
    const selected = scenes.filter(s => s.edits.length);
    if (state.view === 'selected' && !selected.length) state.view = 'list';
    const top = panel.createDiv({ cls: 'ert-cast-form' });
    top.createDiv({ cls: 'ert-one-drop__muted', text: copy('guide') });
    const fields = top.createDiv({ cls: 'ert-cast-fields' });
    const input = (key: 'name' | 'target') => {
        const label = fields.createEl('label', { cls: 'ert-review-time__field' });
        label.createSpan({ text: copy(key) });
        const el = label.createEl('input', { type: 'text', placeholder: copy(key + 'Example') });
        el.value = state[key];
        el.maxLength = key === 'name' ? 120 : 260;
        scope.registerDomEvent(el, 'input', () => {
            state[key] = el.value;
            results.empty();
            results.createDiv({ cls: 'ert-one-drop__muted', text: copy('searchHint') });
        });
        scope.registerDomEvent(el, 'keydown', event => {
            if ('key' in event && event.key === 'Enter') { event.preventDefault(); find(); }
        });
        return el;
    };
    const nameInput = input('name');
    const targetInput = input('target');
    const profiles = index.profiles.filter(p => {
        const owner = getBookIdForPath(options.settings.books, p.path);
        return !owner || (!draft && owner === options.settings.activeBookId);
    });
    const known = new Set([...cast.map(c => c.target), ...profiles.map(p => p.target)]);
    if (known.size) {
        const picker = top.createEl('select', { cls: 'dropdown ert-cast-picker' });
        setAccessibleLabel(picker, copy('known'));
        picker.createEl('option', { text: copy('known'), value: '' });
        for (const target of known) picker.createEl('option', { text: target, value: target });
        scope.registerDomEvent(picker, 'change', () => {
            if (picker.value) { state.target = picker.value; targetInput.value = state.target; find(); }
        });
    }
    const controls = top.createDiv({ cls: 'ert-review-time__tools' });
    const find = () => {
        if (!validName(state.name.trim())) {
            results.empty();
            results.createDiv({ cls: 'ert-onb-warn', text: copy('invalid') });
            nameInput.focus();
            return;
        }
        state.name = state.name.trim();
        state.target = state.target.trim();
        state.view = 'matches';
        redraw();
    };
    for (const mode of ['alias', 'merge'] as const) {
        timeButton(controls, copy(mode), () => { state.mode = mode; if (state.name.trim()) find(); else redraw(); }, state.mode === mode);
    }
    new ButtonComponent(controls).setButtonText(copy('find')).setCta().onClick(find);
    const results = panel.createDiv({ cls: 'ert-cast-results' });
    const tabs = results.createDiv({ cls: 'ert-review-time__tools' });
    timeButton(tabs, copy('people', { count: cast.length }), () => { state.view = 'list'; redraw(); }, state.view === 'list');
    if (selected.length) timeButton(tabs, copy(draft ? 'inDraft' : 'selected', { count: selected.length }),
        () => { state.view = 'selected'; redraw(); }, state.view === 'selected');
    if (state.view === 'list') {
        const names = cues(scenes);
        if (names.length) {
            results.createDiv({ cls: 'ert-one-drop__muted', text: copy('possible') });
            const hints = results.createDiv({ cls: 'ert-review-time__tools ert-cast-hints' });
            for (const [name] of names) timeButton(hints, name, () => {
                state.name = name; state.target = ''; find();
            });
        }
        for (const person of cast) {
            const line = results.createDiv({ cls: 'ert-review-time__item' });
            const row = timeButton(line, '', () => {
                state.name = [...person.names][0];
                state.target = person.target;
                find();
            });
            row.addClass('ert-review-time__row');
            const info = row.createSpan();
            info.createEl('strong', { text: person.target });
            info.createEl('small', { text: [...person.names].join(' · ') });
            row.createSpan({ text: tCount('scene', person.ids.size) });
        }
        return;
    }
    const matches = state.view === 'selected' ? selected : scenes.filter(s =>
        excerpt(s.body, state.name) || s.field?.entries.some(v => {
            const p = parts(v);
            return [p.target, p.display].some(n => n.toLowerCase() === state.name.toLowerCase());
        }));
    tabs.createSpan({ cls: 'ert-one-drop__muted', text: tCount('scene', matches.length) });
    const proposal = { ...(place && { place: true as const }), name: state.name, target: state.target, mode: state.mode, proof: '' };
    if (state.view === 'matches') {
        const line = results.createDiv({ cls: 'ert-cast-proposal' });
        if (state.target) {
            line.createEl('code', { text: linkFor(proposal) });
            line.createSpan({ text: copy(state.mode === 'merge' ? 'canonical' : 'display') });
        } else line.createSpan({ text: copy('needTarget') });
    }
    const chooseRow = (scene: CastScene, edits: CastEdit[]) => {
        const scroll = panel.scrollTop;
        const container = panel.parentElement;
        choose(scene.id, edits);
        const current = container?.querySelector<HTMLElement>('.ert-one-drop__panel') ?? panel;
        current.scrollTop = scroll;
        Array.from(current.querySelectorAll<HTMLElement>('[data-cast-id]')).find(el => el.dataset.castId === scene.id)
            ?.focus({ preventScroll: true });
    };
    for (const scene of matches) {
        const card = results.createDiv({ cls: 'ert-review-time__item ert-cast-card' });
        const row = card.createDiv({ cls: 'ert-review-time__tools' });
        const button = timeButton(row, scene.title, () => show(scene.id));
        button.dataset.castId = scene.id;
        const { edits, field } = scene;
        const current = field && revise(field.entries, edits);
        const stale = scene.locked || !current || (edits.length && !verifiedCast(index, field, scene.path, edits));
        const pending = edits.find(e => e.name.toLowerCase() === state.name.toLowerCase());
        const evidence = state.view === 'selected' ? edits.map(e => e.name) : [state.name];
        for (const name of evidence) {
            const quote = excerpt(scene.body, name);
            card.createEl('blockquote', { text: quote ?? copy('propertyOnly') });
        }
        if (field) card.createDiv({ cls: 'ert-one-drop__muted', text: field.key + ' · ' + (field.entries.join(', ') || copy('empty')) });
        const explain = (entries: string[]) => {
            const impact = options.impact?.(scene, entries);
            if (impact?.text) card.createDiv({ cls: impact.warning ? 'ert-onb-warn' : 'ert-cast-proposal', text: impact.text });
        };
        if (current && edits.length) explain(current);
        if (stale) card.createDiv({ cls: 'ert-onb-warn', text: copy('locked') });
        for (const edit of edits) {
            const accepted = card.createDiv({ cls: 'ert-review-time__tools' });
            accepted.createEl('code', { text: linkFor(edit) });
            if (!stale || edits.length === 1) {
                timeButton(accepted, copy('remove'), () => chooseRow(scene, edits.filter(e => e !== edit)));
            }
        }
        if (stale && edits.length > 1) timeButton(card, copy('removeAll'), () => chooseRow(scene, []));
        if (state.view !== 'matches' || stale || pending || !field || !state.target) continue;
        const proof = index.proof(state.name, state.target, field, scene.path);
        const edit = { ...proposal, proof: proof ?? '' };
        const next = revise(field.entries, [...edits, edit]);
        if (!proof || !next) {
            card.createDiv({ cls: 'ert-onb-warn', text: current.includes(linkFor(edit)) ? copy('already') : copy('conflict') });
            continue;
        }
        explain(next);
        if (!place && !field.entries.length && !edits.length) card.createDiv({ cls: 'ert-one-drop__muted', text: copy('first') });
        const actions = card.createDiv({ cls: 'ert-review-time__tools' });
        timeButton(actions, copy(draft ? 'include' : 'select'), () => chooseRow(scene, [...edits, edit])).addClass('ert-saved-review__select');
        actions.createSpan({ cls: 'ert-one-drop__muted', text: copy('unchanged') });
    }
}
