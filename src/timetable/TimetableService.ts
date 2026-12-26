/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 *
 * Timetable: opening and following the book
 * -----------------------------------------
 * Registers the Bases view and the command, and opens the right `.base` file
 * for the timeline's current scope: the active book's table, or the saga
 * table. The timeline is the master view. A Timetable tab that RT opened
 * follows it when the author switches books; the Timetable never changes
 * which book the timeline shows.
 */

import { Notice, normalizePath, parseYaml, requireApiVersion, stringifyYaml, type TFile, type WorkspaceLeaf } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { getActiveBook, getSagaBooks, getTimelineScope } from '../utils/books';
import { openSettingsTab } from '../utils/obsidianInternals';
import { confirmWithErtModal } from '../modals/ErtConfirmModal';
import { ensureActiveBookFolder } from '../modals/EnsureFirstBookModal';
import { TIMELINE_VIEW_TYPE } from '../view/TimeLineView';
import { designerIsOpen, designerSession, requestDesigner } from './designerSession';
import { resumeCanvas } from './timetableLayout';
import { TimetableView, timetableViewOptions } from './TimetableView';
import { activeTimetable, refreshTimetableViews, timetableInElement } from './timetableRegistry';
import {
    buildBookTimetableContent,
    buildSagaTimetableContent,
    countColumnFill,
    findTimetableViewName,
    limitsToBookFolder,
    isTimetableFileRecord,
    limitsToFolders,
    namesOtherFolder,
    readWholeBase,
    retargetFolderFilter,
    retargetSagaFolderFilter,
    SAGA_TIMETABLE_KEY,
    tableFilePath,
    tableFileStem,
    TIMETABLES_FOLDER,
    TIMETABLE_VIEW_TYPE,
    withRestoredTimetableView,
    type BaseFileContent,
    type ColumnFill,
    type TimetableFileRecord,
} from './timetableFiles';
import { showWriteFailedNotice } from './writeFailedNotice';

const TIMETABLE_ICON = 'table-2';
const BASES_LEAF_TYPE = 'bases';
/** Obsidian's kanban view (the Act and Status boards) arrived in 1.14. */
const KANBAN_MIN_API = '1.14.0';

/** The table the timeline's current scope calls for. */
interface TimetableTarget {
    key: string;
    title: string;
    folders: string[];
    build: () => BaseFileContent;
}

export class TimetableService {
    private registered = false;
    /** Timetable tabs RT opened; these follow the timeline's book. */
    private readonly following = new Set<WorkspaceLeaf>();
    /** Bases the author has said no to adding a Timetable view to: switching books doesn't ask about them again. */
    private readonly declined = new Set<string>();

    constructor(private readonly plugin: RadialTimelinePlugin) { }

    register(): void {
        this.ensureRegistered();
        this.plugin.addCommand({
            id: 'open-timetable',
            name: t('commands.openTimetable'),
            callback: () => { void this.open(); },
        });
        this.plugin.addCommand({
            id: 'restore-timetable-view',
            name: t('commands.restoreTimetableView'),
            checkCallback: (checking: boolean) => {
                const leaf = this.plugin.app.workspace.getMostRecentLeaf();
                const path = leaf ? this.leafFilePath(leaf) : null;
                const file = path ? this.plugin.app.vault.getFileByPath(path) : null;
                if (!file || file.extension !== 'base') return false;
                if (!checking) void this.restoreView(file);
                return true;
            },
        });
        // Defaults reach only new tables; this brings an existing one in line (after a confirm).
        this.plugin.addCommand({
            id: 'reset-timetable-columns',
            name: t('commands.resetTimetableColumns'),
            checkCallback: (checking: boolean) => {
                const table = activeTimetable();
                if (!table?.canResetColumns()) return false;
                if (!checking) table.resetColumns();
                return true;
            },
        });
        // After a restart, a table tab that matches the timeline's scope follows it again.
        this.plugin.app.workspace.onLayoutReady(() => this.adoptOpenTables());
    }

    /**
     * Ask, then add a Timetable view to this Base; everything else in it stays as it is. The tab
     * that shows the Base moves to the new view. `stillFree` is asked again as the file is written:
     * the question can stay open while the file is renamed, or while another book takes it.
     */
    private async restoreView(file: TFile, stillFree: () => boolean = () => true): Promise<'added' | 'declined' | 'failed'> {
        const { path } = file;
        try {
            const before = await this.plugin.app.vault.read(file);
            const restored = withRestoredTimetableView(before, this.plugin.settings, t('ui.timetable.radialViewName'));
            if (!restored) throw new Error(t('ui.timetable.restoreInvalid'));
            const confirmed = await confirmWithErtModal(this.plugin.app, {
                title: t('ui.timetable.restoreView'),
                message: t('ui.timetable.restorePreview', { name: restored.name, file: file.path }),
                confirmText: t('ui.timetable.restoreButton'), cancelText: t('common.cancel'),
                badge: { text: t('ui.timetable.viewName'), icon: TIMETABLE_ICON },
            });
            if (!confirmed) {
                this.declined.add(path);
                return 'declined';
            }
            let changed = false;
            await this.plugin.app.vault.process(file, current => {
                if (current !== before || file.path !== path || !stillFree()) return current;
                changed = true;
                return restored.content;
            });
            if (!changed) { new Notice(t('ui.timetable.restoreChanged'), 8000); return 'failed'; }
            const leaf = this.plugin.app.workspace.getLeavesOfType(BASES_LEAF_TYPE).find(candidate => this.leafFilePath(candidate) === file.path);
            if (leaf) {
                await leaf.setViewState({ type: BASES_LEAF_TYPE, state: { file: file.path, viewName: restored.name }, active: true });
                await this.plugin.app.workspace.revealLeaf(leaf);
            }
            new Notice(t('ui.timetable.restoreSuccess', { name: restored.name }));
            return 'added';
        } catch (error) {
            showWriteFailedNotice(error);
            return 'failed';
        }
    }

    /**
     * A table Radial Timeline opens always has its Radial Timetable view. Bases lets an author delete
     * any saved view, this one included, and the table then opens as a plain spreadsheet with no way
     * back on screen. Opening the Timetable puts the view back, first in the list; the rest of the file
     * stays as it is. Only a file still limited to these books' folders is written to without asking.
     * Returns the name of the view it added.
     */
    private async ensureTimetableView(file: TFile, folders: string[]): Promise<string | null> {
        let added: string | null = null;
        try {
            await this.plugin.app.vault.process(file, current => {
                added = null;
                let parsed: unknown;
                try {
                    parsed = parseYaml(current);
                } catch {
                    return current; // SAFE: a hand-edited file that no longer parses is left alone and opens on its first view
                }
                if (findTimetableViewName(parsed) || !limitsToFolders(parsed, folders)) return current;
                const restored = withRestoredTimetableView(current, this.plugin.settings, t('ui.timetable.radialViewName'));
                if (!restored) return current;
                added = restored.name;
                return restored.content;
            });
        } catch (error) {
            showWriteFailedNotice(error);
            return null;
        }
        if (added) new Notice(t('ui.timetable.restoreSuccess', { name: added }));
        return added;
    }

    /** Register the Bases view. False while the Bases core plugin is off. */
    private ensureRegistered(): boolean {
        if (this.registered) return true;
        this.registered = this.plugin.registerBasesView(TIMETABLE_VIEW_TYPE, {
            name: t('ui.timetable.radialViewName'),
            icon: TIMETABLE_ICON,
            factory: (controller, containerEl) => new TimetableView(controller, containerEl, this.plugin),
            options: timetableViewOptions,
        });
        return this.registered;
    }

    /** The title bar button and the command: open (or focus) the Timetable for the timeline's scope. */
    async open(destination: 'resume' | 'manuscript' = 'resume'): Promise<void> {
        if (!this.ensureRegistered()) {
            new Notice(t('ui.timetable.basesDisabled'), 8000);
            return;
        }
        const book = getActiveBook(this.plugin.settings);
        if (getTimelineScope(this.plugin.settings) === 'book' && !book?.sourceFolder.trim()) {
            if (!await ensureActiveBookFolder(this.plugin)) return;
        }
        const target = this.resolveTarget();
        if (!target) return;
        const file = await this.ensureFile(target);
        if (!file) return;
        if (destination === 'resume' && await resumeCanvas(this.plugin.app, file.path)) return;
        await this.show(file, target.folders);
    }

    /** An explicit destination independent of the ordinary Timetable and Canvas resume preference. */
    async openDesigner(bookId?: string, selection?: string): Promise<boolean> {
        if (!this.ensureRegistered()) {
            new Notice(t('ui.timetable.basesDisabled'), 8000);
            return false;
        }
        const { workspace } = this.plugin.app;
        if (!bookId) {
            const leaves = workspace.getLeavesOfType(BASES_LEAF_TYPE);
            const open = leaves.filter(leaf => designerIsOpen(leaf) && timetableInElement(leaf.view.containerEl));
            const existing = open.find(leaf => leaf === workspace.getMostRecentLeaf()) || open[0];
            if (existing) {
                await workspace.revealLeaf(existing);
                workspace.setActiveLeaf(existing, { focus:true });
                return true;
            }
            const book = getActiveBook(this.plugin.settings);
            bookId = book?.sourceFolder.trim() ? book.id : (await ensureActiveBookFolder(this.plugin))?.id;
            if (!bookId) return false;
        }
        const target = this.resolveTarget({ bookId });
        if (!target) return false;
        if (!getSagaBooks(this.plugin.settings).some(book => book.id === bookId)) {
            new Notice(t('designer.excluded'));
            return false;
        }
        const file = await this.ensureFile(target, Boolean(selection));
        if (!file) return false;
        await this.ensureTimetableView(file, target.folders);
        const viewName = await this.viewNameOrAsk(file);
        if (!viewName) {
            new Notice(t('ui.timetable.restoreInvalid'));
            return false;
        }
        await this.plugin.setActiveBookId(bookId);
        const existing = workspace.getLeavesOfType(BASES_LEAF_TYPE).find(leaf => this.leafFilePath(leaf) === file.path);
        const leaf = existing || workspace.getLeaf('tab');
        requestDesigner(leaf,file.path,selection);
        if (!existing || !timetableInElement(leaf.view.containerEl)) {
            await leaf.setViewState({ type:BASES_LEAF_TYPE, state:{ file:file.path, viewName }, active:true });
        }
        this.following.add(leaf);
        await workspace.revealLeaf(leaf);
        workspace.setActiveLeaf(leaf, { focus:true });
        timetableInElement(leaf.view.containerEl)?.refresh();
        return true;
    }

    /** Select a book from a Timetable and keep that pane following the timeline. */
    async selectBook(bookId: string, fromEl: HTMLElement, layout: 'table' | 'panels' | 'outline', sourceBookId?: string): Promise<void> {
        const leaf = this.plugin.app.workspace.getLeavesOfType(BASES_LEAF_TYPE).find(candidate => candidate.view.containerEl.contains(fromEl));
        const target = this.resolveTarget({ bookId });
        if (!leaf || !target) return;
        const file = await this.ensureFile(target);
        if (!file) return;
        // Keep a directly opened book-specific table (and its references) reachable
        // when returning, without replacing an already registered timetable.
        const source = this.plugin.settings.books?.find(book => book.id === sourceBookId);
        const sourcePath = this.leafFilePath(leaf);
        if (source && sourcePath && !this.recordFor(source.id) && !this.heldByAnother(sourcePath, source.id)
            && this.plugin.app.vault.getFileByPath(sourcePath)) {
            await this.remember(source.id, { path: sourcePath, folders: [source.sourceFolder] });
        }
        // Book Designer opens a book in Outline without saving it (requestDesigner). That Outline goes with the pane to
        // the next book the same way; saving it would change how the next book's Timetable opens from then on.
        const session = designerSession(leaf);
        const temporaryOutline = !!session.outlinePath && session.outlinePath === sourcePath;
        this.following.add(leaf);
        const alreadyActive = this.plugin.settings.activeBookId === bookId && getTimelineScope(this.plugin.settings) === 'book';
        await this.plugin.setActiveBookId(bookId);
        if (alreadyActive) await this.followTimeline();
        // A question may have been open meanwhile: the timeline can be on another book by now, or the file renamed.
        const current = (): boolean => this.plugin.settings.activeBookId === bookId && file.path.endsWith('.base');
        if (!current()) return;
        if (this.leafFilePath(leaf) !== file.path) {
            await this.ensureTimetableView(file, target.folders);
            const viewName = await this.viewNameOrAsk(file, true);
            if (!current()) return;
            await leaf.setViewState({ type: BASES_LEAF_TYPE, state: { file: file.path, viewName }, active: true });
            this.following.add(leaf);
        }
        if (temporaryOutline) {
            session.outlinePath = file.path;
            timetableInElement(leaf.view.containerEl)?.refresh();
            return;
        }
        timetableInElement(leaf.view.containerEl)?.setLayout(layout);
    }

    /** Called when the timeline switches books or scope: re-target the tabs that follow it. */
    async followTimeline(): Promise<void> {
        refreshTimetableViews();
        const leaves = this.liveFollowingLeaves();
        if (leaves.length === 0) return;
        const target = this.resolveTarget({ quiet: true });
        if (!target) return;
        const file = await this.ensureFile(target);
        if (!file) return;
        const moving = leaves.filter(leaf => this.leafFilePath(leaf) !== file.path);
        if (moving.length === 0) return;
        await this.ensureTimetableView(file, target.folders);
        const viewName = await this.viewNameOrAsk(file, true);
        // The timeline may have moved on to another book, or the file been renamed, while a question was open.
        if (this.resolveTarget({ quiet: true })?.key !== target.key || !file.path.endsWith('.base')) return;
        for (const leaf of moving) {
            await leaf.setViewState({ type: BASES_LEAF_TYPE, state: { file: file.path, viewName }, active: false });
        }
    }

    private resolveTarget(options: { quiet?: boolean; bookId?: string } = {}): TimetableTarget | null {
        const { settings } = this.plugin;
        const names = {
            timetable: t('ui.timetable.radialViewName'),
            table: t('ui.timetable.spreadsheetViewName'),
            notOnTimeline: t('ui.timetable.viewNotOnTimeline'),
            actBoard: t('ui.timetable.viewActBoard'),
            statusBoard: t('ui.timetable.viewStatusBoard'),
        };
        if (!options.bookId && getTimelineScope(settings) === 'saga') {
            const books = getSagaBooks(settings);
            return {
                key: SAGA_TIMETABLE_KEY,
                title: t('ui.timetable.sagaTitle'),
                folders: books.map(book => book.sourceFolder),
                build: () => buildSagaTimetableContent(books, settings, names, this.columnFill(books.map(book => book.sourceFolder))),
            };
        }
        const book = options.bookId ? settings.books?.find(candidate => candidate.id === options.bookId) : getActiveBook(settings);
        if (!book || !book.sourceFolder.trim()) {
            // No fallback to a vault-wide table: say why, and open Book Manager.
            if (!options.quiet) {
                new Notice(t('ui.timetable.noSourceFolder', { book: book?.title ?? t('ui.timetable.thisBook') }), 8000);
                this.plugin.settingsTab?.setActiveTab('core');
                openSettingsTab(this.plugin.app);
            }
            return null;
        }
        return {
            key: book.id,
            title: book.title,
            folders: [book.sourceFolder],
            build: () => buildBookTimetableContent(book, settings, names, requireApiVersion(KANBAN_MIN_API), this.columnFill([book.sourceFolder])),
        };
    }

    /** How many of the scenes in these folders fill each property, so a new table can leave out the mostly empty ones. */
    private columnFill(folders: string[]): ColumnFill {
        const { app, settings } = this.plugin;
        const roots = folders.map(folder => `${normalizePath(folder)}/`);
        const frontmatters = app.vault.getMarkdownFiles()
            .filter(file => roots.some(root => file.path.startsWith(root)))
            .map(file => app.metadataCache.getFileCache(file)?.frontmatter);
        return countColumnFill(frontmatters, settings);
    }

    /** The table saved for a book or the saga. Only a Base is ever a table, so a damaged record counts as none. */
    private recordFor(key: string): TimetableFileRecord | undefined {
        const record: unknown = this.plugin.settings.timetableFiles?.[key];
        return isTimetableFileRecord(record) ? record : undefined;
    }

    /** True when another book, or the saga, has this file as its table. */
    private heldByAnother(path: string, key: string): boolean {
        return Object.entries(this.plugin.settings.timetableFiles ?? {}).some(([other, record]) => other !== key && isTimetableFileRecord(record) && record.path === path);
    }

    /** A file saved as the table of more than one book belongs to the one whose folder it lists. */
    private async isOwnTable(file: TFile, target: TimetableTarget): Promise<boolean> {
        if (!this.heldByAnother(file.path, target.key)) return true;
        try {
            return limitsToFolders(parseYaml(await this.plugin.app.vault.cachedRead(file)), target.folders);
        } catch {
            return false; // SAFE: a shared file that can't be read is never taken for this book's
        }
    }

    /** The table file for a target: found, kept pointed at the book's folder, or created after a confirm. */
    private async ensureFile(target: TimetableTarget, builderConsent = false): Promise<TFile | null> {
        const { app } = this.plugin;
        let record = this.recordFor(target.key);
        const existing = record ? app.vault.getFileByPath(record.path) : null;
        if (record && existing) {
            if (await this.isOwnTable(existing, target)) {
                await this.followFolders(existing, record, target);
                return existing;
            }
            record = undefined;
        }

        // A portable vault can contain its table without this installation's
        // private association. Adopt only the expected file for this book, with
        // its folder filter and a Timetable view. Without the view it may be a
        // Base the author made: ask before adding one. No other book's table counts.
        if (!record && target.folders.length === 1 && target.key !== SAGA_TIMETABLE_KEY) {
            const candidate = app.vault.getFileByPath(tableFilePath(tableFileStem(target.title)));
            const free = (): boolean => candidate !== null && candidate.path.endsWith('.base') && !this.heldByAnother(candidate.path, target.key);
            if (candidate && free()) {
                let matches = false;
                let hasView = false;
                try {
                    const parsed: unknown = parseYaml(await app.vault.cachedRead(candidate));
                    matches = limitsToBookFolder(parsed, target.folders[0]);
                    hasView = findTimetableViewName(parsed) !== null;
                } catch (error) {
                    console.error('[Timetable] Could not inspect existing table:', error);
                    new Notice(t('ui.timetable.existingReadFailed', { path: candidate.path }), 8000);
                    return null;
                }
                if (matches && !hasView && !this.declined.has(candidate.path)) {
                    const answer = await this.restoreView(candidate, free);
                    if (answer !== 'added') return null; // a no ends it: no second question about a new file
                    hasView = true;
                }
                if (matches && hasView && free()) {
                    await this.remember(target.key, { path: candidate.path, folders: target.folders });
                    return candidate;
                }
            }
        }

        const requested = tableFilePath(tableFileStem(target.title));
        const path = this.availablePath(requested);
        // Continue explicitly offers to create this book's table. Still confirm a replacement or a collision.
        const confirmed = (builderConsent && !record && path === requested) || await confirmWithErtModal(app, {
            title: t('ui.timetable.createTitle', { book: target.title }),
            message: t('ui.timetable.createMessage', { path }),
            confirmText: t('ui.timetable.createButton'),
            cancelText: t('common.cancel'),
            badge: { text: t('ui.timetable.viewName'), icon: TIMETABLE_ICON },
        });
        if (!confirmed) return null;

        try {
            await this.ensureFolder(TIMETABLES_FOLDER);
            const file = await app.vault.create(path, stringifyYaml(target.build()));
            await this.remember(target.key, { path: file.path, folders: target.folders });
            return file;
        } catch (error) {
            console.error('[Timetable] Could not write the table file:', error);
            showWriteFailedNotice(error);
            return null;
        }
    }

    /**
     * Keep the table's folder filter on the book's folder when the book has
     * moved, or on the saga's books when the saga changes. Only the filter RT
     * wrote changes; if the author edited it, the file is left alone. A file
     * that isn't a whole table just now is left alone too. The old folders stay
     * on record until the filter has followed or shows a folder the author
     * chose, so a file repaired or synced later still gets the move.
     */
    private async followFolders(file: TFile, record: TimetableFileRecord, target: TimetableTarget): Promise<void> {
        if (record.folders.join('\n') === target.folders.join('\n')) return;
        let settled = false;
        await this.plugin.app.vault.process(file, content => {
            settled = false;
            const parsed = readWholeBase(content);
            if (!parsed) return content;
            let next: string | null = null;
            if (target.key === SAGA_TIMETABLE_KEY) {
                const saga = retargetSagaFolderFilter(parsed, record.folders, target.folders);
                next = saga && stringifyYaml(saga);
            } else if (record.folders.length === 1) {
                next = retargetFolderFilter(content, record.folders[0], target.folders[0]);
            }
            settled = next !== null || limitsToFolders(parsed, target.folders) || namesOtherFolder(parsed, record.folders);
            return next ?? content;
        });
        if (!settled) return;
        await this.remember(target.key, { path: file.path, folders: target.folders });
    }

    private async remember(key: string, record: TimetableFileRecord): Promise<void> {
        const { settings } = this.plugin;
        settings.timetableFiles = { ...(settings.timetableFiles ?? {}), [key]: record };
        await this.plugin.saveSettings();
    }

    private availablePath(path: string): string {
        const { vault } = this.plugin.app;
        if (!vault.getAbstractFileByPath(path)) return path;
        const stem = path.replace(/\.base$/, '');
        let counter = 2;
        while (vault.getAbstractFileByPath(`${stem} ${counter}.base`)) counter += 1;
        return `${stem} ${counter}.base`;
    }

    private async ensureFolder(folder: string): Promise<void> {
        const { vault } = this.plugin.app;
        let current = '';
        for (const segment of normalizePath(folder).split('/')) {
            current = current ? `${current}/${segment}` : segment;
            if (!vault.getAbstractFileByPath(current)) await vault.createFolder(current);
        }
    }

    private async timetableViewName(file: TFile): Promise<string | undefined> {
        try {
            return findTimetableViewName(parseYaml(await this.plugin.app.vault.cachedRead(file))) ?? undefined;
        } catch {
            return undefined; // SAFE: a hand-edited file that no longer parses opens on its first view
        }
    }

    /**
     * The table's Timetable view. One that has none, and whose filters the author has changed, is
     * written to only after they say yes. A switch of books (`once`) doesn't repeat a question they said no to.
     */
    private async viewNameOrAsk(file: TFile, once = false): Promise<string | undefined> {
        const name = await this.timetableViewName(file);
        if (name || (once && this.declined.has(file.path))) return name;
        try {
            if (!withRestoredTimetableView(await this.plugin.app.vault.cachedRead(file), this.plugin.settings, t('ui.timetable.radialViewName'))) return undefined;
        } catch {
            return undefined; // SAFE: a file that can't be read just now opens on its first view
        }
        return await this.restoreView(file) === 'added' ? this.timetableViewName(file) : undefined;
    }

    /** Focus the table if it's open; otherwise open it beside the timeline. */
    private async show(file: TFile, folders: string[]): Promise<void> {
        const { workspace } = this.plugin.app;
        const restored = await this.ensureTimetableView(file, folders);
        const viewName = await this.viewNameOrAsk(file);
        if (!file.path.endsWith('.base')) return; // renamed while the question was open
        const open = workspace.getLeavesOfType(BASES_LEAF_TYPE).find(leaf => this.leafFilePath(leaf) === file.path);
        if (open) {
            this.following.add(open);
            // The open tab is on another saved view (the spreadsheet): bring it to the view just put back.
            if (restored) await open.setViewState({ type: BASES_LEAF_TYPE, state: { file: file.path, viewName: restored }, active: true });
            await workspace.revealLeaf(open);
            workspace.setActiveLeaf(open, { focus: true });
            return;
        }
        // Re-use a following tab that shows another table rather than opening a second one.
        const reuse = this.liveFollowingLeaves()[0];
        const timeline = workspace.getLeavesOfType(TIMELINE_VIEW_TYPE).find(leaf => leaf.getRoot() === workspace.rootSplit);
        const leaf = reuse ?? (timeline ? workspace.createLeafBySplit(timeline, 'vertical') : workspace.getLeaf('tab'));
        await leaf.setViewState({ type: BASES_LEAF_TYPE, state: { file: file.path, viewName }, active: true });
        this.following.add(leaf);
        await workspace.revealLeaf(leaf);
    }

    /** The file a bases tab shows, read from its state so deferred (not yet shown) tabs count too. */
    private leafFilePath(leaf: WorkspaceLeaf): string | null {
        const state = leaf.getViewState();
        if (state.type !== BASES_LEAF_TYPE) return null;
        const file = (state.state as { file?: unknown } | undefined)?.file;
        return typeof file === 'string' ? file : null;
    }

    private liveFollowingLeaves(): WorkspaceLeaf[] {
        const open = new Set(this.plugin.app.workspace.getLeavesOfType(BASES_LEAF_TYPE));
        const tablePaths = new Set(Object.values(this.plugin.settings.timetableFiles ?? {}).filter(isTimetableFileRecord).map(record => record.path));
        for (const leaf of [...this.following]) {
            const path = this.leafFilePath(leaf);
            // A tab the author closed, or pointed at some other base, stops following.
            if (!open.has(leaf) || !path || !tablePaths.has(path)) this.following.delete(leaf);
        }
        return [...this.following];
    }

    /** Tables already open for the timeline's current scope follow it, as they did before the restart. */
    private adoptOpenTables(): void {
        const { settings } = this.plugin;
        const key = getTimelineScope(settings) === 'saga' ? SAGA_TIMETABLE_KEY : getActiveBook(settings)?.id;
        const path = key ? settings.timetableFiles?.[key]?.path : undefined;
        if (!path) return;
        for (const leaf of this.plugin.app.workspace.getLeavesOfType(BASES_LEAF_TYPE)) {
            if (this.leafFilePath(leaf) === path) this.following.add(leaf);
        }
    }
}
