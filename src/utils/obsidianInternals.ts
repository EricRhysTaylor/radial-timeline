/*
 * Radial Timeline Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * The undocumented Obsidian surfaces the plugin reaches for: the settings
 * pane, the command manager, a leaf's tab header and a Bases view's own
 * filters. Every call site goes through here so the cast lives in one place
 * and a future API change is one edit.
 */

import type { App, BasesConfigFileFilter, BasesViewConfig, WorkspaceLeaf } from 'obsidian';

export const PLUGIN_SETTINGS_TAB_ID = 'radial-timeline';

type SettingPane = { open: () => void; close: () => void; openTabById: (id: string) => void };
type CommandManager = { commands?: Record<string, unknown>; executeCommandById?: (id: string) => unknown };
type Hotkey = { modifiers?: string[]; key?: string };
type HotkeyManager = { getHotkeys?: (id: string) => Hotkey[] | undefined; getDefaultHotkeys?: (id: string) => Hotkey[] | undefined };

/** Open Obsidian's settings pane on `tabId`. False when the private surface is absent. */
export function openSettingsTab(app: App, tabId: string = PLUGIN_SETTINGS_TAB_ID): boolean {
    const setting = (app as unknown as { setting?: SettingPane }).setting; // SAFE: the settings pane is not in Obsidian's public typings; this is the one cast for it
    if (!setting) return false;
    setting.open();
    setting.openTabById(tabId);
    return true;
}

/** Close Obsidian's settings pane, for an action that shows something behind it. */
export function closeSettings(app: App): void {
    (app as unknown as { setting?: SettingPane }).setting?.close(); // SAFE: the settings pane is not in Obsidian's public typings
}

/** Run a command by id. False when the command manager is absent. */
export function executeCommandById(app: App, commandId: string): boolean {
    const commands = (app as unknown as { commands?: CommandManager }).commands; // SAFE: the command manager is not in Obsidian's public typings; this is the one cast for it
    if (!commands?.executeCommandById) return false;
    commands.executeCommandById(commandId);
    return true;
}

/** Hand a vault file to the device: an iPad offers the apps that open it, such as Word. False when Obsidian can't. */
export async function openWithDeviceApp(app: App, vaultPath: string): Promise<boolean> {
    const host = app as unknown as { openWithDefaultApp?: (path: string) => Promise<void> }; // SAFE: opening a file outside Obsidian is not in its public typings; this is the one cast for it
    if (!host.openWithDefaultApp) return false;
    await host.openWithDefaultApp(vaultPath);
    return true;
}

/** Whether this version of Obsidian has a command. */
export function hasCommand(app: App, commandId: string): boolean {
    const commands = (app as unknown as { commands?: CommandManager }).commands; // SAFE: the command manager is not in Obsidian's public typings; this is the one cast for it
    return !!commands?.commands?.[commandId];
}

/** A command's hotkey: the person's own if they set one, else Obsidian's. Null when it has none. */
export function commandHotkey(app: App, commandId: string): { modifiers: string[]; key: string } | null {
    const manager = (app as unknown as { hotkeyManager?: HotkeyManager }).hotkeyManager; // SAFE: the hotkey manager is not in Obsidian's public typings; this is the one cast for it
    const hotkey = (manager?.getHotkeys?.(commandId) ?? manager?.getDefaultHotkeys?.(commandId))?.[0]; // SAFE: no custom list means the default applies; an empty custom list means the person removed it
    return hotkey?.key ? { modifiers: hotkey.modifiers ?? [], key: hotkey.key } : null; // SAFE: a bare key has no modifiers
}

/** The leaf whose tab header is `header`, or null. Tab headers carry no leaf id in the DOM. */
export function leafForTabHeader(app: App, header: Element): WorkspaceLeaf | null {
    let found: WorkspaceLeaf | null = null;
    app.workspace.iterateAllLeaves(leaf => {
        if ((leaf as unknown as { tabHeaderEl?: Element }).tabHeaderEl === header) found = leaf; // SAFE: a leaf's tab header is not in Obsidian's public typings; this is the one cast for it
    });
    return found;
}

/**
 * A Bases view's own filters ("This view" in the filter menu), in the form a
 * `.base` file stores them; undefined when the view has none. The public
 * config has no getter for them.
 */
export function basesViewFilters(config: BasesViewConfig): BasesConfigFileFilter | undefined {
    const filters = (config as unknown as { filters?: { serialize?: () => BasesConfigFileFilter } }).filters; // SAFE: a view's own filters are not in Obsidian's public typings; this is the one cast for them
    return typeof filters?.serialize === 'function' ? filters.serialize() : undefined;
}

/** Obsidian's file explorer drag payload is not part of its public API. */
export function internalDraggedFiles(app: App): unknown[] {
    const manager = (app as unknown as { dragManager?: { draggable?: { file?: unknown; files?: unknown[] }; draggedItems?: Array<{ file?: unknown }> } }).dragManager;
    const single = manager?.draggable?.file;
    const multiple = manager?.draggable?.files;
    return [single, ...(Array.isArray(multiple) ? multiple : []), ...(Array.isArray(manager?.draggedItems) ? manager.draggedItems.map(item => item.file) : [])].filter(Boolean);
}
