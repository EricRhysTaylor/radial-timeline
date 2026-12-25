import { setAccessibleLabel } from '../utils/domTooltip';
import type { ReviewMark } from './reviewModel';
import { label } from './reviewStore';
import type { StudioBook } from './studioModel';
import { shareable, wordComment } from './wordNotes';

export function promptLabel(mark: ReviewMark) {
    return [label(mark.kind), mark.kind === 'edit' ? mark.replacement : '', mark.note].filter(Boolean).join(' · ');
}

/** A local filter never adds a note to either export. */
export function notePicker(el: HTMLElement, book: StudioBook, marks: ReviewMark[], ai: boolean, onChange: (count: number) => void, fixed = false, passagesOnly = false) {
    const controls = el.createDiv({ cls: 'ert-review-actions ert-review-filters' });
    const scope = setAccessibleLabel(controls.createEl('select', { cls: 'dropdown ert-review-select' }), label('wordScope'));
    scope.createEl('option', { value: 'selected', text: label(ai ? 'aiPassages' : 'wordSelectedScenes') });
    scope.createEl('option', { value: 'all', text: label(ai ? 'aiScenes' : 'wholeBook') });
    scope.hidden = passagesOnly;
    const search = setAccessibleLabel(controls.createEl('input', { type: 'search', placeholder: label('wordSearch') }), label('wordSearch'));
    const filters = el.createDiv({ cls: 'ert-review-actions ert-review-filter-status' });
    const list = el.createDiv({ cls: 'ert-review-preview ert-review-word ert-review-choices' });
    const choices = shareable(marks).map(mark => {
        const scenes = book.scenes.filter(scene => scene.sceneId === mark.sceneId);
        const title = scenes.length === 1 ? scenes[0].title : label('missing');
        const row = list.createEl('label');
        const box = row.createEl('input', { type: 'checkbox' });
        box.disabled = scenes.length !== 1;
        const detail = row.createDiv();
        detail.createEl('strong', { text: title });
        if (mark.quote) detail.createEl('blockquote', { text: mark.quote });
        const text = ai ? promptLabel(mark) : wordComment(mark, label(mark.kind));
        detail.createDiv({ text });
        const terms = [title, text, mark.quote, ...mark.tags].join(' ').toLocaleLowerCase();
        return { row, box, terms, mark };
    });
    const empty = list.createEl('p', { text: label('wordNoMatch') });
    const only = filters.createEl('label');
    const selectedOnly = only.createEl('input', { type: 'checkbox' });
    only.createSpan({ text: label('wordSelected') });
    const count = filters.createSpan({ attr: { 'aria-live': 'polite' } });
    const chosen = () => choices.filter(c => c.box.checked && !c.box.disabled).map(c => c.mark);
    const update = () => {
        const selected = chosen();
        onChange(selected.length);
        for (const { row, box, terms } of choices) {
            row.toggleClass('ert-review-choice-selected', box.checked);
            row.toggleClass('is-hidden', selectedOnly.checked ? !box.checked : !terms.includes(search.value.trim().toLocaleLowerCase()));
        }
        empty.hidden = choices.some(c => !c.row.hasClass('is-hidden'));
        const scenes = !ai && scope.value === 'all' ? book.scenes.length : new Set(selected.map(n => n.sceneId)).size;
        count.setText(label(ai ? 'aiCount' : 'wordCount', { marks: selected.length, scenes }));
    };
    if (fixed && choices.length === 1) {
        choices[0].box.checked = true;
        choices[0].box.hidden = search.hidden = only.hidden = true;
    }
    search.oninput = scope.onchange = selectedOnly.onchange = update;
    for (const choice of choices) choice.box.onchange = update;
    function lock() {
        const inputs = [scope, search, selectedOnly, ...choices.map(c => c.box)].filter(c => !c.disabled);
        for (const input of inputs) input.disabled = true;
        return () => { for (const input of inputs) input.disabled = false; };
    }
    return { chosen, update, lock, expanded: () => scope.value === 'all' };
}
