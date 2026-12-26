/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * Book setup: how the book is narrated and the clock its scenes are read on.
 * Opened from a book's card in Settings → Core → Books, from the Narration
 * section and from a scene's When. The book's public name and Description
 * are set in Settings → Publish (Decision 2026-12-14, "One home for a book's
 * public name").
 */

import { ButtonComponent, Modal, Notice, Setting as ObsidianSetting } from 'obsidian';
import type RadialTimelinePlugin from '../../main';
import type { BookProfile, NarrationMode } from '../../types/settings';
import { isNarrationMode, NARRATION_MODES } from '../../utils/pov';
import { markNarrationChosen } from '../../utils/books';
import { fitSelectToSelectedLabel } from '../selectSizing';
import { t } from '../../i18n';
import { parseTimeZoneName, zoneName } from '../../utils/timeZones';
import { ZonePlaceSuggest } from '../../sceneTime/SceneWhenModal';
import { createModalBar } from '../../ui/modalBar';

/** The label each narration mode wears in a dropdown. */
export function narrationModeLabel(mode: NarrationMode): string {
    return t(`settings.pov.modes.${mode}`);
}

export type BookSetup = Pick<BookProfile, 'homeTimeZone'> & { narrationMode: NarrationMode };

class BookSetupModal extends Modal {
    constructor(
        private plugin: RadialTimelinePlugin,
        private book: BookProfile,
        private onSubmit: (setup: BookSetup) => Promise<void>
    ) {
        super(plugin.app);
    }

    onOpen() {
        const { contentEl, modalEl } = this;
        contentEl.empty();

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal--book-setup');
        }
        contentEl.addClass('ert-modal-container', 'ert-stack');

        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.generalSection.metadataBadge') });
        // The book this edits, by name: opened from the Narration section it is the active book.
        header.createDiv({ cls: 'ert-modal-title', text: this.book.title });
        contentEl.createDiv({
            cls: 'ert-modal-subtitle',
            text: t('ui.generalSection.metadataSubtitle')
        });

        const form = contentEl.createDiv({ cls: 'ert-stack' });
        let narrationMode: NarrationMode = this.book.narrationMode ?? 'off'; // SAFE: a book without a narration choice is Not set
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

        // The clock the book's scenes are read on, unless a scene or its Place note says otherwise.
        const homeSetting = new ObsidianSetting(form)
            .setName(t('ui.generalSection.homeTimeZoneName'))
            .setDesc(t('ui.generalSection.homeTimeZoneDesc'))
            .addText(text => {
                text.setValue(homeTimeZone);
                text.setPlaceholder(t('ui.generalSection.homeTimeZoneNotSet'));
                text.inputEl.addClass('ert-input--full', 'ert-book-setup__zone');
                text.onChange(value => { homeTimeZone = value; });
                new ZonePlaceSuggest(this.app, text.inputEl, [], place => { homeTimeZone = zoneName(place.zone) ?? ''; }, place => zoneName(place.zone) ?? place.name);
            });
        // Sizes the control for a zone name (a class, not :has(), which Obsidian's scanner flags).
        homeSetting.controlEl.addClass('ert-book-setup__zone-control');
        if (!this.book.homeTimeZone) {
            this.suggestHomeZone(homeSetting.descEl).catch(error => console.error('[Radial Timeline] Book setup: could not read the book\'s scenes for the home zone suggestion', error));
        }

        const actions = contentEl.createDiv({ cls: 'ert-modal-actions' });
        const save = async () => {
            // A zone the plugin can't read is refused here, so no book is saved on a clock it can't use.
            const typedZone = homeTimeZone.trim();
            const zone = typedZone ? parseTimeZoneName(typedZone) : null;
            if (typedZone && !zone) {
                new Notice(t('ui.generalSection.homeTimeZoneUnknown', { zone: typedZone }));
                return;
            }
            await this.onSubmit({ narrationMode, homeTimeZone: zone ? zoneName(zone) ?? undefined : undefined });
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
        descEl.createDiv({ cls: 'ert-book-setup__zone-suggest', text: t('ui.generalSection.homeTimeZoneSuggest') });
    }

    onClose() {
        this.contentEl.empty();
    }
}

/**
 * Open a book's setup. Saving writes the book profile and redraws the
 * timeline (a narration change re-marks the POV characters).
 */
export function openBookSetup(plugin: RadialTimelinePlugin, book: BookProfile, onSaved?: () => void): void {
    new BookSetupModal(plugin, book, async setup => {
        await saveBookSetup(plugin, book, setup);
        onSaved?.();
    }).open();
}

/** Write the setup onto the book and save. Nothing here shows on Community. */
export async function saveBookSetup(plugin: RadialTimelinePlugin, book: BookProfile, setup: BookSetup): Promise<void> {
    // A narration the writer picks is theirs: it no longer follows the old vault value.
    if (setup.narrationMode !== (book.narrationMode ?? 'off')) markNarrationChosen(plugin.settings, book.id); // SAFE: a book without a narration choice is Not set
    if (setup.narrationMode === 'off') delete book.narrationMode;
    else book.narrationMode = setup.narrationMode;
    book.homeTimeZone = setup.homeTimeZone?.trim() || undefined;
    await plugin.persistBookSettings();
}
