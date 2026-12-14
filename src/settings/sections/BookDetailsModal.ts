/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * Book details: how the book is narrated, and its optional metadata. Opened
 * from a book's card in Settings → Core → Books and from the Narration section.
 */

import { requestTitleChange } from '../../communityShare/bookTitle';
import { ButtonComponent, Modal, Notice, Setting as ObsidianSetting } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { BookProfile, NarrationMode } from '../../types/settings';
import { isNarrationMode, NARRATION_MODES } from '../../utils/pov';
import { markNarrationChosen } from '../../utils/books';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { t } from '../../i18n';
import { scheduleCommunityProjectSync } from '../../communityShare/communityShareClient';
import { parseTimeZoneName, zoneName } from '../../utils/timeZones';
import { ZonePlaceSuggest } from '../../sceneTime/SceneWhenModal';

/** The label each narration mode wears in a dropdown. */
export function narrationModeLabel(mode: NarrationMode): string {
    return t(`settings.pov.modes.${mode}`);
}

export type BookDetails = Pick<BookProfile, 'genre' | 'projectStage' | 'publicLabel' | 'publicDescription' | 'homeTimeZone'> & { narrationMode: NarrationMode };

class BookDetailsModal extends Modal {
    constructor(
        private plugin: RadialTimelinePlugin,
        private book: BookProfile,
        private onSubmit: (details: BookDetails) => Promise<void>
    ) {
        super(plugin.app);
    }

    onOpen() {
        const { contentEl, modalEl } = this;
        contentEl.empty();

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--book-details');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');

        const header = contentEl.createDiv({ cls: 'ert-modal-header' });
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.generalSection.metadataBadge') });
        // The book this edits, by name: opened from the Narration section it is the active book.
        header.createDiv({ cls: 'ert-modal-title', text: this.book.title });
        contentEl.createDiv({
            cls: 'ert-modal-subtitle',
            text: t('ui.generalSection.metadataSubtitle')
        });

        const form = contentEl.createDiv({ cls: 'ert-stack' });
        let narrationMode: NarrationMode = this.book.narrationMode ?? 'off'; // SAFE: a book without a narration choice is Not set
        let genre = this.book.genre ?? ''; // SAFE: an unset book detail opens empty
        let projectStage = this.book.projectStage ?? ''; // SAFE: an unset book detail opens empty
        let publicLabel = this.book.publicLabel ?? ''; // SAFE: an unset book detail opens empty
        let publicDescription = this.book.publicDescription ?? ''; // SAFE: an unset book detail opens empty
        let homeTimeZone = this.book.homeTimeZone ?? ''; // SAFE: a book without a home zone reads every When as written

        new ObsidianSetting(form)
            .setName(t('ui.generalSection.narrationName'))
            .setDesc(t('ui.generalSection.narrationDesc'))
            .addDropdown(dropdown => {
                for (const mode of NARRATION_MODES) dropdown.addOption(mode, narrationModeLabel(mode));
                // Sized to the chosen label, capped, so the long option labels
                // never squeeze the description into a sliver beside them.
                dropdown.selectEl.addClass('ert-input', 'ert-input--fit-selected');
                dropdown.setValue(narrationMode);
                const fit = () => fitSelectToSelectedLabel(dropdown.selectEl, { minPx: 140, maxPx: 220, extraPx: 18 });
                fit();
                dropdown.onChange(value => {
                    if (isNarrationMode(value)) narrationMode = value;
                    fit();
                });
            });

        const addText = (name: string, desc: string, value: string, onChange: (value: string) => void) => {
            new ObsidianSetting(form)
                .setName(name)
                .setDesc(desc)
                .addText(text => {
                    text.setValue(value);
                    text.inputEl.addClass('ert-input--full');
                    text.onChange(onChange);
                });
        };

        // The clock the book's scenes are read on, unless a scene or its Place note says otherwise.
        const homeSetting = new ObsidianSetting(form)
            .setName(t('ui.generalSection.homeTimeZoneName'))
            .setDesc(t('ui.generalSection.homeTimeZoneDesc'))
            .addText(text => {
                text.setValue(homeTimeZone);
                text.setPlaceholder(t('ui.generalSection.homeTimeZoneNotSet'));
                text.inputEl.addClass('ert-input--full', 'ert-book-details__zone');
                text.onChange(value => { homeTimeZone = value; });
                new ZonePlaceSuggest(this.app, text.inputEl, [], place => { homeTimeZone = zoneName(place.zone) ?? ''; }, place => zoneName(place.zone) ?? place.name);
            });
        if (!this.book.homeTimeZone) {
            this.suggestHomeZone(homeSetting.descEl).catch(error => console.error('[Radial Timeline] Book details: could not read the book\'s scenes for the home zone suggestion', error));
        }

        addText(t('ui.generalSection.genreName'), t('ui.generalSection.genreDesc'), genre, value => { genre = value; });
        addText(t('ui.generalSection.projectStageName'), t('ui.generalSection.projectStageDesc'), projectStage, value => { projectStage = value; });
        addText(t('ui.generalSection.publicLabelName'), t('ui.generalSection.publicLabelDesc'), publicLabel, value => { publicLabel = value; });

        new ObsidianSetting(form)
            .setName(t('ui.generalSection.descriptionName'))
            .setDesc(t('ui.generalSection.descriptionDesc'))
            .addTextArea(text => {
                text.setValue(publicDescription);
                text.inputEl.addClass('ert-input--full');
                text.inputEl.rows = 4;
                text.onChange(value => { publicDescription = value; });
            });

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        const save = async () => {
            // A zone the plugin can't read is refused here, so no book is saved on a clock it can't use.
            const typedZone = homeTimeZone.trim();
            const zone = typedZone ? parseTimeZoneName(typedZone) : null;
            if (typedZone && !zone) {
                new Notice(t('ui.generalSection.homeTimeZoneUnknown', { zone: typedZone }));
                return;
            }
            await this.onSubmit({ narrationMode, genre, projectStage, publicLabel, publicDescription, homeTimeZone: zone ? zoneName(zone) ?? undefined : undefined });
            this.close();
        };
        new ButtonComponent(actions).setButtonText(t('common.cancel')).onClick(() => this.close());
        new ButtonComponent(actions).setButtonText(t('common.save')).setCta().onClick(() => { void save(); });
    }

    /**
     * A book with no Home time zone shows each scene on its own clock. Once a
     * scene has a Time zone (its own or its Place note's), say a home zone would
     * let the author compare its times with home.
     */
    private async suggestHomeZone(descEl: HTMLElement): Promise<void> {
        // An empty folder would read the whole vault, other books included.
        if (!this.book.sourceFolder) return;
        const items = await this.plugin.getSceneData({ sourcePath: this.book.sourceFolder });
        if (!this.contentEl.isConnected) return;
        // readsOn is set with or without a When, so a zoned scene not yet dated counts.
        if (!items.some(item => item.itemType === 'Scene' && item.readsOn?.away)) return;
        descEl.createDiv({ cls: 'ert-book-details__zone-suggest', text: t('ui.generalSection.homeTimeZoneSuggest') });
    }

    onClose() {
        this.contentEl.empty();
    }
}

/**
 * Open a book's details. Saving writes the book profile and redraws the
 * timeline (a narration change re-marks the POV characters).
 */
export function openBookDetails(plugin: RadialTimelinePlugin, book: BookProfile, onSaved?: () => void): void {
    new BookDetailsModal(plugin, book, async details => {
        await saveBookDetails(plugin, book, details);
        onSaved?.();
    }).open();
}

/**
 * Write the details onto the book and save. The public label and the
 * Description show with the book on Community, so a change to either sends
 * the book list (throttled; nothing is sent while Community is off).
 */
export async function saveBookDetails(plugin: RadialTimelinePlugin, book: BookProfile, details: BookDetails): Promise<void> {
    const before = { publicLabel: book.publicLabel, publicDescription: book.publicDescription };
    // A narration the writer picks is theirs: it no longer follows the old vault value.
    if (details.narrationMode !== (book.narrationMode ?? 'off')) markNarrationChosen(plugin.settings, book.id); // SAFE: a book without a narration choice is Not set
    if (details.narrationMode === 'off') delete book.narrationMode;
    else book.narrationMode = details.narrationMode;
    book.genre = details.genre?.trim() || undefined;
    book.projectStage = details.projectStage?.trim() || undefined;
    book.publicLabel = details.publicLabel?.trim() || undefined;
    book.publicDescription = details.publicDescription?.trim() || undefined;
    book.homeTimeZone = details.homeTimeZone?.trim() || undefined;
    if (book.publicLabel !== before.publicLabel) requestTitleChange(plugin, book);
    await plugin.persistBookSettings();
    if (book.publicLabel !== before.publicLabel || book.publicDescription !== before.publicDescription) {
        void scheduleCommunityProjectSync(plugin);
    }
}
