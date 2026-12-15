/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

/*
 * A small window over Scene time for a world's link (board 6): the sentence, from
 * Link through this scene, or the line that asks once a link scene has moved.
 */

import { ButtonComponent, Modal, TFile } from 'obsidian';
import { t } from '../i18n';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile } from '../types';
import { bookLinkNotes } from '../services/worldLinkScenes';
import {
    renderWorldLinkCheck, renderWorldLinkEditor, saveWorldChange, saveWorldLink, worldName, type MadeWorldLink,
} from '../settings/sections/WorldLinkEditor';
import { getBookIdForPath } from '../utils/books';
import { linkScenesNow } from '../services/worldLinkScenes';
import { checkWorldLink } from '../utils/worldLink';

export interface WorldLinkModalOptions {
    /** The sentence, or the line for a link scene that moved or is gone. */
    mode: 'link' | 'check';
    /** The scene the window was opened from: the sentence starts with it, and its book's scenes are offered. */
    file: TFile;
    /** After the link is saved. */
    onLinked?: () => void;
    /** Once the window has closed, saved or not: the next world to ask about. */
    onClosed?: () => void;
    /** After Pick another scene: the list whose scene is missing. */
    focusEnd?: 'world' | 'other';
}

export class WorldLinkModal extends Modal {
    private made: MadeWorldLink | null = null;

    constructor(private plugin: RadialTimelinePlugin, private profileId: string, private options: WorldLinkModalOptions) {
        super(plugin.app);
    }

    private get profile(): PlanetaryProfile | undefined {
        return this.plugin.settings.planetaryProfiles?.find(profile => profile.id === this.profileId);
    }

    onOpen(): void {
        this.modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-world-link-modal');
        this.contentEl.addClass('ert-modal-container', 'ert-stack');
        this.draw(this.options.mode, this.options.focusEnd);
    }

    onClose(): void {
        this.contentEl.empty();
        this.options.onClosed?.();
    }

    /** focusEnd: after Pick another scene, the list whose scene is missing. */
    private draw(mode: 'link' | 'check', focusEnd?: 'world' | 'other'): void {
        const profile = this.profile;
        const { contentEl } = this;
        contentEl.empty();
        if (!profile) {
            this.close();
            return;
        }
        const header = contentEl.createDiv({ cls: 'ert-modal-header' });
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.worldLink.modalBadge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.worldLink.modalTitle', { world: worldName(profile) }) });
        const done = () => {
            this.close();
            this.options.onLinked?.();
        };
        if (mode === 'check') {
            const shown = renderWorldLinkCheck(contentEl, this.plugin, profile, {
                save: saveWorldChange(this.plugin, profile.id), onSaved: done, onPick: end => this.draw('link', end),
            });
            if (!shown) this.close();
            return;
        }
        const settings = this.plugin.settings;
        const book = settings.books.find(item => item.id === getBookIdForPath(settings.books, this.options.file.path));
        const notes = bookLinkNotes(this.plugin, book?.sourceFolder ?? settings.sourcePath); // SAFE: a scene in no book offers the active book's scenes
        const footer = createDiv({ cls: 'ert-modal-actions' });
        const button = new ButtonComponent(footer).setButtonText(t('ui.worldLink.link', { world: worldName(profile) })).setCta().setDisabled(true);
        renderWorldLinkEditor(contentEl, {
            profile, profiles: settings.planetaryProfiles ?? [], notes, worldPath: this.options.file.path, // SAFE: a vault with no profiles offers no other worlds
            onChange: made => {
                this.made = made;
                button.setDisabled(!made);
            },
        });
        contentEl.appendChild(footer);
        if (focusEnd) contentEl.querySelectorAll<HTMLSelectElement>('select.ert-world-link__scene')[focusEnd === 'world' ? 0 : 1]?.focus();
        button.onClick(async () => {
            const current = this.profile;
            if (!this.made || !current) return;
            button.setDisabled(true);
            await saveWorldLink(this.plugin, current, this.made);
            done();
        });
    }
}

/** The worlds linked to Earth through `path`. A world turned off from Earth keeps its link, and isn't asked about it. */
export function worldsLinkedThrough(plugin: RadialTimelinePlugin, path: string): PlanetaryProfile[] {
    return (plugin.settings.planetaryProfiles ?? []).filter(profile => profile.linkedToEarth !== false && profile.link // SAFE: a vault with no profiles has no links
        && (profile.link.world.path === path || profile.link.other.path === path));
}

/**
 * Before Scene time saves a link scene: once Obsidian has read the new When, ask
 * about each world whose link no longer matches it. Never moves a scene. Returns a
 * function that stops waiting, for a save that didn't happen.
 */
export function askAboutLinksAfterSave(plugin: RadialTimelinePlugin, file: TFile): () => void {
    const worlds = worldsLinkedThrough(plugin, file.path);
    if (!worlds.length) return () => undefined;
    // Each world whose link no longer matches is asked about in turn: Mars, then Titan.
    const ask = () => {
        const stale = worldsLinkedThrough(plugin, file.path).filter(profile => {
            const now = linkScenesNow(plugin, profile);
            return !!profile.link && !!now && checkWorldLink(profile.link, now.world, now.other).kind !== 'ok';
        });
        const next = (index: number) => {
            const profile = stale[index];
            if (profile) new WorldLinkModal(plugin, profile.id, { mode: 'check', file, onClosed: () => next(index + 1) }).open();
        };
        next(0);
    };
    // The note's properties are read again a moment after the write: ask once they are.
    // Called before the write: the next read of the note asks, or after 5 seconds the window asks anyway.
    const ref = plugin.app.metadataCache.on('changed', changed => {
        if (changed.path !== file.path) return;
        stop();
        ask();
    });
    const timer = window.setTimeout(() => {
        stop();
        ask();
    }, 5000);
    function stop(): void {
        plugin.app.metadataCache.offref(ref);
        window.clearTimeout(timer);
    }
    return stop;
}
