/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type RadialTimelinePlugin from '../main';
import { PlanetaryTimeModal, type PlanetLinkRequest } from '../modals/PlanetaryTimeModal';

/**
 * Open the Planet time window: the book's scenes on Earth's bar and a world's bar.
 * With `link`, its Link panel opens at the top for that world.
 */
export function openPlanetaryTime(plugin: RadialTimelinePlugin, link?: PlanetLinkRequest): void {
    new PlanetaryTimeModal(plugin.app, plugin, link).open();
}
