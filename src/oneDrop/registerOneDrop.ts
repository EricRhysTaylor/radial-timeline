/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { ONE_DROP_VIEW_TYPE, OneDropView } from './OneDropView';

/** The one-drop tab and the command that opens it. Only a test build has them (see esbuild.config.mjs). */
export function registerOneDrop(plugin: RadialTimelinePlugin): void {
    plugin.registerView(ONE_DROP_VIEW_TYPE, leaf => new OneDropView(leaf, plugin));
    plugin.addCommand({
        id: 'one-drop-import',
        name: t('commands.oneDropImport'),
        callback: () => { void openOneDrop(plugin); },
    });
}

async function openOneDrop(plugin: RadialTimelinePlugin): Promise<void> {
    const { workspace } = plugin.app;
    const open = workspace.getLeavesOfType(ONE_DROP_VIEW_TYPE)[0];
    const leaf = open ?? workspace.getLeaf('tab');
    if (!open) await leaf.setViewState({ type: ONE_DROP_VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
}
