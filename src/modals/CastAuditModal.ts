import { App, ButtonComponent, DropdownComponent, Modal } from 'obsidian';
import type { RadialTimelineSettings } from '../types';
import { t, tCount } from '../i18n';
import { createModalBar } from '../ui/modalBar';
import { auditCast } from '../cast/auditCast';
import { castLink, possibleMatches, type CastChoice, type CastMember, type ImportCast } from '../cast/castReview';

interface ImportReview {
    cast: ImportCast;
    changed: (scenes: number[]) => void;
}

function picker(parent: HTMLElement, label: string): HTMLSelectElement {
    const field = parent.createEl('label', { cls: 'ert-cast-field' });
    field.createSpan({ text: label });
    return new DropdownComponent(field).selectEl;
}

function bioPreview(parent: HTMLElement, member: CastMember): void {
    const bio = member.bio;
    const line = parent.createDiv({ cls: 'ert-cast-bio' });
    line.createEl('strong', { text: member.name });
    if (!bio) {
        line.createSpan({ text: t('ui.castReview.noBio') });
        return;
    }
    line.createSpan({ text: [bio.path, bio.book].filter(Boolean).join(' · ') });
    if (!bio.character) line.createSpan({ text: t('ui.castReview.otherNote') });
    if (bio.aliases.length) line.createSpan({ text: t('ui.castReview.aliases', { names: bio.aliases.join(', ') }) });
}

function importChoices(body: HTMLElement, review: ImportReview, source: CastMember,
    targets: CastMember[], label: (person: CastMember) => string): void {
    const { cast } = review;
    const rows = source.appearances;
    const choices = new Map<string, CastChoice>();
    for (const [i, target] of targets.entries()) {
        choices.set('merge-' + i, { mode: 'merge', target });
        choices.set('alias-' + i, { mode: 'alias', target });
    }

    function populate(select: HTMLSelectElement, current?: CastChoice): void {
        for (const [key, option] of choices) {
            const name = label(option.target);
            const text = option.mode === 'merge' ? t('ui.castReview.merge', { name }) : t('ui.castReview.alias', { name });
            select.createEl('option', { text }).value = key;
            if (current?.target === option.target && current.mode === option.mode) select.value = key;
        }
        select.disabled = !targets.length;
    }

    // A completely unchecked group may no longer have a legal target after
    // the author has reassigned a different name elsewhere in the review.
    if (source.bulk && !targets.includes(source.bulk.target)) cast.chooseAll(source);
    if (rows.length > 1 && targets.length) {
        const bulk = picker(body, t('ui.castReview.allScenes'));
        bulk.createEl('option', { text: t('ui.castReview.perScene') }).value = '';
        bulk.createEl('option', { text: t('ui.castReview.clearAll') }).value = 'clear';
        populate(bulk, source.bulk);
        bulk.addEventListener('change', () => {
            if (!bulk.value) {
                cast.editIndividually(source);
            } else {
                if (!cast.chooseAll(source, choices.get(bulk.value))) return;
                if (!source.bulk) bulk.value = '';
                review.changed(rows.map(row => row.scene));
            }
            renderRows();
        });
    }

    const list = body.createDiv({ cls: 'ert-cast-body' });
    function renderRows(): void {
        list.empty();
        const group = source.bulk;
        const summary = group ? list.createDiv({ cls: 'ert-cast-field ert-section-desc' }) : undefined;
        summary?.createSpan({ text: t('ui.castReview.excludeHint') });
        const count = summary?.createSpan({ attr: { 'aria-live': 'polite' } });
        const updateCount = () => count?.setText(t('ui.castReview.included', {
            count: rows.filter(row => row.choice).length, total: rows.length
        }));
        updateCount();
        for (const row of rows) {
            const item = list.createDiv({ cls: 'ert-cast-row' });
            const change = (next?: CastChoice) => {
                if (!cast.choose(source, row, next)) return;
                yaml.setText(cast.preview(row));
                updateCount();
                review.changed([row.scene]);
            };
            if (group) {
                const field = item.createEl('label', { cls: 'ert-cast-include' });
                const check = field.createEl('input', { type: 'checkbox' });
                check.checked = !!row.choice;
                field.createSpan({ text: row.title });
                check.addEventListener('change', () => change(check.checked ? group : undefined));
            } else {
                const choice = picker(item, row.title);
                choice.createEl('option', { text: t('ui.castReview.keep') }).value = '';
                populate(choice, row.choice);
                choice.addEventListener('change', () => change(choices.get(choice.value)));
            }
            const yaml = item.createEl('code', { text: cast.preview(row) });
        }
    }
    renderRows();
}

/** Both views inspect the same scene links. Only the importer can stage edits. */
export function renderCastReview(parent: HTMLElement, members: CastMember[], review?: ImportReview): void {
    const panel = parent.createDiv({ cls: 'ert-cast-panel' });
    if (review) panel.createDiv({ cls: 'ert-section-desc', text: t('ui.castReview.hint') });
    const names = [...members].sort((a, b) => a.name.localeCompare(b.name));
    const suggestions = new Map(names.map(person => [person, possibleMatches(person, names)]));
    const ordered = [...names.filter(person => suggestions.get(person)?.length),
        ...names.filter(person => !suggestions.get(person)?.length)];
    const counts = new Map<string, number>();
    for (const person of names) counts.set(person.name, (counts.get(person.name) ?? 0) + 1); // SAFE: first occurrence starts at zero.
    const label = (person: CastMember) => counts.get(person.name) !== 1
        ? person.bio?.path ?? (person.key.startsWith('link:')
            ? t('ui.castReview.unresolvedLink', { name: person.name })
            : t('ui.castReview.plainText', { name: person.name }))
        : person.name;
    const select = picker(panel, t('ui.castReview.character'));
    ordered.forEach((person, i) => {
        const count = new Set(person.appearances.map(row => row.scene)).size;
        select.createEl('option', { text: label(person) + ' · ' + tCount('scene', count) }).value = String(i);
    });
    const body = panel.createDiv({ cls: 'ert-cast-body' });
    function showPerson(): void {
        body.empty();
        const source = ordered[select.selectedIndex];
        if (!source) return;
        const targets = review ? review.cast.targets(source) : names.filter(person => person !== source);
        const matches = (suggestions.get(source) ?? []).filter(person => targets.includes(person)); // SAFE: no suggestions leaves candidates unranked.
        targets.sort((a, b) => Number(matches.includes(b)) - Number(matches.includes(a)) || a.name.localeCompare(b.name));
        if (matches.length && (review || matches.length > 1)) body.createDiv({ cls: 'ert-section-desc', text: t('ui.castReview.possible', {
            names: matches.map(label).join(', ')
        }) });
        if (review) {
            if (!targets.length && names.length > 1) body.createDiv({ cls: 'ert-section-desc', text: t('ui.castReview.inUse') });
            importChoices(body, review, source, targets, label);
            return;
        }

        const compare = picker(body, t('ui.castReview.compare'));
        compare.createEl('option', { text: t('ui.castReview.current') }).value = '';
        targets.forEach((target, i) => { compare.createEl('option', { text: label(target) }).value = String(i); });
        compare.disabled = targets.length === 0;
        if (matches.length === 1) compare.value = '0';
        const preview = body.createDiv({ cls: 'ert-cast-body' });
        function showPreview(): void {
            preview.empty();
            const target = targets[compare.selectedIndex - 1];
            const bios = preview.createDiv({ cls: 'ert-cast-bios' });
            bioPreview(bios, source);
            if (target) {
                bioPreview(bios, target);
                if (source.bio && target.bio) preview.createDiv({ cls: 'ert-section-desc', text: t('ui.castReview.conflict') });
            }
            for (const row of source.appearances) {
                const item = preview.createDiv({ cls: 'ert-cast-row' });
                item.createEl('strong', { text: row.title });
                item.createEl('code', { text: row.original });
                if (target) {
                    for (const mode of ['merge', 'alias'] as const) {
                        const option = item.createDiv({ cls: 'ert-cast-field' });
                        option.createSpan({ text: mode === 'merge' ? t('ui.castReview.oneName') : t('ui.castReview.keepLabel') });
                        option.createEl('code', { text: castLink(row, { mode, target }) });
                    }
                }
            }
        }
        compare.addEventListener('change', showPreview);
        showPreview();
    }
    select.addEventListener('change', showPerson);
    showPerson();
}

export class CastAuditModal extends Modal {
    constructor(app: App, private readonly settings: RadialTimelineSettings) {
        super(app);
    }

    onOpen(): void {
        this.modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--onboarding');
        const root = this.contentEl;
        root.addClass('ert-modal-container', 'ert-stack');
        const audit = auditCast(this.app, this.settings);
        const header = createModalBar(root, 'ert-modal-header');
        header.createDiv({ cls: 'ert-modal-title', text: [t('commands.castAudit'), audit?.title].filter(Boolean).join(' · ') });
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.castReview.readOnly') });
        root.createDiv({ cls: 'ert-section-desc', text: audit?.members.length
            ? t('ui.castReview.auditHint') : t('ui.castReview.empty') });
        if (audit?.members.length) renderCastReview(root.createDiv({ cls: 'ert-onb-list' }), audit.members);
        new ButtonComponent(root.createDiv({ cls: 'ert-modal-actions' }))
            .setButtonText(t('ui.onboardingModal.close')).setCta().onClick(() => this.close());
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
