import { ButtonComponent } from 'obsidian';
import { setAccessibleLabel } from '../utils/domTooltip';
import { t } from '../i18n';
import { parseDuration, parseWhenClock, formatWhenDate } from '../utils/date';
import { editScene } from './importDraft';
import { draftMatches, timeEvidence, type DraftTiming, type TimeField } from './draftTiming';
import type { ReviewHost } from './reviewScreen';

export interface TimeReview {
    active: boolean;
    clock: boolean;
    flagged: boolean;
    hideWheel: boolean;
    evidence: Map<number, ReturnType<typeof timeEvidence>>;
}

export function coverage(times: DraftTiming[]): string {
    return t('ui.dropTime.coverage', { count: times.length, dates: times.filter(r => r.when).length,
        durations: times.filter(r => parseDuration(r.Duration)).length });
}

export function showTimingGaps(header: HTMLElement, dates: number, durations: number): void {
    if (dates || durations) header.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.timingGaps', { dates, durations }) });
}

export function timeButton(parent: HTMLElement, text: string, action: () => void, selected?: boolean): HTMLButtonElement {
    const button = new ButtonComponent(parent).setButtonText(text).onClick(action).buttonEl;
    button.type = 'button';
    if (selected !== undefined) button.setAttribute('aria-pressed', String(selected));
    return button;
}

export function renderChronology(host: ReviewHost, panel: HTMLElement, times: DraftTiming[], state: TimeReview): void {
    const scroll = panel.scrollTop;
    const active = panel.ownerDocument.activeElement;
    const keep = active?.instanceOf(HTMLElement) && panel.contains(active) ? active.dataset.time : null;
    panel.empty();
    const rows = timeRows(host.book, times, state);
    const flagged = rows.filter(row => row.attention);

    const header = panel.createDiv({ cls: 'ert-review-time__head' });
    header.createDiv({ cls: 'ert-one-drop__heading', text: t('ui.dropTime.title') + ' · ' + host.edits.title });
    header.createDiv({ text: coverage(times) });
    showTimingGaps(header, times.filter(r => !r.When).length, times.filter(r => !r.Duration).length);
    if (draftMatches(host.reading.model, host.edits, host.book)) {
        header.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.oneDrop.sourceChecked', { count: host.edits.leftOut.length }) });
    }
    const interpreted = times.filter(r => r.when && /[a-z]/i.test(r.When) && !/^\d{4}-/.test(r.When) && !r.clock?.worldWhen);
    if (interpreted.length) header.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.dropTime.matched', { count: interpreted.length }) });
    header.createDiv({ cls: 'ert-one-drop__muted', text: t(times.some(r => r.when) ? 'ui.dropTime.guide' : 'ui.dropTime.undated') });
    const controls = header.createDiv({ cls: 'ert-review-time__tools' });
    const choose = (value: boolean) => {
        state.flagged = value;
        host.open(null);
        panel.scrollTop = 0;
    };
    timeButton(controls, t('ui.dropTime.flagged', { count: flagged.length }), () => choose(true), state.flagged).dataset.time = 'needs';
    timeButton(controls, t('ui.dropTime.all', { count: rows.length }), () => choose(false), !state.flagged).dataset.time = 'all';
    const shown = state.flagged ? flagged : rows;
    if (!shown.length) panel.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.dropTime.clear') });
    for (const { scene, timing, evidence, date, duration, attention } of shown) {
        const open = scene.id === host.openScene;
        const card = panel.createDiv({ cls: 'ert-review-time__item', attr: { 'data-scene': scene.id } });
        card.toggleClass('is-open', open);
        const row = timeButton(card, '', () => host.open(open ? null : scene.id));
        row.addClass('ert-review-time__row');
        row.dataset.time = String(scene.id);
        row.setAttribute('aria-expanded', String(open));
        const info = row.createSpan();
        info.createEl('strong', { text: scene.number + '  ' + scene.title });
        const dateLabel = timing.when && timing.clock && !timing.clock.worldWhen && /[a-z]/i.test(timing.When) && !/^\d{4}-/.test(timing.When)
            ? timing.When + ' → ' + formatWhenDate(timing.clock.local) : timing.When;
        info.createEl('small', { text: [dateLabel || t('ui.dropTime.noDate'), timing.Duration].filter(Boolean).join(' · ') });
        if (attention) row.createSpan({ cls: 'ert-review-time__flag', text: t(timing.invalid ? 'ui.dropTime.invalid' :
            timing.earlierThan ? 'ui.dropTime.order' : 'ui.dropTime.cue') });
        row.createSpan({ text: open ? '−' : '+' });
        if (!open) continue;
        const detail = card.createDiv({ cls: 'ert-review-time__detail' });
        if (timing.earlierThan) detail.createDiv({ text: t('ui.dropTime.before', { scene: timing.earlierThan }) });
        if (evidence.passage) detail.createEl('blockquote', { text: evidence.passage });
        if (evidence.clue) detail.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.dropTime.clue', { clue: evidence.clue }) });
        if (!evidence.passage && !evidence.clue) detail.createEl('blockquote', { text: host.book.proposals[scene.number - 1].body.slice(0, 160) });
        const field = (name: TimeField, suggestion?: string) => {
            const key = timing.keys[name];
            const section = detail.createDiv({ cls: 'ert-review-time__field' });
            const label = section.createEl('label');
            label.createSpan({ text: key || name });
            const tools = section.createDiv({ cls: 'ert-review-time__tools' });
            const box = tools.createEl('input', { type: 'text', attr: {
                placeholder: t(name === 'When' ? 'ui.dropTime.dateHint' : 'ui.dropTime.durationHint') } });
            setAccessibleLabel(box, key || name);
            box.value = timing[name];
            box.dataset.time = name;
            const locked = !key || (name === 'When' && !!(timing.readsOn?.world || timing.problem));
            box.disabled = locked;
            if (locked) {
                section.createDiv({ text: t(key ? 'ui.dropTime.locked' : 'ui.dropTime.unmapped') });
                return;
            }
            const accept = (value: string) => {
                if (!key) return;
                const next = editScene(host.edits, scene.id, { [name]: { key, value } });
                state.flagged = false;
                host.commit(next);
                const button = panel.querySelector<HTMLElement>('[data-time="' + scene.id + '"]');
                button?.focus({ preventScroll: true });
                button?.scrollIntoView({ block: 'nearest' });
            };
            const save = timeButton(tools, t('ui.dropTime.use'), () => accept(box.value.trim()));
            save.disabled = true;
            const hint = section.createDiv({ cls: 'ert-one-drop__muted' });
            host.scope.registerDomEvent(box, 'input', () => {
                const value = box.value.trim();
                const valid = !!value && (name === 'When' ? !!parseWhenClock(value, true) : !!parseDuration(value));
                save.disabled = !valid || value === timing[name];
                hint.setText(value && !valid ? t(name === 'When' ? 'ui.dropTime.dateHint' : 'ui.dropTime.durationHint') : '');
            });
            host.scope.registerDomEvent(box, 'keydown', event => { if ('key' in event && event.key === 'Enter' && !save.disabled) save.click(); });
            if (timing[name]) timeButton(tools, t('ui.dropTime.remove'), () => accept(''));
            if (suggestion) {
                timeButton(section, t('ui.dropTime.suggestion', { value: suggestion }), () => accept(suggestion)).addClass('ert-review-time__use');
            }
        };
        field('When', date);
        field('Duration', duration);
        detail.createDiv({ cls: 'ert-one-drop__muted', text: t('ui.dropTime.durationNote') });
    }

    panel.scrollTop = scroll;
    if (keep) panel.querySelector<HTMLElement>('[data-time="' + CSS.escape(keep) + '"]')?.focus({ preventScroll: true });
}

export function timeRows(book: ReviewHost['book'], times: DraftTiming[], state: TimeReview) {
    return book.scenes.map((scene, i) => {
        const timing = times[i];
        let evidence = state.evidence.get(scene.id);
        if (!evidence) {
            evidence = timeEvidence(book.proposals[i].body);
            state.evidence.set(scene.id, evidence);
        }
        const day = timing.clock && !timing.clock.worldWhen ? formatWhenDate(timing.clock.local) : '';
        const date = !timing.When && !timing.clock?.worldWhen && !timing.readsOn?.world && evidence.date !== day ? evidence.date : undefined;
        const duration = !timing.Duration ? evidence.duration : undefined;
        const attention = !!(timing.invalid || timing.earlierThan || date || duration || (day && evidence.date && evidence.date !== day));
        return { scene, timing, evidence, date, duration, attention };
    });
}
