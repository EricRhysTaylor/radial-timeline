import { openSetup } from '../ui/modalSetup';
import { setTooltip, setAccessibleLabel } from '../utils/domTooltip';
import { App, Modal, Scope, Setting, Notice, type TFile, normalizePath, ButtonComponent, ToggleComponent, TextComponent, setIcon } from 'obsidian';
import { t, tCount } from '../i18n';
import type RadialTimelinePlugin from '../main';
import { beatActsForSystem, buildBeatDecimalPrefixes, buildPlotSystemFromLoadedTab, createBeatNotesFromSet } from '../utils/beatsTemplates';
import { isReservedSubplotName } from '../services/SubplotCreation';
import { generateSceneContent, SceneCreationData } from '../utils/sceneGenerator';
import { getTemplateParts } from '../utils/yamlTemplateNormalize';
import { bookChapterContext, resolveChapters } from '../utils/timelineChapters';
import { safeTitle } from '../utils/noteTitle';
import { isStoryBeat, compareManuscriptTitles } from '../utils/sceneHelpers';
import { parseDuration } from '../utils/date';
import { getPlotSystem } from '../utils/beatsSystems';
import type { BookDesignerTemplate } from '../types/settings';
import { ensureSceneTemplateFrontmatter } from '../utils/sceneIds';
import { resolveBeatModelForBook } from '../utils/beatSystemState';
import { getActiveBook, getActiveBookSourceFolder, getBookIdForPath, isBookIncludedInSaga } from '../utils/books';
import { ensureActiveBookFolder } from './EnsureFirstBookModal';
import {
    NONLINEAR_DEMO_ACT_COUNT,
    NONLINEAR_DEMO_DEFAULT_START_DATE,
    buildNonlinearDemoProjectPlan,
    isValidIsoDateOnly,
} from '../utils/bookDesignerDemoProject';
import { getBookMainPlotName } from '../utils/mainPlot';
import { createModalBar } from '../ui/modalBar';

import { mountBuilderTitles } from './sceneBuilderTitles';
import { drawBuilderWheel, plotColor } from './sceneBuilderWheel';
import { activeStarts, evenStarts, groupChapters, resizeStarts, layoutDraft, planEntries, regroupedScene, renderEntry, type BuilderChapter, type BuilderDraft, type BuilderEntry } from './sceneBuilderPlan';
import { normalizeFrontmatterKeys, getActiveFrontmatterMappings } from '../utils/frontmatter';

class SaveTemplateModal extends Modal {
    private nameInput!: TextComponent;
    private onSave: (name: string) => void;
    private defaultName: string;

    constructor(app: App, onSave: (name: string) => void, defaultName: string) {
        super(app);
        this.onSave = onSave;
        this.defaultName = defaultName;
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--md');
        }

        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-template-dialog');

        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('bookDesigner.saveTemplate.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('bookDesigner.saveTemplate.title') });
        contentEl.createDiv({ cls: 'ert-modal-subtitle', text: t('bookDesigner.saveTemplate.subtitle') });

        const form = contentEl.createDiv({ cls: 'ert-template-dialog-panel' });
        const nameSetting = new Setting(form)
            .setName(t('bookDesigner.saveTemplate.nameField.name'))
            .setDesc(t('bookDesigner.saveTemplate.nameField.desc'))
            .addText(text => {
                this.nameInput = text;
                text.inputEl.addClass('ert-input--lg');
                text.setPlaceholder(t('bookDesigner.saveTemplate.nameField.placeholder'));
                text.setValue(this.defaultName);
                text.inputEl.addEventListener('keydown', (evt) => {
                    if (evt.key === 'Enter') {
                        evt.preventDefault();
                        this.handleSave();
                    }
                });
            });
        nameSetting.settingEl.addClass('ert-template-dialog-setting');

        form.createDiv({ cls: 'ert-template-dialog-note', text: t('sceneBuilder.layoutHint') });

        const footer = contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(footer)
            .setButtonText(t('bookDesigner.buttons.cancel'))
            .onClick(() => this.close());

        new ButtonComponent(footer)
            .setButtonText(t('bookDesigner.buttons.save'))
            .setCta()
            .onClick(() => this.handleSave());

        footer.querySelectorAll('button').forEach(btn => {
            btn.classList.add('ert-cursor-pointer');
        });
    }

    private handleSave(): void {
        const name = this.nameInput.getValue().trim();
        if (!name) {
            new Notice(t('bookDesigner.saveTemplate.nameRequired'));
            return;
        }
        this.onSave(name);
        this.close();
    }
}

class DeleteTemplateModal extends Modal {
    private onConfirm: () => void;
    private templateName: string;

    constructor(app: App, templateName: string, onConfirm: () => void) {
        super(app);
        this.templateName = templateName;
        this.onConfirm = onConfirm;
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--sm');
        }

        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-template-dialog');

        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('bookDesigner.saveTemplate.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('bookDesigner.deleteTemplate.title') });
        contentEl.createDiv({ cls: 'ert-modal-subtitle', text: t('bookDesigner.deleteTemplate.subtitle', { name: this.templateName }) });

        const footer = contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(footer)
            .setButtonText(t('bookDesigner.buttons.cancel'))
            .onClick(() => this.close());

        new ButtonComponent(footer)
            .setButtonText(t('bookDesigner.buttons.delete'))
            .setDestructive()
            .onClick(() => {
                this.onConfirm();
                this.close();
            });

        footer.querySelectorAll('button').forEach(btn => {
            btn.classList.add('ert-cursor-pointer');
        });
    }
}

class GenerateDemoProjectModal extends Modal {
    private startDateInput!: TextComponent;
    private readonly onGenerate: (startDate: string) => void;

    constructor(app: App, onGenerate: (startDate: string) => void) {
        super(app);
        this.onGenerate = onGenerate;
    }

    onOpen(): void {
        const { contentEl, modalEl, titleEl } = this;
        contentEl.empty();
        titleEl.setText('');

        if (modalEl) {
            modalEl.classList.add('ert-ui', 'ert-scope--modal', 'ert-modal-shell', 'ert-modal-shell--md');
        }

        contentEl.addClass('ert-modal-container', 'ert-stack', 'ert-template-dialog');

        const header = createModalBar(contentEl, 'ert-modal-header');
        header.createSpan({ cls: 'ert-modal-badge', text: t('bookDesigner.demoProject.badge') });
        header.createDiv({ cls: 'ert-modal-title', text: t('bookDesigner.demoProject.title') });
        contentEl.createDiv({
            cls: 'ert-modal-subtitle',
            text: t('bookDesigner.demoProject.subtitle')
        });

        const form = contentEl.createDiv({ cls: 'ert-template-dialog-panel' });
        const dateSetting = new Setting(form)
            .setName(t('bookDesigner.demoProject.startDate.name'))
            .setDesc(t('bookDesigner.demoProject.startDate.desc'))
            .addText(text => {
                this.startDateInput = text;
                text.setPlaceholder(NONLINEAR_DEMO_DEFAULT_START_DATE);
                text.setValue(NONLINEAR_DEMO_DEFAULT_START_DATE);
                text.inputEl.addEventListener('keydown', (evt) => {
                    if (evt.key === 'Enter') {
                        evt.preventDefault();
                        this.handleGenerate();
                    }
                });
            });
        dateSetting.settingEl.addClass('ert-template-dialog-setting');

        form.createDiv({
            cls: 'ert-template-dialog-note',
            text: t('bookDesigner.demoProject.note')
        });

        const footer = contentEl.createDiv({ cls: 'ert-modal-actions' });
        new ButtonComponent(footer)
            .setButtonText(t('bookDesigner.buttons.cancel'))
            .onClick(() => this.close());

        new ButtonComponent(footer)
            .setButtonText(t('bookDesigner.demoProject.generate'))
            .setCta()
            .onClick(() => this.handleGenerate());

        footer.querySelectorAll('button').forEach(btn => {
            btn.classList.add('ert-cursor-pointer');
        });
    }

    private handleGenerate(): void {
        const raw = this.startDateInput.getValue().trim() || NONLINEAR_DEMO_DEFAULT_START_DATE;
        if (!isValidIsoDateOnly(raw)) {
            new Notice(t('bookDesigner.demoProject.invalidDate'));
            return;
        }
        this.onGenerate(raw);
        this.close();
    }
}

const copy = (key: string, values?: Record<string, string | number>) => t('sceneBuilder.' + key, values);
const presets = ['novel','short','pair','blank'];
const maxEntries = 1000;
function button(parent: HTMLElement, title: string, run: () => void, icon?: string, compact = false) {
    const el = parent.createEl('button', { attr: { type:'button' } });
    if (icon) setIcon(el.createSpan(),icon);
    if (compact) { setAccessibleLabel(el,title); setTooltip(el,title); }
    else el.createSpan({ text:title });
    el.onclick = run;
    return el;
}
function primary(parent: HTMLElement, title: string, run: () => void) {
    return new ButtonComponent(parent).setButtonText(title).setCta().onClick(run).buttonEl;
}
function select(parent: HTMLElement, title: string, choices: [string,string][], value: string, run: (id: string) => void) {
    const field = setAccessibleLabel(parent.createEl('select', { cls:'dropdown' }), title);
    choices.forEach(([id,name]) => field.createEl('option', { value:id, text:name }));
    field.value = value;
    field.onchange = () => run(field.value);
    return field;
}
function line(parent: HTMLElement, label: string) {
    const el = parent.createDiv({ cls:'ert-builder-line' });
    el.createSpan({ text:label });
    return el;
}
function quantity(parent: HTMLElement, title: string, n: number, min: number, max: number, apply: (value: number) => void) {
    const input = setAccessibleLabel(parent.createEl('input', { type:'number' }), title);
    input.min = String(min);
    input.max = String(max);
    input.value = String(n);
    input.onchange = () => {
        const value = input.valueAsNumber;
        if (!Number.isInteger(value) || value < min || value > max) {
            input.value = String(n);
            new Notice(copy('countError',{min,max}));
        } else apply(value);
    };
    input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
}
function items(kind: BuilderDraft['entryKind'], n: number, beats: number, chapters = 0) {
    const key = kind === 'Scene' ? ['oneScene','manyScenes'] : ['oneSketch','manySketches'];
    const entries = copy(key[n === 1 ? 0 : 1],{n});
    const summary = chapters ? entries + ' · ' + tCount('chapter',chapters) : entries;
    return beats ? copy('withBeats',{items:summary,count:beats}) : summary;
}

export class BookDesignerModal extends Modal {
    private draft!: BuilderDraft;
    private titles = new Map<number,string>();
    private focusSlot = 1;
    private editing?: number;
    private editingChapter?: number;
    private chapterTitles = new Map<number,string>();
    private more = false;
    private showPlots = false;
    private openDesigner = true;
    private titleEvents?: AbortController;
    private titleScope?: Scope;
    private returnToList?: number;
    private dismissTitles?: () => boolean;
    private busy = false;
    private closed = false;
    private preview!: HTMLElement;
    private footer!: HTMLElement;
    private expected = '';

    constructor(app: App, private plugin: RadialTimelinePlugin, private targetBookId = '') {
        super(app);
    }

    private get subplots() { return this.draft.subplots.join('\n'); }
    private getSelectedBook() { return this.plugin.settings.books.find(book => book.id === this.targetBookId); }
    private getSelectedMainPlot() { return getBookMainPlotName(this.getSelectedBook()); }
    private getSelectedBookFolder() {
        const path = this.getSelectedBook()?.sourceFolder.trim();
        return path ? normalizePath(path) : '';
    }

    open(): void {
        if (this.targetBookId || getActiveBookSourceFolder(this.plugin.settings)) {
            super.open();
            return;
        }
        void ensureActiveBookFolder(this.plugin).then(book => {
            if (book) { this.targetBookId = book.id; super.open(); }
        }).catch((error: unknown) => {
            new Notice(copy('openFailed',{error:error instanceof Error ? error.message : String(error)}));
        });
    }

    onOpen(): void {
        this.closed = false;
        // A child scope handles Escape before Obsidian's built-in modal dismissal.
        this.titleScope = new Scope(this.scope);
        this.titleScope.register([], 'Escape', () => {
            if (!this.dismissTitles?.()) this.close();
            return false;
        });
        this.app.keymap.pushScope(this.titleScope);
        this.targetBookId ||= getActiveBook(this.plugin.settings)?.id || '';
        this.modalEl.addClass('ert-ui','ert-scope--modal','ert-modal-shell','ert-modal--book-designer','ert-scene-builder');
        this.contentEl.addClass('ert-builder');
        this.applyLayout('novel');
    }
    onClose(): void {
        this.closed = true;
        if (this.titleScope) this.app.keymap.popScope(this.titleScope);
        this.titleScope = undefined;
        this.titleEvents?.abort();
        this.dismissTitles = undefined;
        // The batch finishes after the window closes (create); say so, so nobody starts a second one meanwhile.
        if (this.busy) new Notice(copy('stillCreating'));
        this.contentEl.empty();
    }

    private get layouts() { return this.plugin.settings.bookDesignerTemplates || []; }
    private applyLayout(id: string) {
        const saved = this.layouts.find(item => item.id === id);
        if (saved) {
            this.draft = layoutDraft(saved);
            if (!this.draft.subplots.length) this.draft.subplots.push(this.getSelectedMainPlot());
            if (!this.draft.selectedActs.length) this.draft.selectedActs.push(1);
        } else {
            const count = id === 'short' ? 9 : id === 'pair' ? 24 : id === 'blank' ? 1 : 30;
            const subplots = [this.getSelectedMainPlot()];
            if (id === 'novel' || id === 'pair') subplots.push(copy('plot',{n:1}));
            if (id === 'novel') subplots.push(copy('plot',{n:2}));
            this.draft = {
                id, name: copy(id), templateType:'base', entryKind:'Sketch', numberByAct:true, selectedActs:id === 'blank' ? [1] : [1,2,3],
                scenesToGenerate:count, targetRangeMax:count, subplots, characters:[], timeIncrement:'',
                generateBeats:false, assignments:[]
            };
        }
        this.titles.clear();
        this.chapterTitles.clear();
        this.editingChapter = undefined;
        this.focusSlot = 1;
        this.returnToList = undefined;
        this.editing = undefined;
        this.render();
    }

    private async persist(list: BookDesignerTemplate[]) {
        const before = this.plugin.settings.bookDesignerTemplates;
        this.plugin.settings.bookDesignerTemplates = list;
        try { await this.plugin.saveSettings(); }
        catch (error) {
            this.plugin.settings.bookDesignerTemplates = before;
            new Notice(String(error));
            return false;
        }
        return true;
    }
    private async saveLayout(name: string, previous?: BookDesignerTemplate) {
        if (this.layouts.some(item => item !== previous && item.name.toLowerCase() === name.toLowerCase())) {
            new Notice(copy('repeated'));
            return;
        }
        const id = previous?.id || String(Date.now());
        const layout = layoutDraft({ ...this.draft, id, name, createdAt:'' });
        const record = { ...previous, ...layout, createdAt:previous?.createdAt || new Date().toISOString() };
        if (await this.persist([record,...this.layouts.filter(item => item.id !== id)])) {
            this.draft.id = id;
            this.draft.name = name;
            this.render();
            new Notice(t(previous ? 'bookDesigner.notices.templateUpdated' : 'bookDesigner.notices.templateSaved',{name}));
        }
    }

    private planChapters(rows: BuilderEntry[], files: TFile[], mappings?: Record<string, string>): {
        chapters: BuilderChapter[]; existingTitles: string[]; conflict?: string;
    } {
        const starts = activeStarts(this.draft);
        if (!starts || !rows.length) return { chapters:[], existingTitles:[] };
        const context = bookChapterContext(this.getSelectedBook());
        const scenes = files.flatMap(file => {
            const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
            const kind = fm && normalizeFrontmatterKeys(fm, mappings).Class;
            return String(kind).toLowerCase() === 'scene' ? [{ path:file.path, name:file.basename, rawFrontmatter:fm }] : [];
        }).sort((a,b) => compareManuscriptTitles(a.name,b.name));
        const existing = resolveChapters(scenes,context).chapters;
        const existingTitles = existing.map(c => c.title);
        const used = new Set(existingTitles.map(title => title.toLowerCase()));
        const source = context.source;
        let parent: string | undefined;
        if (source.kind === 'folder') {
            // Use the last chapter's parent for a nested book. Always show the path before writing.
            const last = existing.at(-1)?.folder;
            parent = last ? last.slice(0,last.lastIndexOf('/')) : this.getSelectedBookFolder();
            if (!last) for (let i = 1; i < source.depth; i++) parent += '/' + copy('chapters');
        }
        let next = existing.length + 1;
        const titles = starts.map((_,i) => {
            // Reserve each position even when its author supplied a title.
            let title: string;
            do {
                title = t('ui.writingStudio.chapterNumber',{ n:next++ });
            } while (used.has(title.toLowerCase()) || (parent && this.app.vault.getAbstractFileByPath(parent+'/'+title)));
            const name = this.chapterTitles.get(i) || title;
            used.add(name.toLowerCase());
            return name;
        });
        const chapters: BuilderChapter[] = groupChapters(rows,starts,titles,parent,existing.length);
        chapters.forEach((chapter,i) => { chapter.titled = this.chapterTitles.has(i); });
        return { chapters, existingTitles, conflict: regroupedScene(rows, scenes) };
    }

    private chapterControls(form: HTMLElement) {
        const d = this.draft;
        const row = line(form,copy('chapters'));
        const count = activeStarts(d)?.length;
        const setCount = (n: number) => {
            d.chapterStarts = n ? evenStarts(d.scenesToGenerate,n) : undefined;
            this.editingChapter = undefined;
            this.render();
        };
        if (count) {
            const stepper = row.createDiv({cls:'ert-builder-toggle'});
            button(stepper,copy('decrease'),() => setCount(count-1),'minus',true).disabled = count === 1;
            quantity(stepper,copy('chapterCount'),count,1,d.scenesToGenerate,setCount);
            button(stepper,copy('increase'),() => setCount(count+1),'plus',true).disabled = count >= d.scenesToGenerate;
        }
        const toggle = new ToggleComponent(row).setValue(Boolean(count))
            .onChange(on => setCount(on ? Math.ceil(d.scenesToGenerate / 3) : 0));
        setAccessibleLabel(toggle.toggleEl,copy('includeChapters'));
    }

    private editChapter(chapters: BuilderChapter[], existingTitles: string[], index: number) {
        const chapter = chapters[index];
        const bar = this.preview.createDiv({cls:'ert-builder-edit'});
        const label = t('ui.setChapterModal.chapterTitleName');
        const field = setAccessibleLabel(bar.createEl('input',{type:'text',value:chapter.title}),label);
        const finish = () => { this.editingChapter = undefined; this.paint(); };
        const done = () => {
            const title = field.value.trim();
            if (!title || (chapter.folder && (safeTitle(title) !== title || /^[.]|[.]$/.test(title)))) {
                new Notice(copy('chapterTitleError'));
                return;
            }
            if (title !== chapter.title) {
                const same = (name: string) => name.localeCompare(title,undefined,{ sensitivity:'base' }) === 0;
                if (existingTitles.some(same) || chapters.some(c => c !== chapter && same(c.title)) ||
                    (chapter.folder && this.app.vault.getAbstractFileByPath(chapter.folder.slice(0,chapter.folder.lastIndexOf('/')+1)+title))) {
                    new Notice(copy('chapterConflict'));
                    return;
                }
                this.chapterTitles.set(index,title);
            }
            finish();
        };
        button(bar,copy('done'),done,'check',true);
        button(bar,t('common.cancel'),finish,'x',true);
        field.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) done(); };
        field.select();
    }

    private snapshot() {
        const { settings } = this.plugin;
        const folder = this.getSelectedBookFolder();
        const book = this.getSelectedBook();
        const files = this.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(folder + '/')
            && getBookIdForPath(settings.books,f.path) === this.targetBookId);
        const mappings = getActiveFrontmatterMappings(settings);
        const hasBeats = files.some(f => {
            const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
            return fm && isStoryBeat(normalizeFrontmatterKeys(fm, mappings).Class);
        });
        const system = resolveBeatModelForBook(book || null);
        const workspace = book?.beatWorkspace;
        const tab = workspace?.activeTabId ? workspace.tabsById[workspace.activeTabId] : undefined;
        const preset = system ? getPlotSystem(system) || (tab && buildPlotSystemFromLoadedTab(tab)) || undefined : undefined;
        const beats = !hasBeats && this.draft.generateBeats && preset ? preset.beats : [];
        const rows = planEntries(this.draft,this.titles,files.map(file => file.basename));
        const { chapters, existingTitles, conflict } = this.planChapters(rows,files,mappings);
        const numbers = new Map<number,number[]>();
        for (const r of rows) {
            const list = numbers.get(r.act) || [];
            list.push(r.number);
            numbers.set(r.act,list);
        }
        const prefixes = beats.length && preset ? buildBeatDecimalPrefixes(beatActsForSystem(preset),numbers) : [];
        const signature = JSON.stringify([book?.id,folder,existingTitles,files.map(f => f.path).sort(),rows,system,beats,prefixes]);
        return { book, folder, chapters, existingTitles, conflict, existing:files.length, hasBeats, system, preset, beats, rows, numbers, prefixes, signature };
    }

    private header() {
        const head = this.contentEl.createDiv({ cls:'ert-builder-head' });
        setIcon(head.createSpan(),'chart-pie');
        head.createEl('h2',{ text:copy('title') });
        setIcon(head.createSpan(),'book-open');
        const destination = head.createDiv({cls:'ert-builder-destination'});
        select(destination,t('designer.folder'),this.plugin.settings.books.map(book => [book.id,book.title || book.sourceFolder]),
            this.targetBookId, id => {
                const main = this.getSelectedMainPlot();
                this.targetBookId = id;
                this.chapterTitles.clear();
                this.editingChapter = undefined;
                if (this.draft.subplots[0] === main) this.draft.subplots[0] = this.getSelectedMainPlot();
                this.render();
            });
        const path = this.getSelectedBookFolder();
        setTooltip(destination.createDiv({text:path}),path);
    }

    private render() {
        const scroll = this.contentEl.querySelector('.ert-builder-controls')?.scrollTop || 0;
        this.contentEl.empty();
        this.header();
        const grid = this.contentEl.createDiv({ cls:'ert-builder-grid' });
        this.preview = grid.createDiv({ cls:'ert-builder-preview' });
        const form = grid.createDiv({ cls:'ert-builder-controls' });
        const d = this.draft;
        const layout = line(form,copy('layout'));
        const choices: [string,string][] = presets.map(key => [key,copy(key)]);
        for (const saved of this.layouts) choices.push([saved.id,saved.name]);
        select(layout,copy('layout'),choices,d.id,id => this.applyLayout(id));
        const previous = this.layouts.find(item => item.id === d.id);
        if (previous) {
            button(layout,copy('update'),() => { if (this.valid()) void this.saveLayout(previous.name,previous); },'save',true);
            button(layout,t('bookDesigner.buttons.deleteLayout'),() => {
                new DeleteTemplateModal(this.app,previous.name,() => {
                    void this.persist(this.layouts.filter(item => item.id !== previous.id)).then(ok => {
                        if (ok) this.applyLayout('novel');
                    });
                }).open();
            },'trash-2',true);
        }
        const kind = form.createDiv({cls:'ert-builder-toggle ert-builder-kinds',attr:{role:'group'}});
        setAccessibleLabel(kind,copy('generate'));
        for (const type of ['Sketch','Scene'] as const) {
            const b = button(kind,copy(type === 'Scene' ? 'scenes' : 'sketches'),() => {
                d.entryKind = type;
                this.editingChapter = undefined;
                this.render();
            },type === 'Scene' ? 'file-text' : 'feather');
            b.setAttr('aria-pressed',String(d.entryKind === type));
        }
        form.createDiv({cls:'ert-builder-hint',text:copy(d.entryKind === 'Scene' ? 'sceneHint' : 'sketchHint')});
        const total = copy('total',{kind:copy(d.entryKind === 'Scene' ? 'scenes' : 'sketches').toLowerCase()});
        const stepper = line(form,total).createDiv({cls:'ert-builder-toggle'});
        const resize = (n: number) => {
            d.targetRangeMax = d.targetRangeMax === d.scenesToGenerate ? n : Math.max(d.targetRangeMax,n);
            if (d.chapterStarts?.length) d.chapterStarts = resizeStarts(d.chapterStarts,d.scenesToGenerate,n);
            this.editingChapter = undefined;
            d.scenesToGenerate = n;
            d.assignments = d.assignments.filter(a => a.sceneNumber <= n);
            this.editing = undefined;
            this.render();
        };
        const n = d.scenesToGenerate;
        button(stepper,copy('decrease'),() => resize(n-1),'minus',true).disabled = n <= 1;
        quantity(stepper,total,n,1,maxEntries,resize);
        button(stepper,copy('increase'),() => resize(n+1),'plus',true).disabled = n >= maxEntries;
        const acts = line(form,copy('acts')).createDiv({cls:'ert-builder-toggle'});
        const maxAct = Math.max(this.plugin.settings.actCount || 3,3,...d.selectedActs);
        for (let act = 1; act <= maxAct; act++) {
            const active = d.selectedActs.includes(act);
            const b = button(acts,String(act),() => {
                if (active && d.selectedActs.length === 1) return;
                d.selectedActs = active ? d.selectedActs.filter(a => a !== act) : [...d.selectedActs,act].sort((a,b) => a-b);
                d.assignments = d.assignments.filter(a => a.act !== act);
                this.render();
            });
            b.setAttr('aria-pressed',String(active));
        }
        if (d.entryKind === 'Scene') this.chapterControls(form);
        const plots = form.createEl('details',{cls:'ert-builder-plots'});
        plots.open = this.showPlots;
        plots.ontoggle = () => { if (plots.isConnected) this.showPlots = plots.open; };
        const summary = plots.createEl('summary',{text:t('designer.subplots')});
        const swatches = summary.createSpan({cls:'ert-builder-swatches'});
        d.subplots.slice(0,6).forEach((_,i) => swatches.createSpan({cls:'ert-builder-dot'})
            .setCssProps({'--ert-builder-color':plotColor(i)}));
        swatches.createSpan({text:String(d.subplots.length)});
        const plotHead = plots.createDiv({cls:'ert-builder-line'});
        button(plotHead,copy('addPlot'),() => {
            let number = d.subplots.length;
            while (d.subplots.includes(copy('plot',{ n:number }))) number++;
            d.subplots.push(copy('plot',{ n:number }));
            this.render();
            this.contentEl.querySelector<HTMLInputElement>('.ert-builder-plot:last-child input')?.select();
        },'plus');
        const snapshot = this.snapshot();
        d.subplots.forEach((plot,i) => {
            const row = plots.createDiv({cls:'ert-builder-plot'});
            row.createSpan({cls:'ert-builder-dot'}).setCssProps({'--ert-builder-color':plotColor(i)});
            const field = setAccessibleLabel(row.createEl('input',{type:'text',value:plot}),copy('plot',{n:i+1}));
            field.oninput = () => { d.subplots[i] = field.value; };
            field.onchange = () => this.paint();
            row.createSpan({text:String(snapshot.rows.filter(r => r.subplotIndex === i).length)});
            if (d.subplots.length > 1) button(row,copy('remove',{plot}),() => {
                d.subplots.splice(i,1);
                d.assignments = d.assignments.filter(a => a.subplotIndex !== i);
                for (const a of d.assignments) if (a.subplotIndex > i) a.subplotIndex--;
                this.render();
            },'x',true);
        });
        const beat = line(form,copy('beats'));
        new ToggleComponent(beat).setValue(snapshot.beats.length > 0)
            .setDisabled(snapshot.hasBeats || !snapshot.preset?.beats.length)
            .onChange(value => { d.generateBeats = value; this.paint(); });
        if (snapshot.hasBeats || snapshot.preset?.beats.length) {
            form.createDiv({cls:'ert-builder-hint',text:snapshot.hasBeats ? copy('existing')
                : copy('beatCount',{name:snapshot.system || '',n:snapshot.preset?.beats.length || 0})});
        } else {
            const setup = form.createDiv({ cls:'ert-builder-beat-setup' });
            button(setup,copy('noSystem'),() => openSetup(this.plugin,'beats',this),'settings-2');
            button(setup,t('ui.onboardingModal.checkAgain'),() => this.render(),'refresh-cw',true);
        }
        const more = form.createEl('details');
        more.open = this.more;
        more.ontoggle = () => { this.more = more.open; };
        more.createEl('summary',{text:copy('more')});
        quantity(line(more,copy('range')),copy('range'),d.targetRangeMax,n,1000000,value => {
            d.targetRangeMax = value; this.paint();
        });
        const interval = setAccessibleLabel(line(more,copy('interval')).createEl('input',{type:'text',
            value:d.timeIncrement,placeholder:copy('none')}),copy('example'));
        interval.oninput = () => { d.timeIncrement = interval.value.trim(); };
        const cast = setAccessibleLabel(line(more,copy('characters')).createEl('textarea',{placeholder:copy('names')}),copy('characters'));
        cast.value = d.characters.join('\n');
        cast.oninput = () => { d.characters = cast.value.split('\n').map(v => v.trim()).filter(Boolean); };
        // Older saved layouts retain their selected template.
        if (d.templateType === 'advanced') more.createDiv({cls:'ert-builder-hint',text:t('bookDesigner.fields.sceneSet.advanced')});
        button(more,t('bookDesigner.buttons.demoProject'),() => {
            new GenerateDemoProjectModal(this.app,date => { void this.generateNonlinearDemoProject(date).then(() => this.render()); }).open();
        });
        this.footer = this.contentEl.createDiv({cls:'ert-builder-foot'});
        this.paint(snapshot);
        form.scrollTop = scroll;
    }

    private assign(row: BuilderEntry, act: number, subplotIndex: number) {
        const d = this.draft;
        d.assignments = d.assignments.filter(a => a.sceneNumber !== row.sceneNumber);
        d.assignments.push({ sceneNumber:row.sceneNumber, act, subplotIndex });
        this.focusSlot = row.sceneNumber;
        this.editing = undefined;
        this.render();
    }

    private paint(plan = this.snapshot()) {
        const d = this.draft;
        this.expected = plan.signature;
        this.preview.empty();
        const top = line(this.preview,copy('preview'));
        if (d.assignments.length) button(top,copy('reset'),() => { d.assignments = []; this.render(); },'rotate-ccw',true);
        const wheel = this.preview.createDiv({cls:'ert-builder-wheel'});
        const rename = (index: number) => {
            this.editing = undefined;
            this.editingChapter = index;
            this.paint();
        };
        const edit = (entry: BuilderEntry) => {
            this.editingChapter = undefined;
            this.editing = this.focusSlot = entry.sceneNumber;
            this.paint();
        };
        this.titleEvents?.abort();
        this.dismissTitles = undefined;
        drawBuilderWheel(wheel,d,plan.rows,plan.beats.map((name,i) => ({ name, prefix:plan.prefixes[i] })),
            plan.chapters,rename,starts => { d.chapterStarts = starts; this.paint(); },edit,
            (entry,act,subplot) => this.assign(entry,act,subplot));
        if (this.editing === undefined && this.editingChapter === undefined) {
            this.titleEvents = new AbortController();
            this.dismissTitles = mountBuilderTitles(top,wheel,plan.rows,this.titleEvents.signal,edit,rename,
                this.returnToList, index => { this.returnToList = index; });
            this.returnToList = undefined;
        }
        const row = plan.rows.find(entry => entry.sceneNumber === this.editing);
        if (this.editingChapter !== undefined && plan.chapters[this.editingChapter]) {
            this.editChapter(plan.chapters,plan.existingTitles,this.editingChapter);
        } else if (row) {
            const bar = this.preview.createDiv({cls:'ert-builder-edit'});
            const field = setAccessibleLabel(bar.createEl('input',{type:'text',value:this.titles.get(row.sceneNumber) || '',
                placeholder:copy('working')}),copy('working'));
            field.oninput = () => { this.titles.set(row.sceneNumber,field.value); };
            const act = select(bar,copy('acts'),d.selectedActs.map(n => [String(n),t('designer.act')+' '+n]),String(row.act),() => {});
            const plot = select(bar,t('designer.subplots'),d.subplots.map((name,i) => [String(i),name]),String(row.subplotIndex),() => {});
            const done = () => {
                if (Number(act.value) !== row.act || Number(plot.value) !== row.subplotIndex) this.assign(row,Number(act.value),Number(plot.value));
                else { this.editing = undefined; this.paint(); }
            };
            field.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) done(); };
            button(bar,copy('done'),done,'check',true);
            field.focus();
        } else this.preview.createDiv({cls:'ert-builder-hint',text:copy(plan.chapters.length ? 'chapterHint' : 'hint')});
        this.footer.empty();
        this.handoffOption(this.footer);
        const save = button(top,copy('save'),() => {
            if (this.valid()) new SaveTemplateModal(this.app,name => { void this.saveLayout(name); },'').open();
        },'bookmark');
        button(this.footer,t('common.cancel'),() => this.close());
        const action = primary(this.footer,plan.existing || plan.chapters[0]?.folder ? copy('review') : copy('create',{items:items(d.entryKind,plan.rows.length,plan.beats.length)}),
            () => { void this.create(false); });
        save.disabled = action.disabled = Boolean(row) || this.editingChapter !== undefined;
    }

    private handoffOption(foot: HTMLElement) {
        const book = this.getSelectedBook();
        if (!book || !isBookIncludedInSaga(book)) {
            foot.createSpan({cls:'ert-builder-hint',text:t('designer.excluded')});
            return;
        }
        const label = foot.createEl('label',{cls:'ert-builder-handoff'});
        const check = label.createEl('input',{type:'checkbox'});
        check.checked = this.openDesigner;
        const text = label.createSpan({text:copy('openDesigner')});
        const hint = text.createDiv({cls:'ert-builder-hint',text:copy('createsTable')});
        const changed = () => {
            this.openDesigner = check.checked;
            hint.hidden = !check.checked || Boolean(this.plugin.settings.timetableFiles?.[book.id]);
        };
        check.onchange = changed;
        changed();
    }

    private valid() {
        const d = this.draft;
        const reserved = this.reservedSubplotName();
        const names = d.subplots.map(name => name.trim().toLowerCase());
        if (reserved) new Notice(t('ui.createSubplot.nameReserved',{name:reserved}));
        else if (names.includes('') || new Set(names).size !== names.length) new Notice(copy('plotError'));
        else if (d.timeIncrement && d.timeIncrement !== '0' && !(Number(parseDuration(d.timeIncrement)) > 0)) new Notice(copy('badTime'));
        else if (d.scenesToGenerate > maxEntries || !Number.isSafeInteger(d.scenesToGenerate) || d.scenesToGenerate < 1)
            new Notice(copy('tooMany',{max:maxEntries}));
        else return true;
        return false;
    }

    private async create(confirmed: boolean) {
        if (this.busy || !this.valid()) return;
        const { vault } = this.app;
        const { settings } = this.plugin;
        const d = this.draft;
        const plan = this.snapshot();
        const { folder,book,rows,beats,system,preset } = plan;
        if (!folder || !book || getBookIdForPath(settings.books,folder) !== book.id || !rows.length) {
            new Notice(copy('invalid'));
            return;
        }
        if (plan.conflict) {
            new Notice(copy('chapterGrouping', { scene: plan.conflict }));
            return;
        }
        if (plan.signature !== this.expected) {
            this.render();
            new Notice(copy('changed'));
            return;
        }
        if (plan.chapters.some(chapter => plan.existingTitles.some(title =>
            title.localeCompare(chapter.title,undefined,{ sensitivity:'base' }) === 0))) {
            new Notice(copy('chapterConflict'));
            return;
        }
        const summary = items(d.entryKind,rows.length,beats.length,plan.chapters.length);
        const chapterFolder = plan.chapters[0]?.folder;
        if (!confirmed && (plan.existing || chapterFolder)) {
            this.titleEvents?.abort();
            this.contentEl.empty();
            const review = this.contentEl.createDiv({cls:'ert-builder-result'});
            review.createEl('h2',{text:copy('added',{items:summary,book:book.title})});
            review.createDiv({text:chapterFolder ? copy('chapterFolder',{path:chapterFolder.slice(0,chapterFolder.lastIndexOf('/'))}) : folder});
            review.createEl('p',{text:copy(plan.chapters.length ? 'chapterOrder' : 'safe')});
            const list = review.createDiv({cls:'ert-builder-list'});
            for (const r of rows) {
                if (r.opensChapter && r.chapter) list.createEl('h3',{text:r.chapter.title});
                line(list,r.number+' '+r.name).createSpan({text:t('designer.act')+' '+r.act+' · '+r.subplot});
            }
            beats.forEach((beat,i) => list.createDiv({text:plan.prefixes[i]+' '+beat}));
            const foot = this.contentEl.createDiv({cls:'ert-builder-foot'});
            this.handoffOption(foot);
            button(foot,copy('back'),() => this.render());
            primary(foot,copy('create',{items:summary}),() => { void this.create(true); });
            return;
        }
        this.titleEvents?.abort();
        this.busy = true;
        let n = 0, b = 0;
        let selectedId: string;
        try {
            const parts = getTemplateParts('Scene',settings);
            const template = d.templateType === 'advanced' ? parts.merged : parts.base;
            if (!template) throw new Error(t('bookDesigner.notices.baseSetMissing'));
            const increment = parseDuration(d.timeIncrement) || 0;
            const today = new Date();
            const start = Date.UTC(today.getFullYear(),today.getMonth(),today.getDate());
            for (const chapter of plan.chapters) {
                if (!chapter.folder) continue;
                if (vault.getAbstractFileByPath(chapter.folder) || getBookIdForPath(settings.books,chapter.folder) !== book.id)
                    throw new Error(copy('chapterConflict'));
            }
            const batch = rows.map((r,i) => {
                const when = increment ? new Date(start + i*increment).toISOString()
                    .slice(0,increment % 86400000 ? 16 : 10).replace('T',' ') : '';
                const path = normalizePath((r.chapter?.folder || folder) + '/' + r.number + ' ' + r.name + '.md');
                if (vault.getAbstractFileByPath(path)) throw new Error(copy('changed'));
                return { ...renderEntry(template,d,r,when), path, slot:r.sceneNumber, newFolder:r.opensChapter ? r.chapter?.folder : undefined };
            });
            this.contentEl.empty();
            const result = this.contentEl.createDiv({cls:'ert-builder-result'});
            const status = result.createEl('h2',{text:copy('busy')});
            if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
            // Once writing starts the batch finishes, even if the window closes: stopping partway would leave some
            // scenes, a chapter folder perhaps, and no beats, with nothing to say so.
            for (const entry of batch) {
                if (folder !== this.getSelectedBookFolder() || vault.getAbstractFileByPath(entry.path)) throw new Error(copy('changed'));
                if (entry.newFolder) await vault.createFolder(entry.newFolder);
                await vault.create(entry.path,entry.content);
                status.setText(copy('busy')+' '+ (++n) +' / '+batch.length);
            }
            if (beats.length && system) {
                if (this.snapshot().hasBeats) throw new Error(copy('changed'));
                const written = await createBeatNotesFromSet(vault,system,folder,preset,{
                    beatTemplate:getTemplateParts('Beat',{ ...settings,activeBookId:book.id },system).merged,actSceneNumbers:plan.numbers
                });
                b = written.created;
                if (written.errors.length || written.skipped) new Notice(copy('partial'));
            }
            selectedId = (batch.find(r => r.slot === this.focusSlot) || batch[0]).id;
        } catch (error) {
            new Notice(copy('failed',{n,b,error:String(error)}),10000);
            if (!this.closed) this.render();
            return;
        } finally { this.busy = false; }

        const ready = copy('ready',{items:items(d.entryKind,n,b,plan.chapters.length)});
        if (this.closed || !this.openDesigner || !isBookIncludedInSaga(book)) {
            if (!this.closed) this.close();
            new Notice(ready + ' · ' + book.title);
            return;
        }
        await this.continueInDesigner(book.id,selectedId,book.title,folder,ready);
    }

    /** All writes have finished. Retrying navigation must never repeat the batch. */
    private async continueInDesigner(bookId: string, selectedId: string, title: string, folder: string, ready: string) {
        const open = async () => {
            try {
                return await this.plugin.openBookDesigner(bookId,selectedId);
            } catch {
                return false;
            }
        };
        if (await open()) {
            if (!this.closed) this.close();
            new Notice(ready + ' · ' + title);
            return;
        }
        if (this.closed) return;
        this.contentEl.empty();
        const result = this.contentEl.createDiv({cls:'ert-builder-result'});
        result.createEl('h2',{text:ready});
        result.createEl('p',{text:title + ' · ' + folder});
        result.createDiv({cls:'ert-builder-hint',text:copy('unavailable')});
        const foot = this.contentEl.createDiv({cls:'ert-builder-foot'});
        button(foot,copy('done'),() => this.close());
        const retry = primary(foot,copy('retry'),() => {
            retry.disabled = true;
            void open().then(opened => {
                if (opened && !this.closed) this.close();
                else retry.disabled = false;
            });
        });
        retry.focus();
    }

    private sanitizeDemoFilenameSegment(value: string): string {
        return value.replace(/[/\\:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();
    }

    private buildSceneBody(sceneNumber: number): string {
        const label = String(sceneNumber).padStart(2, '0');
        return [
            `# Scene ${label}`,
            '',
            'Goal:',
            'Conflict:',
            'Outcome:',
            ''
        ].join('\n');
    }

    private renderDemoSceneContent(templateString: string, scene: ReturnType<typeof buildNonlinearDemoProjectPlan>['scenes'][number]): string {
        const yamlEscapeDoubleQuoted = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const quoted = (value: string) => `"${yamlEscapeDoubleQuoted(value)}"`;
        const data: SceneCreationData = {
            act: scene.act,
            when: scene.when,
            sceneNumber: scene.sceneNumber,
            subplots: scene.subplots,
            character: scene.characters[0] ?? '', // SAFE: a designed scene without characters writes an empty Character
            place: scene.place,
            characterList: scene.characters,
            placeList: [scene.place],
        };

        // Match a single line only — `\s*` would greedily consume newlines and
        // eat the following field, which clobbers Subplot/Character lists when
        // the replaced field was originally empty in the template.
        const lineRe = (key: string) => new RegExp(`^${key}[ \\t]*:[ \\t]*[^\\n]*$`, 'm');

        let frontmatter = generateSceneContent(templateString, data)
            .replace(lineRe('Duration'), `Duration: ${scene.durationMinutes} min`)
            .replace(lineRe('Synopsis'), `Synopsis: ${quoted(scene.synopsis)}`)
            .replace(lineRe('Place'), `Place: ${quoted(scene.place)}`);

        // Due is intentionally distinct from When — leave blank unless a deadline is set.
        if (scene.dueOffsetDays !== undefined) {
            frontmatter = frontmatter.replace(lineRe('Due'), `Due: ${this.computeDemoDueDate(scene.dueOffsetDays)}`);
        } else {
            frontmatter = frontmatter.replace(lineRe('Due'), 'Due:');
        }

        if (scene.pendingEdits) {
            frontmatter = frontmatter.replace(lineRe('Pending Edits'), `Pending Edits: ${quoted(scene.pendingEdits)}`);
        }

        if (scene.status) {
            frontmatter = frontmatter.replace(lineRe('Status'), `Status: ${scene.status}`);
        }

        const withSceneId = ensureSceneTemplateFrontmatter(frontmatter);
        return `---\n${withSceneId.frontmatter}\n---\n\n${this.buildSceneBody(scene.sceneNumber)}`;
    }

    private computeDemoDueDate(offsetDays: number): string {
        const today = new Date();
        today.setUTCDate(today.getUTCDate() + offsetDays);
        const year = today.getUTCFullYear();
        const month = String(today.getUTCMonth() + 1).padStart(2, '0');
        const day = String(today.getUTCDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    private async createVaultFileIfMissing(filePath: string, content: string): Promise<boolean> {
        const vault = this.plugin.app.vault;
        if (vault.getAbstractFileByPath(filePath)) {
            return false;
        }
        await vault.create(filePath, content);
        return true;
    }

    private async ensureDemoActCount(): Promise<void> {
        if ((this.plugin.settings.actCount ?? 3) < NONLINEAR_DEMO_ACT_COUNT) {
            this.plugin.settings.actCount = NONLINEAR_DEMO_ACT_COUNT;
            await this.plugin.saveSettings();
        }
    }

    private async generateNonlinearDemoProject(startDate: string): Promise<void> {
        const vault = this.plugin.app.vault;
        const targetFolder = this.getSelectedBookFolder();

        if (!targetFolder) {
            new Notice(t('bookDesigner.notices.selectBookForDemo'));
            return;
        }

        if (targetFolder && !vault.getAbstractFileByPath(targetFolder)) {
            try {
                await vault.createFolder(targetFolder);
            } catch (error) {
                new Notice(t('bookDesigner.notices.folderError', { error: String(error) }));
                return;
            }
        }

        const plan = buildNonlinearDemoProjectPlan(startDate, this.getSelectedMainPlot());
        const sceneTemplate = getTemplateParts('Scene', this.plugin.settings).merged;

        let createdScenes = 0;
        let skippedScenes = 0;
        let createdNotes = 0;
        let skippedNotes = 0;

        for (const scene of plan.scenes) {
            const filename = `${scene.sceneNumber} ${this.sanitizeDemoFilenameSegment(scene.title)}.md`;
            const filePath = targetFolder ? `${targetFolder}/${filename}` : filename;
            try {
                const created = await this.createVaultFileIfMissing(filePath, this.renderDemoSceneContent(sceneTemplate, scene));
                if (created) createdScenes += 1;
                else skippedScenes += 1;
            } catch (error) {
                console.error(`Failed to create nonlinear demo scene: ${filePath}`, error);
            }
        }

        const instructionPath = targetFolder
            ? `${targetFolder}/${plan.instructionNote.filename}`
            : plan.instructionNote.filename;
        try {
            const created = await this.createVaultFileIfMissing(instructionPath, plan.instructionNote.content);
            if (created) createdNotes += 1;
            else skippedNotes += 1;
        } catch (error) {
            console.error(`Failed to create nonlinear demo note: ${instructionPath}`, error);
        }

        await this.ensureDemoActCount();

        const builtinBeatTemplate = getTemplateParts('Beat', this.plugin.settings, plan.builtinBeatSystemName).merged;
        const builtinBeatResult = await createBeatNotesFromSet(
            vault,
            plan.builtinBeatSystemName,
            targetFolder,
            undefined,
            {
                beatTemplate: builtinBeatTemplate,
                explicitSceneNumbers: plan.builtinBeatAnchors.map((beat) => beat.sceneNumber),
            }
        );

        const skippedSummary = skippedScenes > 0 || skippedNotes > 0
            ? t('bookDesigner.notices.demoSkipped', { scenes: skippedScenes, notes: skippedNotes })
            : '';
        new Notice(t('bookDesigner.notices.demoReady', {
            scenes: createdScenes,
            notes: createdNotes,
            beats: builtinBeatResult.created,
            skipped: skippedSummary,
        }));
    }

    /** The first name in the subplot list that a subplot may not take (see isReservedSubplotName), or null. */
    reservedSubplotName(): string | null {
        return this.subplots.split('\n').map(s => s.trim()).find(isReservedSubplotName) ?? null; // SAFE: null means every name may be used
    }

}
