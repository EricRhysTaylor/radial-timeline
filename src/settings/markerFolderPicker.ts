import { FuzzySuggestModal, normalizePath, Notice, type Setting } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { getActiveBook } from '../utils/books';
import { t } from '../i18n';
import { DEFAULT_MARKER_FOLDER, markerDestination } from '../markers/markerFolder';
import { addPathChip } from './pathChip';

interface Choice { relative: string; label: string }

class MarkerFolderPicker extends FuzzySuggestModal<Choice> {
    constructor(plugin: RadialTimelinePlugin, private choices: Choice[], private save: (path: string) => void) {
        super(plugin.app);
    }
    getItems() { return this.choices; }
    getItemText(item: Choice) { return item.label; }
    onChooseItem(item: Choice) { this.save(item.relative); }
}

export function markerFolderControl(plugin: RadialTimelinePlugin, row: Setting, disposed: () => boolean) {
    let generation = 0;
    const refresh = () => {
        const version = ++generation;
        const book = getActiveBook(plugin.settings);
        row.controlEl.querySelector(':scope > .ert-path-chips')?.remove();
        if (!book?.sourceFolder) {
            row.setDesc(t('markers.folderMissing'));
            return;
        }
        const { id, title, sourceFolder, markerFolder } = book;
        const root = normalizePath(sourceFolder);
        const relative = markerFolder ?? '';
        const current = () => {
            const active = getActiveBook(plugin.settings);
            return !disposed() && generation === version && active?.id === id && active.sourceFolder === sourceFolder
                && active.markerFolder === markerFolder ? active : null;
        };
        const available = (folder: string) => {
            try { return markerDestination(plugin, id, folder, true); }
            catch { return null; }
        };
        const path = available(relative);
        row.setDesc(path ? t('markers.folderHelp', { book: title }) : t('markers.folderUnavailable'));
        const save = async (next: string) => {
            const active = current();
            if (!active || next === relative) return;
            if (!available(next)) {
                new Notice(t('markers.folderUnavailable'));
                refresh();
                return;
            }
            active.markerFolder = next;
            try {
                await plugin.saveSettings();
            } catch {
                if (active.markerFolder === next) active.markerFolder = markerFolder;
                new Notice(t('markers.folderSaveFailed'));
            }
            if (!disposed()) refresh();
        };
        const pick = () => {
            if (!current()) return;
            const defaultPath = available(DEFAULT_MARKER_FOLDER);
            const folders = plugin.app.vault.getAllFolders()
                .filter(folder => folder.path.startsWith(root + '/'))
                .map(folder => folder.path.slice(root.length + 1))
                .filter(folder => root + '/' + folder !== defaultPath && available(folder))
                .sort((a, b) => a.localeCompare(b));
            const choices = [
                { relative: '', label: t('markers.folderRoot') + ' · ' + root },
                { relative: DEFAULT_MARKER_FOLDER, label: t('markers.folderDefault') + ' · ' + (defaultPath ?? '') } // SAFE: an unavailable default is filtered out below
            ].filter(choice => available(choice.relative));
            choices.push(...folders.map(folder => ({ relative: folder, label: folder })));
            const picker = new MarkerFolderPicker(plugin, choices, folder => { void save(folder); });
            picker.setPlaceholder(t('markers.folderPick', { book: title }));
            picker.open();
        };
        addPathChip(row, plugin.app, path ?? root + '/' + relative, { onClick: pick });
    };
    return refresh;
}
