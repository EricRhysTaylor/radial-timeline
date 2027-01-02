/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import type RadialTimelinePlugin from '../main';
import { Notice } from 'obsidian';
import { t } from '../i18n';
import { obsidianImportDeps, unfinishedImport } from './importBook';
import { ONE_DROP_VIEW_TYPE, OneDropView } from './OneDropView';

/** The one-drop tab and the command that opens it. */
export function registerOneDrop(plugin: RadialTimelinePlugin): void {
    plugin.registerView(ONE_DROP_VIEW_TYPE, leaf => new OneDropView(leaf, plugin));
    // Obsidian stores shortcuts by ID. Both names focus the same tab, including an open draft.
    const open = () => { void openOneDrop(plugin); };
    plugin.addCommand({ id: 'import-manuscript', name: t('ui.onboardingModal.importTitle'), callback: open });
    plugin.addCommand({ id: 'onboard-manuscript', name: t('commands.manuscriptImport'), callback: open });
    plugin.app.workspace.onLayoutReady(() => { void offerUnfinished(plugin); });
}

/** Obsidian closed during an import: say so once, with the way back to it. */
async function offerUnfinished(plugin: RadialTimelinePlugin): Promise<void> {
    if (plugin.app.workspace.getLeavesOfType(ONE_DROP_VIEW_TYPE).length > 0) return; // The open tab says it.
    const plan = await unfinishedImport(obsidianImportDeps(plugin));
    if (!plan) return;
    const notice = new Notice(t('ui.oneDrop.unfinishedTitle', { title: plan.title }), 0);
    const button = notice.messageEl.createEl('button', { text: t('ui.oneDrop.openImport') });
    button.onClickEvent(event => {
        event.stopPropagation();
        notice.hide();
        void openOneDrop(plugin);
    });
}

/** See RadialTimelinePlugin.openImport. */
export async function openOneDrop(plugin: RadialTimelinePlugin, path?: string, onImported?: () => void): Promise<void> {
    const { workspace } = plugin.app;
    const open = workspace.getLeavesOfType(ONE_DROP_VIEW_TYPE)[0];
    const leaf = open ?? workspace.getLeaf('tab');
    if (!open) await leaf.setViewState({ type: ONE_DROP_VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
    if (path !== undefined && leaf.view instanceof OneDropView) await leaf.view.bring(path, onImported);
}
