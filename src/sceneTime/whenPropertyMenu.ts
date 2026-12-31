/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

import { TFile, type View } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { bindToAllDocuments, listenOn } from '../utils/documents';
import { canonicalizeFrontmatterKey, getActiveFrontmatterMappings } from '../utils/frontmatter';
import { logoMenuTitle } from '../utils/nativeMenus';

/**
 * Edit scene time in the menu of a scene's When property: the one Obsidian opens
 * from the icon beside the name, with a click, a right-click or a key (Obsidian
 * 1.16.0 and newer; older versions never send the event).
 *
 * Obsidian names the property but not its note, so the note comes from the pane
 * that was last clicked or typed in. A property shown anywhere else (an embed, a hover
 * preview) gets no item, rather than one that could open another scene.
 */
export function registerWhenPropertyMenu(plugin: RadialTimelinePlugin, open: (file: TFile) => void): void {
    let used: Element | null = null;
    const remember = (event: UIEvent): void => {
        used = event.targetNode?.instanceOf(Element) ? event.targetNode : null;
    };
    bindToAllDocuments(plugin, doc => {
        const cleanups = (['click', 'contextmenu', 'keydown'] as const).map(type => listenOn(doc, type, remember, { capture: true }));
        return () => cleanups.forEach(cleanup => cleanup());
    });
    plugin.register(() => { used = null; });

    plugin.registerEvent(plugin.app.workspace.on('property-menu', (menu, properties, source) => {
        const target = used;
        used = null;
        if (source !== 'property-editor' || properties.length !== 1 || !target) return;
        if (canonicalizeFrontmatterKey(properties[0], getActiveFrontmatterMappings(plugin.settings)) !== 'When') return;
        const file = noteOfProperty(plugin, target);
        if (!file || !plugin.isSceneFile(file.path)) return;
        menu.addItem(item => item
            .setTitle(logoMenuTitle(plugin.app, t('ui.sceneWhen.command')))
            .setSection('radial-timeline')
            .setIcon('rt-logo')
            .onClick(() => open(file)));
    }));
}

/** The note whose own properties were clicked: in its tab, or in Obsidian's File properties pane. */
function noteOfProperty(plugin: RadialTimelinePlugin, target: Element): TFile | null {
    if (!target.closest('.metadata-container') || target.closest('.internal-embed, .markdown-embed')) return null;
    let note: TFile | null = null;
    plugin.app.workspace.iterateAllLeaves(leaf => {
        if (!leaf.view.containerEl.contains(target)) return;
        const { file } = leaf.view as View & { file?: unknown };
        if (file instanceof TFile) note = file;
    });
    return note;
}
