import { ButtonComponent, DropdownComponent, Notice, TextComponent, setIcon, type TFile } from 'obsidian';
import { t } from '../i18n';
import { ErtModal } from '../ui/ErtModal';
import { parseTimeZoneName } from '../utils/timeZones';
import { zoneCity } from '../utils/sceneClockLabel';
import { ZonePlaceSuggest } from './SceneWhenModal';
import type { SceneTimeService } from './SceneTimeService';
import { journeyClock, PlaceConflict, renderedAnchors, type ZoneChange } from './journeyClock';
import { elapsedLabel, maskNonProse, type SceneTimeSnapshot } from './model';
import { placeNotePlaces } from '../utils/zonePlaces';
import type { StripBlock } from './timeStrip';

function paragraphs(prose: HTMLElement, source: string): Map<string, Element> {
    const blocks = Array.from(prose.children).filter(child =>
        child.matches('p') || child.querySelector(':scope > p:only-child'));
    const matches = renderedAnchors(maskNonProse(source), blocks.map(child => child.textContent || ''));
    return new Map(Array.from(matches, ([quote, index]) => [quote, blocks[index]]));
}

class ChangePlaceModal extends ErtModal {
    private suggest?: ZonePlaceSuggest;
    constructor(private service: SceneTimeService, private file: TFile, private source: string,
        private change: ZoneChange | null, private selection: string, private prose: HTMLElement) { super(service.plugin.app); }

    onOpen(): void {
        this.applyShell({ size: 'sm', containerClasses: ['ert-manuscript-surface', 'ert-place-clock'] });
        this.mountHeader({ title: t('sceneTime.travel.title'), subtitle: t('sceneTime.travel.subtitle') });
        const { service, file, change } = this;
        const issue = journeyClock(service.metadata(file)?.When, service.clockOrigin(file), []).journey.issue;
        if (issue) this.contentEl.createDiv({ cls: 'ert-time-over', text: issue });
        const options = paragraphs(this.prose, this.source);
        const label = this.contentEl.createEl('label', { text: t('sceneTime.travel.line') });
        const paragraph = new DropdownComponent(label).addOption('', t('sceneTime.travel.select'));
        const quotes: string[] = [];
        for (const quote of options.keys()) {
            quotes.push(quote);
            paragraph.addOption(String(quotes.length), quote);
        }
        this.contentEl.createEl('small', { cls: 'setting-item-description', text: t('sceneTime.travel.paragraphs') });
        const selected = quotes.filter(quote => this.selection && options.get(quote)?.textContent?.includes(this.selection));
        const current = change?.quote ?? (selected.length === 1 ? selected[0] : '');
        const index = quotes.indexOf(current);
        if (index >= 0) paragraph.setValue(String(index + 1));
        const preview = this.contentEl.createEl('blockquote', { cls: 'ert-time-assign__quote' });
        const show = (): void => {
            preview.setText(quotes[Number(paragraph.getValue()) - 1] ?? change?.quote ?? '');
            preview.toggleClass('is-hidden', !preview.textContent);
        };
        paragraph.onChange(show);
        show();
        const where = this.contentEl.createEl('label', { text: t('sceneTime.travel.place') });
        let chosen = change ? { name: change.name, zone: change.zone } : null;
        const input = new TextComponent(where).setPlaceholder(t('sceneTime.travel.search')).setValue(change?.name ?? '');
        this.suggest = new ZonePlaceSuggest(this.app, input.inputEl, placeNotePlaces(service.linkedPlaces(file)), place => {
            if (place.zone.kind === 'earth') chosen = { name: place.name, zone: place.zone.id };
        });
        this.contentEl.createEl('p', { cls: 'setting-item-description', text: t('sceneTime.travel.help') });
        const actions = this.mountActions();
        const remove = change ? new ButtonComponent(actions).setButtonText(t('sceneTime.travel.remove')) : null;
        new ButtonComponent(actions).setButtonText(t('common.cancel')).onClick(() => this.close());
        const save = new ButtonComponent(actions).setButtonText(t('sceneTime.travel.save')).setCta().setDisabled(!!issue);
        const submit = async (deleting: boolean): Promise<void> => {
            const quote = quotes[Number(paragraph.getValue()) - 1];
            const name = input.getValue().trim();
            const picked = chosen?.name === name ? chosen : null;
            const zone = parseTimeZoneName(picked?.zone ?? name);
            if (!deleting && !quote) { new Notice(t('sceneTime.travel.select')); return; }
            if (!deleting && !paragraphs(this.prose, this.source).has(quote)) { new Notice(t('sceneTime.travel.detached')); return; }
            if (!deleting && zone?.kind !== 'earth') { new Notice(t('sceneTime.travel.unknown')); return; }
            save.setDisabled(true);
            remove?.setDisabled(true);
            try {
                await service.setPlace(file, this.source, change, deleting || zone?.kind !== 'earth' ? null
                    : { quote, name: picked?.name ?? zoneCity(zone), zone: zone.id });
                this.close();
            } catch (error) {
                new Notice(String(error));
                if (error instanceof PlaceConflict) { this.close(); return; }
                save.setDisabled(!!issue);
                remove?.setDisabled(false);
            }
        };
        remove?.onClick(() => submit(true));
        save.onClick(() => submit(false));
    }

    onClose(): void {
        this.suggest?.close();
        this.contentEl.empty();
    }
}

/** A marker lives in the rendered Time view alone. It never goes into the source or Review. */
export function clearPlaceChanges(prose: HTMLElement): void {
    prose.querySelectorAll(':scope > .ert-studio__place').forEach(el => el.remove());
}

export function placeChanges(prose: HTMLElement, blocks: StripBlock[], snapshot: SceneTimeSnapshot,
    service: SceneTimeService, file: TFile, source: string): void {
    const trip = snapshot.journey;
    if (!trip) return;
    const matches = paragraphs(prose, source);
    for (const change of trip.changes) {
        if (change.line === null) continue;
        const paragraph = matches.get(change.quote);
        if (!paragraph) continue;
        const button = prose.createEl('button', { cls: 'ert-studio__place', attr: { type: 'button' } });
        setIcon(button.createSpan(), 'map-pin');
        button.createSpan({ text: t('sceneTime.travel.change', { name: change.name }) });
        const times = button.createSpan({ cls: 'ert-studio__place-times' });
        const estimate = change.estimated ? '~' : '';
        times.createSpan({ text: change.label ? estimate + change.label : t('sceneTime.travel.noTime') });
        if (change.setting) times.createEl('small', { text: t('sceneTime.travel.setting') + ' · ' + estimate + change.setting });
        setIcon(button.createSpan(), 'pencil');
        button.addEventListener('click', () => new ChangePlaceModal(service, file, source, change, '', prose).open());
        paragraph.before(button);
        const block = blocks.find(item => item.el === paragraph);
        if (block) block.arrival = change;
    }
}

export function placeControls(parent: HTMLElement, prose: HTMLElement, snapshot: SceneTimeSnapshot, service: SceneTimeService, file: TFile, source: string): void {
    const trip = snapshot.journey;
    const matches = trip && paragraphs(prose, source);
    const missing = (change: ZoneChange): boolean => change.line === null || !matches?.has(change.quote);
    const issue = trip?.issue || (trip?.changes.some(missing) ? t('sceneTime.travel.detached') : '');
    if (issue) parent.createDiv({ cls: 'ert-time-over', text: issue });
    if (trip && !trip.issue) {
        const route = [trip.from, ...trip.changes.map(item => item.name)].join(' → ');
        const approximate = snapshot.clock.endEstimated || snapshot.elapsed !== snapshot.estimated;
        const elapsed = t(approximate ? 'sceneTime.travel.estimated' : 'sceneTime.travel.elapsed');
        parent.createDiv({ cls: 'ert-studio__route', text: route });
        parent.createDiv({ cls: 'ert-studio__route', text: snapshot.conflict || snapshot.clock.end === null
            ? t('sceneTime.travel.noTime') : elapsed + ' · ' + elapsedLabel(snapshot.estimated) });
    }
    const control = (label: string, change: ZoneChange | null): void => {
        const button = parent.createEl('button', { cls: 'ert-studio__edit-time', attr: { type: 'button' } });
        setIcon(button.createSpan({ cls: 'ert-studio__open-icon' }), change ? 'pencil' : 'map-pin');
        button.createSpan({ text: label });
        button.addEventListener('click', () => {
            const selection = prose.ownerDocument.getSelection();
            const quote = selection?.anchorNode && prose.contains(selection.anchorNode) ? selection.toString().trim() : '';
            new ChangePlaceModal(service, file, source, change, quote, prose).open();
        });
    };
    for (const change of trip?.changes ?? []) {
        control(t(missing(change) ? 'sceneTime.travel.repair' : 'sceneTime.travel.change', { name: change.name }), change);
    }
    control(t('sceneTime.travel.add'), null);
}
