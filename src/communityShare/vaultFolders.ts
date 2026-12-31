import type RadialTimelinePlugin from '../main';
import { hasDesktopFeatures, nodeFs } from '../platform/nodeModules';
import { getVaultBasePath } from '../utils/pandocBundledLayouts';

/**
 * Which vault folder on this computer has which vault ID (settings.vaultId).
 *
 * The ID travels with the vault's settings. That is right for the vault's other
 * computers, and wrong for a folder that was copied to start another book: the
 * copy comes with the first vault's ID. Both folders are on this computer, so a
 * list that every vault here can read tells them apart. A moved or renamed vault
 * keeps its ID, because its old folder is gone.
 *
 * Mac and PC only: an iPad gives no folder path. The list never leaves this
 * computer.
 */
const LIST_KEY = 'radial-timeline.community.vault-folders';
const LIST_VERSION = 1;

interface VaultFolderList {
    version: number;
    folders: Record<string, string>;
}

function readFolders(): Record<string, string> {
    // Obsidian's loadLocalStorage is kept per vault. This list has to be the same for all of them.
    const stored = window.localStorage.getItem(LIST_KEY);
    if (!stored) return {};
    try {
        const list = JSON.parse(stored) as Partial<VaultFolderList> | null;
        if (list?.version !== LIST_VERSION || typeof list.folders !== 'object' || list.folders === null) return {};
        return Object.fromEntries(Object.entries(list.folders).filter(([, folder]) => typeof folder === 'string'));
    } catch {
        // Not a list this plugin wrote. The next save writes a new one.
        return {};
    }
}

/** This vault's folder with links resolved, so one folder opened two ways is one. */
function thisFolder(plugin: RadialTimelinePlugin): string | null {
    if (!hasDesktopFeatures()) return null;
    const path = getVaultBasePath(plugin);
    return path ? folderOnDisk(path) : null;
}

function folderOnDisk(path: string): string | null {
    try {
        return nodeFs().realpathSync(path);
    } catch {
        // Not there any more (moved, deleted, a disk that isn't connected).
        return null;
    }
}

/** Another vault folder on this computer has this ID: this one came with a copy of it. */
export function isAnotherFoldersVaultId(plugin: RadialTimelinePlugin, id: string): boolean {
    const here = thisFolder(plugin);
    const listed = here ? readFolders()[id] : undefined;
    if (!here || !listed) return false;
    const there = folderOnDisk(listed);
    return there !== null && there !== here;
}

/** This folder has this ID, and no other. */
export function rememberVaultFolder(plugin: RadialTimelinePlugin, id: string): void {
    const here = thisFolder(plugin);
    if (!here) return;
    const folders = readFolders();
    if (folders[id] === here) return;
    const others = Object.entries(folders).filter(([, folder]) => folder !== here);
    const list: VaultFolderList = { version: LIST_VERSION, folders: { ...Object.fromEntries(others), [id]: here } };
    try {
        window.localStorage.setItem(LIST_KEY, JSON.stringify(list));
    } catch (error) {
        // The app's storage is full. The vault keeps its ID, and a copy of it isn't told apart, as on iPad.
        console.warn('[Community] The list of vault folders could not be saved.', error);
    }
}

/** On start: a folder whose settings hold an ID claims it, unless another folder here has it. */
export function claimVaultFolder(plugin: RadialTimelinePlugin): void {
    const id = plugin.settings.communityShare?.vaultId;
    if (id && !isAnotherFoldersVaultId(plugin, id)) rememberVaultFolder(plugin, id);
}
