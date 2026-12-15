/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import type RadialTimelinePlugin from '../main';
import { openSettingsTab } from './obsidianInternals';

/** Open Settings → Core at Planetary time, where a world's zones and its link to Earth are set. */
export function openPlanetaryTime(plugin: RadialTimelinePlugin): void {
    plugin.settingsTab?.setActiveTab('core');
    openSettingsTab(plugin.app);
    plugin.settingsTab?.revealSettingsSection('core', 'planetary');
}
