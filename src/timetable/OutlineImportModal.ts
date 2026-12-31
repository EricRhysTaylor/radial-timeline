import { App, DropdownComponent, Notice, TFile, stringifyYaml } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { BookProfile } from '../types';
import { t, tCount } from '../i18n';
import { ErtModal } from '../ui/ErtModal';
import { getConfiguredActCount } from '../utils/acts';
import { getBookIdForPath } from '../utils/books';
import { safeTitle } from '../utils/noteTitle';
import { setAccessibleLabel } from '../utils/domTooltip';
import { authorKeyFor } from './timetableFiles';
import { planCanvasSketchAppend } from './canvasSketchOrdering';
import { bookPlacementItems } from './canvasBookCards';
import type { SketchPlacement } from './sketchPlacementFields';
import { parseOutlineHeadings, preserveOutlineEdits, type OutlineImportEntry } from './outlineImport';

/** Preview a Markdown outline and create independent, source-linked sketches. */
export class OutlineImportModal extends ErtModal {
    private sketchLevel = 2;
    private actLevel: number | null = null;
    private entries: OutlineImportEntry[] = [];
    private selected = new Set<string>();
    private busy = false;

    constructor(app: App, private readonly plugin: RadialTimelinePlugin, private readonly book: BookProfile, private readonly source: TFile, private readonly snapshot: string) {
        super(app);
        const count = getConfiguredActCount(plugin.settings, book.id);
        const levels = [1, 2, 3, 4, 5, 6].map(level => ({ level, entries: parseOutlineHeadings(snapshot, level, null, count) }));
        this.sketchLevel = levels.reduce((best, level) => level.entries.length > best.entries.length ? level : best).level;
        if (this.sketchLevel > 1 && parseOutlineHeadings(snapshot, this.sketchLevel, this.sketchLevel - 1, count).some(entry => entry.act !== null)) this.actLevel = this.sketchLevel - 1;
    }

    onOpen(): void {
        this.applyShell({ size: 'lg' });
        this.mountHeader({
            badge: { text: t('ui.timetable.outlineImportBadge') },
            title: t('ui.timetable.outlineImportTitle'),
            subtitle: t('ui.timetable.outlineImportSubtitle', { source: this.source.basename, book: this.book.title }),
        });
        const controls = this.contentEl.createDiv({ cls: 'ert-outline-import-controls' });
        const headingLabel = controls.createEl('label', { cls: 'ert-control', text: t('ui.timetable.outlineImportSketchLevel') });
        const heading = new DropdownComponent(headingLabel);
        for (let level = 1; level <= 6; level++) {
            const count = parseOutlineHeadings(this.snapshot, level, null, getConfiguredActCount(this.plugin.settings, this.book.id)).length;
            heading.addOption(String(level), t('ui.timetable.outlineImportHeadingCount', { level, count }));
        }
        heading.setValue(String(this.sketchLevel));
        const actLabel = controls.createEl('label', { cls: 'ert-control', text: t('ui.timetable.outlineImportActLevel') });
        const acts = new DropdownComponent(actLabel);
        acts.addOption('', t('ui.timetable.outlineImportNoActHeadings'));
        for (let level = 1; level <= 6; level++) acts.addOption(String(level), t('ui.timetable.outlineImportActHeading', { level }));
        acts.setValue(this.actLevel ? String(this.actLevel) : '');
        this.contentEl.createDiv({ cls: 'ert-outline-import-hint', text: t('ui.timetable.outlineImportActHint') });
        const existing = this.app.vault.getMarkdownFiles().some(file => {
            const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
            return getBookIdForPath(this.plugin.settings.books, file.path) === this.book.id
                && typeof fm?.Source === 'string' && fm.Source === `[[${this.source.path.replace(/\.md$/i, '')}]]`;
        });
        if (existing) this.contentEl.createDiv({ cls: 'ert-outline-import-hint', text: t('ui.timetable.outlineImportExisting') });
        const selectionTools = this.contentEl.createDiv({ cls: 'ert-outline-import-selection' });
        const selectAll = selectionTools.createEl('button', { text: t('ui.timetable.outlineImportSelectAll') });
        const selectNone = selectionTools.createEl('button', { text: t('ui.timetable.colorKey.clear') });
        const selectionCount = selectionTools.createSpan({ cls: 'ert-outline-import-hint' });
        const list = this.contentEl.createDiv({ cls: 'ert-stack ert-outline-import-list' });
        const actions = this.mountActions();
        const cancel = actions.createEl('button', { text: t('common.cancel') });
        const create = actions.createEl('button', { text: t('ui.canvasSketch.create'), cls: 'ert-outline-import-submit mod-cta' });
        cancel.addEventListener('click', () => this.close());
        const render = () => {
            list.empty();
            if (!this.entries.length) list.createDiv({ cls: 'ert-outline-import-hint', text: t('ui.timetable.outlineImportEmpty') });
            for (const [index, entry] of this.entries.entries()) {
                const row = list.createDiv({ cls: 'ert-outline-import-row' });
                const check = row.createEl('input', { type: 'checkbox' });
                setAccessibleLabel(check, t('ui.timetable.outlineImportInclude', { title: entry.title }));
                check.checked = this.selected.has(entry.id);
                const details = row.createDiv({ cls: 'ert-outline-import-details' });
                const title = details.createEl('input', { type: 'text', value: entry.title });
                setAccessibleLabel(title, t('ui.timetable.outlineImportEntryTitle', { number: index + 1 }));
                title.addEventListener('input', () => { entry.title = title.value; });
                if (entry.body) {
                    if (/^\s*>\s*\[!/m.test(entry.body)) details.createDiv({ cls: 'ert-outline-import-hint', text: t('ui.timetable.outlineImportCallout') });
                    details.createDiv({ cls: 'ert-outline-import-preview', text: entry.body.slice(0, 220) });
                    const full = details.createEl('details', { cls: 'ert-outline-import-full' });
                    full.createEl('summary', { text: t('ui.timetable.outlineImportReviewFull') });
                    const editor = full.createEl('textarea', { cls: 'ert-outline-import-editor', attr: { rows: '6' } });
                    setAccessibleLabel(editor, t('ui.timetable.outlineImportEntryText', { title: entry.title }));
                    editor.value = entry.body;
                    editor.addEventListener('input', () => { entry.body = editor.value; });
                }
                const act = new DropdownComponent(row);
                act.addOption('', t('ui.timetable.outlineImportUnassigned'));
                for (let n = 1; n <= getConfiguredActCount(this.plugin.settings, this.book.id); n++) act.addOption(String(n), t('ui.canvasSketch.actNumber', { act: n }));
                act.setValue(entry.act === null ? '' : String(entry.act)).onChange(value => { entry.act = value ? Number(value) : null; });
                check.addEventListener('change', () => { if (check.checked) this.selected.add(entry.id); else this.selected.delete(entry.id); updateSelection(); });
            }
            updateSelection();
        };
        const updateSelection = () => {
            selectionCount.setText(t('ui.timetable.outlineImportSelected', { selected: this.selected.size, total: this.entries.length }));
            create.disabled = this.selected.size === 0;
        };
        const reparse = (preserve = false) => {
            const entries = parseOutlineHeadings(this.snapshot, this.sketchLevel, this.actLevel, getConfiguredActCount(this.plugin.settings, this.book.id));
            this.entries = preserve ? preserveOutlineEdits(entries, this.entries) : entries;
            if (!preserve) this.selected = new Set(this.entries.map(entry => entry.id));
            render();
        };
        selectAll.addEventListener('click', () => { this.selected = new Set(this.entries.map(entry => entry.id)); render(); });
        selectNone.addEventListener('click', () => { this.selected.clear(); render(); });
        heading.onChange(value => { this.sketchLevel = Number(value); reparse(); });
        acts.onChange(value => { this.actLevel = value ? Number(value) : null; reparse(true); });
        reparse();
        create.addEventListener('click', () => {
            if (this.busy || !this.selected.size) return;
            this.busy = true; create.disabled = true; cancel.disabled = true;
            void this.convert().then(success => { if (success) this.close(); }).finally(() => { this.busy = false; create.disabled = this.selected.size === 0; cancel.disabled = false; });
        });
    }

    private async convert(): Promise<boolean> {
        const chosen = this.entries.filter(entry => this.selected.has(entry.id));
        const folder = this.book.sourceFolder.trim().replace(/\/$/, '');
        if (!folder || !this.app.vault.getFolderByPath(folder)) { new Notice(t('ui.timetable.outlineImportNoFolder'), 8000); return false; }
        try {
            if (this.app.vault.getAbstractFileByPath(this.source.path) !== this.source || await this.app.vault.read(this.source) !== this.snapshot) {
                new Notice(t('ui.timetable.outlineImportSourceChanged'), 8000); return false;
            }
        } catch (error) {
            new Notice(t('ui.timetable.outlineSourceReadFailed', { message: error instanceof Error ? error.message : String(error) }), 8000); return false;
        }
        const items = bookPlacementItems(this.plugin, this.book.id);
        const ranks = new Map<number | null, number[]>();
        try {
            for (const act of new Set(chosen.map(entry => entry.act))) {
                const placement = planCanvasSketchAppend(items, act, null, chosen.filter(entry => entry.act === act).length);
                if (placement.missing.length) throw new Error(t('ui.timetable.outlineImportMissingOrder'));
                ranks.set(act, placement.ranks);
            }
        } catch (error) { new Notice(error instanceof Error ? error.message : String(error), 10000); return false; }
        let created = 0;
        const placements: Array<[string, SketchPlacement]> = [];
        try {
            try {
                for (const entry of chosen) {
                    const title = safeTitle(entry.title).slice(0, 100) || t('ui.timetable.newSketchName');
                    let path = `${folder}/${title}.md`;
                    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = `${folder}/${title} ${n}.md`;
                    const fm: Record<string, unknown> = { [authorKeyFor('Class', this.plugin.settings)]: 'Sketch', Source: `[[${this.source.path.replace(/\.md$/i, '')}]]` };
                    if (entry.act !== null) fm[authorKeyFor('Act', this.plugin.settings)] = entry.act;
                    const order = ranks.get(entry.act)?.shift();
                    await this.app.vault.create(path, `---\n${stringifyYaml(fm)}---\n\n${entry.body}${entry.body ? '\n' : ''}`);
                    created++;
                    if (order !== undefined) placements.push([path, { order }]);
                }
            } finally {
                // Every sketch that was made keeps its place, even when a later one failed.
                if (placements.length) await this.plugin.sketchPlacements.set(placements);
            }
            new Notice(t('ui.timetable.outlineImportDone', { sketches: tCount('sketch', created), source: this.source.basename }), 6000);
            return true;
        } catch (error) {
            new Notice(t('ui.timetable.outlineImportStopped', { sketches: tCount('sketch', created), message: error instanceof Error ? error.message : String(error) }), 12000);
            return created > 0;
        }
    }
}
