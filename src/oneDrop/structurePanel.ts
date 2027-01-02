import { ButtonComponent, type Component } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { Row } from '../manuscriptReview/inspect';
import type { ReviewHost } from './reviewScreen';
import { t, tCount } from '../i18n';
import { setAccessibleLabel } from '../utils/domTooltip';
import { countWords } from '../utils/text';
import { formatWhenForYaml } from '../utils/date';
import { zoneName } from '../utils/timeZones';
import { worldClockLine } from '../utils/worldClock';
import { frontmatterValueToText } from '../utils/frontmatter';
import { flattenScenes } from '../onboarding/adapters/manuscriptModel';
import { moveScene } from './importDraft';
import { timeButton } from './timeReview';
import type { DraftTiming } from './draftTiming';
import { breakSuggestion } from './breakSuggestion';
import { joinDraft, paragraphs, partsFor, splitDraft, structureText as copy } from './structure';

interface Entry { title: string; chapter: string; act: string; body: string }
const muted = 'ert-one-drop__muted';
const tools = 'ert-review-time__tools';

function browse(panel: HTMLElement, rows: Entry[], index: number, scope: Component, draft: boolean, open: (i: number) => void) {
    const host = panel.createDiv({ cls: 'ert-cast-form ert-structure' });
    const entry = rows[index];
    const navigate = (i: number) => {
        open(i);
        const current = panel.closest('.ert-one-drop')?.querySelector<HTMLElement>('.ert-structure select');
        current?.focus({ preventScroll: true });
    };
    host.createDiv({ cls: muted, text: copy(draft ? 'draft' : 'saved') });
    const picker = host.createDiv({ cls: 'ert-structure__picker' });
    const previous = timeButton(picker, '‹', () => navigate(index - 1));
    previous.disabled = !index;
    setAccessibleLabel(previous, copy('previous'));
    const select = picker.createEl('select', { cls: 'dropdown ert-cast-picker' });
    setAccessibleLabel(select, copy('scene'));
    rows.forEach((r, i) => select.createEl('option', { value: String(i), text: r.title }));
    select.value = String(index);
    scope.registerDomEvent(select, 'change', () => navigate(Number(select.value)));
    const next = timeButton(picker, '›', () => navigate(index + 1));
    next.disabled = index + 1 === rows.length;
    setAccessibleLabel(next, copy('next'));
    const info = host.createDiv({ cls: 'ert-review-time__item ert-cast-card' });
    const titles = [entry.act && copy('act', { number: entry.act }), entry.chapter, tCount('word', countWords(entry.body)),
        tCount('paragraph', paragraphs(entry.body).length)].filter(Boolean);
    info.createEl('strong', { text: titles.join(' · ') });
    const outline = host.createEl('details');
    outline.createEl('summary', { text: copy('outline') + ' · ' + tCount('scene', rows.length) });
    const list = outline.createDiv({ cls: 'ert-structure__list' });
    let act = '';
    for (const [i, row] of rows.entries()) {
        if (row.act && act !== row.act) {
            act = row.act;
            list.createEl('strong', { text: copy('act', { number: act }) });
        }
        if (row.chapter) list.createDiv({ cls: muted, text: row.chapter });
        timeButton(list, row.title, () => navigate(i), i === index);
    }
    const read = host.createEl('details');
    read.createEl('summary', { text: copy('reading') });
    read.createDiv({ cls: 'ert-review-passage', text: entry.body || copy('missing') });
    return { host, info };
}

function clockLine(plugin: RadialTimelinePlugin, el: HTMLElement, row: Pick<Row, 'readsOn' | 'clock' | 'homeWhen'> | DraftTiming, when?: string | null) {
    const world = row.readsOn?.world;
    const worldTime = world && row.clock && worldClockLine(row.clock.moment, world, plugin.settings.planetaryProfiles);
    const label = world ? world.world + ' / ' + world.zone : row.readsOn ? zoneName(row.readsOn.zone) ?? copy('floating') : copy('unresolved');
    el.createDiv({ cls: muted, text: worldTime || [when || t('ui.savedReview.noDate'), label].join(' · ') });
    const home = 'homeWhen' in row ? row.homeWhen : row.when;
    if (home && row.readsOn && (world || row.readsOn.away)) {
        el.createDiv({ cls: muted, text: copy('home', {
            clock: zoneName(row.readsOn.home) ?? copy('floating'), time: formatWhenForYaml(home)
        }) });
    }
}

function edge(host: HTMLElement, heading: string, text: string, tail = false) {
    host.createDiv({ cls: muted, text: heading });
    const trimmed = text.trim();
    const preview = trimmed.length <= 205 ? trimmed : tail ? '…' + trimmed.slice(-205) : trimmed.slice(0, 205) + '…';
    host.createEl('blockquote', { text: preview || copy('missing') });
}

export function renderDraftStructure(panel: HTMLElement, plugin: RadialTimelinePlugin, review: ReviewHost, times: DraftTiming[]) {
    const { book, scope, reading, edits } = review;
    const rows = book.scenes.map((s, i) => ({ title: s.number + '  ' + s.title, chapter: s.chapter,
        act: String(s.act), body: book.proposals[i].body }));
    if (!rows.length) return;
    const index = Math.max(0, book.scenes.findIndex(s => s.id === review.openScene));
    const scene = book.scenes[index];
    const { host, info } = browse(panel, rows, index, scope, true, i => review.open(book.scenes[i].id));
    const model = reading.model;
    const input = flattenScenes(model);
    const sources = new Set(partsFor(edits, scene.id, input).map(p => input[p.source].sourceRef));
    info.createDiv({ cls: muted, text: copy('origin') + ' · ' + [...sources].join(', ') });
    clockLine(plugin, info, times[index], times[index].When);
    const line = info.createDiv({ cls: tools });
    for (const step of [-1, 1] as const) {
        const next = moveScene(edits, book, scene, step);
        timeButton(line, t(step < 0 ? 'ui.oneDrop.moveUp' : 'ui.oneDrop.moveDown'), () => {
            if (next) { review.openScene = scene.id; review.commit(next); }
        }).disabled = !next;
    }
    const body = rows[index].body;
    const options = paragraphs(body);
    if (options.length > 1) {
        const section = host.createDiv({ cls: 'ert-review-time__item ert-cast-card' });
        section.createEl('strong', { text: copy('break') });
        const select = section.createEl('select', { cls: 'dropdown ert-cast-picker' });
        setAccessibleLabel(select, copy('boundary'));
        const choices = options.slice(1);
        const suggested = choices.find(p => p.suggest);
        for (const [i, p] of choices.entries()) {
            select.createEl('option', { value: String(p.at), text: [copy('paragraph', { number: i + 2 }),
                p.suggest && copy('cue'), p.text.slice(0, 75)].filter(Boolean).join(' · ') });
        }
        const preview = section.createDiv({ cls: 'ert-structure__boundary' });
        const choose = (offset: number) => {
            select.value = String(offset);
            preview.empty();
            const left = body.slice(0, offset);
            const right = body.slice(offset);
            edge(preview, copy('before') + ' · ' + tCount('word', countWords(left)), left, true);
            preview.createDiv({ cls: 'ert-structure__rule', text: copy('break') });
            edge(preview, copy('after') + ' · ' + tCount('word', countWords(right)), right);
        };
        scope.registerDomEvent(select, 'change', () => choose(Number(select.value)));
        choose((suggested ?? choices[0]).at);
        section.createDiv({ cls: muted, text: copy('plan') });
        const actions = section.createDiv({ cls: tools });
        new ButtonComponent(actions).setButtonText(copy('split')).setCta().onClick(() => {
            const next = splitDraft(model, edits, book, scene.id, Number(select.value));
            if (!next) return;
            review.openScene = scene.id;
            review.commit(next);
        });
        breakSuggestion(section, plugin, scope, body, at => { choose(at); select.focus(); });
    } else host.createDiv({ cls: muted, text: copy('short') });
    const following = rows[index + 1];
    if (!following) { host.createDiv({ cls: muted, text: copy('end') }); return; }
    const join = host.createDiv({ cls: 'ert-review-time__item ert-cast-card' });
    join.createEl('strong', { text: copy('now') });
    edge(join, rows[index].title, body, true);
    edge(join, following.title, following.body);
    const joined = joinDraft(model, edits, book, scene.id, reading.doubts);
    join.createDiv({ cls: muted, text: joined ? copy('joinHint', { title: scene.title }) : copy('blocked') });
    if (joined) timeButton(join.createDiv({ cls: tools }), copy('join'), () => { review.openScene = scene.id; review.commit(joined); });
}

export function renderSavedStructure(panel: HTMLElement, plugin: RadialTimelinePlugin, scope: Component, scenes: Row[],
    opened: string | undefined, open: (id: string) => void) {
    if (!scenes.length) { panel.createDiv({ text: t('ui.savedReview.noScenes') }); return; }
    const index = Math.max(0, scenes.findIndex(row => row.path === opened));
    const row = scenes[index];
    const rows = scenes.map(r => ({ title: r.title, chapter: frontmatterValueToText(r.frontmatter.Chapter),
        act: frontmatterValueToText(r.frontmatter.Act), body: r.body }));
    const { host, info } = browse(panel, rows, index, scope, false, i => open(scenes[i].path));
    info.createDiv({ cls: muted, text: row.path });
    clockLine(plugin, info, row, row.rawWhen);
    const cache = plugin.app.metadataCache;
    const note = cache.getFileCache(row.file);
    const incoming = Object.entries(cache.resolvedLinks).filter(([, targets]) => targets[row.path]).map(([path]) => path);
    const outgoing = Object.keys(cache.resolvedLinks[row.path] ?? {});
    info.createDiv({ text: [tCount('linkSource', incoming.length), tCount('linkTarget', outgoing.length),
        tCount('noteEmbed', note?.embeds?.length ?? 0), tCount('blockId', Object.keys(note?.blocks ?? {}).length)].join(' · ') });
    const refs = info.createEl('details');
    refs.createEl('summary', { text: copy('references') });
    for (const [label, paths] of [[copy('incoming'), incoming], [copy('outgoing'), outgoing],
        [t('ui.savedReview.reference'), row.references]] as const) {
        if (!paths.length) continue;
        refs.createEl('strong', { text: label });
        for (const path of paths) refs.createDiv({ text: path });
    }
    if (!incoming.length && !outgoing.length) refs.createDiv({ cls: muted, text: copy('noLinks') });
    const card = host.createDiv({ cls: 'ert-review-time__item ert-cast-card' });
    card.createEl('strong', { text: copy('now') });
    edge(card, row.title, row.body, true);
    const next = scenes[index + 1];
    if (next) {
        card.createDiv({ cls: 'ert-structure__rule', text: copy('break') });
        edge(card, next.title, next.body);
    } else card.createDiv({ cls: muted, text: copy('end') });
    timeButton(card.createDiv({ cls: tools }), t('ui.savedReview.open'), () => {
        void plugin.app.workspace.openLinkText(row.path, '', 'tab');
    });
}
