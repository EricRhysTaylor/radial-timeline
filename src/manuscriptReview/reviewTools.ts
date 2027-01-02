import { ButtonComponent, type Component } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t, tCount } from '../i18n';
import { hasDesktopFeatures } from '../platform/nodeModules';
import { previewPrice } from '../ai/cost/runPreview';
import { setAccessibleLabel } from '../utils/domTooltip';
import { scenePeople } from '../synopsis/scenePeople';
import { frontmatterValueToText, readSceneNarration } from '../utils/frontmatter';
import { timeButton } from '../oneDrop/timeReview';
import type { Sections } from './castPanel';
import { reviewText as copy } from './clockImpact';
import { sha256Hex } from '../utils/sha256';
import { checkPassages, narrowed, remember, retainResults, passages, price, type Passage, type ScopeChoice } from './assistance';

type Scene = Passage & { context?: string; frontmatter: Record<string, unknown> };

export function renderTools(panel: HTMLElement, plugin: RadialTimelinePlugin, scope: Component, state: Sections,
    rows: Scene[], current: (id?: string) => boolean, open: (id: string, edit: boolean) => void): void {
    if (!rows.length) { panel.createDiv({ text: t('ui.savedReview.noScenes') }); return; }
    const host = panel.createDiv({ cls: 'ert-cast-form' });
    const ai = state.tab === 'ai';
    const picker = host.createEl('select', { cls: 'dropdown ert-cast-picker' });
    setAccessibleLabel(picker, copy('choice'));
    for (const row of rows) picker.createEl('option', { text: row.title, value: row.id });
    picker.value = rows.find(r => r.id === state.focus)?.id ?? rows[0].id;
    const content = host.createDiv({ cls: 'ert-cast-results' });
    const results = host.createDiv({ cls: 'ert-cast-results' });
    let generation = 0;
    // Nothing is chosen until the author chooses, so a redraw can't offer a scene they left out.
    let choice: ScopeChoice | undefined = state.portion && 'single';
    let summary = false;
    const excluded = new Set<string>();
    const settings = () => JSON.stringify([plugin.settings.aiSettings, plugin.settings.activeBookId, plugin.settings.planetaryProfiles,
        plugin.settings.enableAiSceneAnalysis, plugin.getActiveBook()?.homeTimeZone]);
    const initial = settings();
    const available = () => hasDesktopFeatures() && plugin.settings.enableAiSceneAnalysis === true;
    const fingerprints = new Map<string, string>();
    if (ai) for (const row of rows) {
        fingerprints.set(row.id, sha256Hex(JSON.stringify([row.id, row.title, row.frontmatter, row.body, row.context, initial])));
    }
    const displayResults = () => {
        results.empty();
        if (!state.completed.size) return;
        results.createEl('strong', { text: copy('completed') });
        for (const item of state.completed.values()) {
            const scene = rows.find(r => r.id === item.id);
            if (!scene) continue;
            const card = results.createDiv({ cls: 'ert-review-time__item ert-cast-card' });
            card.createEl('strong', { text: scene.title });
            const { evidence, problem, unsupported } = item.answer;
            const show = (entries: typeof evidence, label: string) => {
                if (!entries.length) return;
                card.createDiv({ cls: 'ert-one-drop__muted', text: label });
                const grouped = new Map<string, string[]>();
                for (const { quote, text } of entries) grouped.set(quote, [...(grouped.get(quote) ?? []), text]);
                for (const [quote, values] of grouped) {
                    card.createEl('blockquote', { text: quote });
                    card.createDiv({ text: values.join(' · ') });
                }
            };
            show(evidence, copy('preview'));
            if (problem) card.createDiv({ cls: 'ert-onb-warn', text: copy(problem) });
            else if (unsupported.length) {
                const fields = unsupported.map(key => copy('field_' + key)).join(', ');
                card.createDiv({ cls: 'ert-onb-warn', text: copy('unsupported', { fields }) });
            } else if (!evidence.length) card.createDiv({ text: copy('noEvidence') });
            if (item.earlier?.length) show(item.earlier, copy('earlierEvidence'));
            timeButton(card, copy('review'), () => open(item.id, item.summary));
        }
    };
    const refreshResults = (force = false) => {
        const sameSettings = available() && initial === settings();
        const changed = retainResults(state.completed, id => sameSettings && fingerprints.has(id) && current(id)
            ? fingerprints.get(id) : undefined);
        if (force || changed) displayResults();
    };
    let invalidate: (() => void) | undefined;
    scope.register(() => { generation++; invalidate = undefined; });
    const draw = () => {
        const version = ++generation;
        invalidate = undefined;
        content.empty();
        const row = rows.find(r => r.id === picker.value) ?? rows[0];
        picker.toggleClass('ert-review-time--hidden', ai && choice !== 'single');
        if (!ai) {
            const fields = new Map<string, string>([[copy('title'), row.title]]);
            const raw = row.frontmatter.Character;
            const names = (Array.isArray(raw) ? raw : [raw]).filter((name): name is string => typeof name === 'string');
            const people = scenePeople({ Character: names, pov: readSceneNarration(row.frontmatter) },
                panel.closest('.ert-saved-review') ? plugin.getActiveBook()?.narrationMode : undefined, raw, true);
            fields.set(copy('viewpoint'), people.pov.map(person => person.name).join(', ') || copy('none'));
            const keys = new Set(['Synopsis', 'Act', 'Subplot', 'Narration', 'Character', 'Place', ...Object.keys(row.frontmatter)]);
            for (const key of keys) fields.set(key, frontmatterValueToText(row.frontmatter[key]) || copy('none'));
            const select = content.createEl('select', { cls: 'dropdown ert-cast-picker' });
            setAccessibleLabel(select, copy('field'));
            for (const key of fields.keys()) select.createEl('option', { text: key, value: key });
            const value = content.createDiv({ cls: 'ert-cast-proposal', text: row.title });
            scope.registerDomEvent(select, 'change', () => value.setText(fields.get(select.value) ?? ''));
            const buttons = content.createDiv({ cls: 'ert-review-time__tools' });
            timeButton(buttons, t('ui.savedReview.open'), () => open(row.id, true));
            timeButton(buttons, t('ui.dropTime.title'), () => open(row.id, false));
            content.createEl('strong', { text: copy('passage') });
            content.createDiv({ cls: 'ert-review-passage', text: row.body });
            return;
        }
        content.createDiv({ cls: 'ert-one-drop__muted', text: copy('guideAI') });
        const modes = content.createDiv({ cls: 'ert-review-time__tools' });
        for (const mode of [false, true]) timeButton(modes, copy(mode ? 'summary' : 'check'), () => {
            summary = mode;
            draw();
        }, mode === summary);
        content.createEl('strong', { text: copy('scope') });
        const scopes = content.createDiv({ cls: 'ert-review-time__tools' });
        for (const key of ['single', 'flagged', 'whole'] as const) {
            timeButton(scopes, copy(key, { count: key === 'flagged' ? rows.filter(r => r.flagged).length : rows.length }), () => {
                choice = key;
                state.portion = undefined;
                excluded.clear();
                draw();
            }, choice === key);
        }
        if (!choice) return;
        const portion = state.portion?.text;
        const eligible = passages(rows, choice, row.id, new Set());
        const inScope = choice === 'single' ? 1 : choice === 'whole' ? rows.length : rows.filter(r => r.flagged).length;
        if (eligible.length < inScope) content.createDiv({ cls: 'ert-one-drop__muted',
            text: copy('noText', { count: inScope - eligible.length }) });
        const selected = narrowed(passages(rows, choice, row.id, excluded), state.portion);
        const plan = available() && selected.length ? price(plugin, selected, summary) : null;
        const preview = content.createDiv({ cls: 'ert-cast-proposal' });
        if (plan) {
            preview.createEl('strong', { text: plan.provider + ' · ' + plan.identity });
            preview.createDiv({ text: plan.local ? t('ui.runPreview.localCost') : plan.costUSD === null ? copy('price') : previewPrice(plan.costUSD, plan.range) });
        } else preview.createDiv({ text: copy(available() && !selected.length ? 'recheck' : 'unavailable') });
        preview.createDiv({ text: copy('context') });
        const list = content.createEl('details');
        list.createEl('summary', { text: copy('payload', { scenes: tCount('scene', selected.length) }) });
        for (const input of eligible) {
            const title = rows.find(r => r.id === input.id)?.title ?? '';
            const line = list.createEl('label', { cls: 'ert-review-time__tools' });
            if (choice !== 'single') {
                const box = line.createEl('input', { type: 'checkbox' });
                box.checked = !excluded.has(input.id);
                scope.registerDomEvent(box, 'change', () => {
                    if (box.checked) excluded.delete(input.id);
                    else excluded.add(input.id);
                    draw();
                    content.querySelector('details')?.setAttribute('open', '');
                });
            }
            line.createEl('strong', { text: title });
            if (excluded.has(input.id)) continue;
            if (choice === 'single') {
                const area = list.createEl('textarea', { cls: 'ert-review-passage' });
                area.readOnly = true;
                area.value = input.text;
                setAccessibleLabel(area, copy('passage'));
                timeButton(list, copy(portion ? 'allText' : 'portion'), () => {
                    const marked = area.value.slice(area.selectionStart, area.selectionEnd).trim();
                    if (!portion && !marked) return;
                    state.portion = portion ? undefined : { id: input.id, text: marked };
                    state.focus = input.id;
                    draw();
                });
            } else {
                const passage = list.createEl('details');
                passage.createEl('summary', { text: copy('passage') });
                passage.createDiv({ cls: 'ert-review-passage', text: input.text });
            }
        }
        if (portion) content.createEl('blockquote', { text: portion });
        if (!plan) return;
        const buttons = content.createDiv({ cls: 'ert-review-time__tools' });
        const status = content.createDiv({ cls: 'ert-one-drop__muted', attr: { role: 'status' } });
        let stopped = false;
        const active = () => generation === version && !stopped;
        const valid = () => active() && panel.isShown() && panel.doc.visibilityState === 'visible' && available() && initial === settings() && current() &&
            JSON.stringify(plan) === JSON.stringify(price(plugin, selected, summary));
        invalidate = () => {
            if (!active()) return;
            stopped = true;
            buttons.empty();
            refreshResults();
            status.setText(copy('stale'));
        };
        const start = async () => {
            if (!active()) return;
            if (!valid()) { invalidate?.(); return; }
            buttons.empty();
            const completed = new Set<string>();
            let unresolved = 0;
            const progress = (message = '') => {
                const remaining = selected.length - completed.size - unresolved;
                const counts = copy('scanCounts', { checked: completed.size, unresolved, remaining });
                status.setText(message ? message + ' ' + counts : counts);
            };
            const finish = (message = '') => {
                invalidate = undefined;
                buttons.empty();
                progress(message);
                if (completed.size < selected.length) {
                    timeButton(buttons, copy('retryScope'), () => {
                        completed.forEach(id => excluded.add(id));
                        draw();
                    });
                }
            };
            progress();
            timeButton(buttons, copy('stop'), () => {
                stopped = true;
                finish(copy('stopped'));
            });
            try {
                const reason = await checkPassages(plugin, selected, summary, plan, valid, (input, answer) => {
                    if (answer.problem || answer.unsupported.length) unresolved++;
                    else completed.add(input.id);
                    progress();
                    const fingerprint = fingerprints.get(input.id);
                    if (!fingerprint) return;
                    remember(state.completed, input, { id: input.id, fingerprint, answer, summary });
                    displayResults();
                });
                if (!active()) return;
                if (!valid()) { invalidate?.(); return; }
                finish(reason ? copy('unreadableBatch') : '');
            } catch {
                if (!active()) return;
                if (!valid()) { invalidate?.(); return; }
                finish(copy('runStopped'));
            }
        };
        new ButtonComponent(buttons).setButtonText(copy(plan.local ? 'local' : 'run')).setCta().onClick(() => { void start(); });
    };
    scope.registerDomEvent(picker, 'change', () => {
        state.focus = picker.value;
        // A highlighted passage belongs to its own scene: choosing another, on
        // either tab, lets it go, so it never shows under a scene it isn't in.
        if (ai || state.portion?.id !== picker.value) state.portion = undefined;
        excluded.clear();
        draw();
    });
    if (ai) {
        refreshResults(true);
        scope.registerInterval(window.setInterval(() => {
            const changed = settings() !== initial || !current();
            if (changed) refreshResults();
            if (invalidate && (changed || !panel.isShown())) invalidate();
        }, 1200));
    }
    draw();
}
