/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * A small window after Scene time saves a link scene that has moved: "Update the
 * link?" (board 6). The link itself is made in Planet time's Link panel.
 */

import { Modal, TFile } from 'obsidian';
import { t } from '../i18n';
import type RadialTimelinePlugin from '../main';
import type { PlanetaryProfile } from '../types';
import { renderWorldLinkCheck, saveWorldChange, worldName } from '../settings/sections/WorldLinkEditor';
import { linkScenesNow } from '../services/worldLinkScenes';
import { checkWorldLink } from '../utils/worldLink';
import { createModalBar } from '../ui/modalBar';

export interface WorldLinkCheckModalOptions {
    /** The scene Scene time saved. */
    file: TFile;
    /** Once the window has closed, saved or not: the next world to ask about. */
    onClosed?: () => void;
}

export class WorldLinkModal extends Modal {
    constructor(private plugin: RadialTimelinePlugin, private profileId: string, private options: WorldLinkCheckModalOptions) {
        super(plugin.app);
    }

    private get profile(): PlanetaryProfile | undefined {
        return this.plugin.settings.planetaryProfiles?.find(profile => profile.id === this.profileId);
    }

    onOpen(): void {
        this.modalEl.addClass('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-world-link-modal');
        this.contentEl.addClass('ert-modal-container', 'ert-stack');
        const profile = this.profile;
        if (!profile) {
            this.close();
            return;
        }
        const header = createModalBar(this.contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('ui.worldLink.modalBadge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('ui.worldLink.modalTitle', { world: worldName(profile) }) });
        const shown = renderWorldLinkCheck(this.contentEl, this.plugin, profile, {
            save: saveWorldChange(this.plugin, profile.id),
            onSaved: () => this.close(),
            // Pick another scene: Planet time's Link panel, with the scene Scene time saved picked.
            onPick: end => {
                this.close();
                void import('../utils/openPlanetaryTime').then(({ openPlanetaryTime }) => openPlanetaryTime(this.plugin, {
                    profileId: profile.id, scenePath: this.options.file.path, focusEnd: end,
                }));
            },
        });
        if (!shown) this.close();
    }

    onClose(): void {
        this.contentEl.empty();
        this.options.onClosed?.();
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
            if (profile) new WorldLinkModal(plugin, profile.id, { file, onClosed: () => next(index + 1) }).open();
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
