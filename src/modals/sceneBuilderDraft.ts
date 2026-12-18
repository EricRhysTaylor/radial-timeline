import { getFrontMatterInfo, normalizePath, parseYaml, type App } from 'obsidian';
import { t } from '../i18n';
import { isOpaqueSceneId, readSceneId } from '../utils/sceneIds';
import { splitNumberPrefix } from '../utils/noteTitle';
import { activeStarts, type BuilderDraft } from './sceneBuilderPlan';

export interface BuilderPlan {
    layout: BuilderDraft;
    titles: [number, string][];
    chapters: [number, string][];
    chapterEdit?: { index: number; text: string };
    focus: number;
    openDesigner: boolean;
}

interface ReservedNote {
    slot: number;
    number: number;
    act: number;
    path: string;
    id: string;
    content: string;
    newFolder?: string;
}

export interface ReservedBatch {
    folder: string;
    notes: ReservedNote[];
    chapters: number;
    beats: string[];
    system?: string;
}

interface RecordV1 {
    schemaVersion: 1;
    revision: string;
    plan?: BuilderPlan;
    batch?: ReservedBatch;
}

type Storage = Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>;
const changed = () => new Error(t('sceneBuilder.draftChanged'));
const invalid = () => new Error(t('sceneBuilder.unreadableDraft'));
const conflict = () => new Error(t('sceneBuilder.batchConflict'));
const running = new WeakMap<Storage, Set<string>>();

function strings(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(item => typeof item === 'string');
}
function titles(value: unknown) {
    return Array.isArray(value) && value.every(pair => Array.isArray(pair) &&
        Number.isInteger(pair[0]) && typeof pair[1] === 'string');
}
function validPlan(plan: BuilderPlan) {
    const d = plan.layout;
    return d && typeof d.id === 'string' && typeof d.name === 'string'
        && (d.entryKind === 'Sketch' || d.entryKind === 'Scene')
        && (d.templateType === 'base' || d.templateType === 'advanced')
        && Number.isInteger(d.scenesToGenerate) && d.scenesToGenerate >= 1 && d.scenesToGenerate <= 1000
        && typeof d.generateBeats === 'boolean'
        && Number.isSafeInteger(d.targetRangeMax) && typeof d.timeIncrement === 'string'
        && Array.isArray(d.selectedActs) && d.selectedActs.length
        && d.selectedActs.every(n => Number.isSafeInteger(n) && n > 0 && n <= 1000)
        && strings(d.subplots) && d.subplots.length && strings(d.characters)
        && Array.isArray(d.assignments) && d.assignments.every(a => a && Number.isInteger(a.act)
            && Number.isInteger(a.sceneNumber) && Number.isInteger(a.subplotIndex) && a.subplotIndex >= 0)
        && (!d.chapterStarts || activeStarts({...d,entryKind:'Scene'}))
        && titles(plan.titles) && titles(plan.chapters) && Number.isInteger(plan.focus)
        && (!plan.chapterEdit || (Number.isInteger(plan.chapterEdit.index) && typeof plan.chapterEdit.text === 'string'))
        && typeof plan.openDesigner === 'boolean';
}

function noteId(content: string) {
    const info = getFrontMatterInfo(content);
    if (!info.exists || !info.frontmatter) return;
    const fm: unknown = parseYaml(info.frontmatter);
    if (fm && typeof fm === 'object') return readSceneId(fm as Record<string, unknown>);
}

/** Vault-local and synchronous, including the last keystroke before Escape. A cleared
 * draft keeps only a revision so an older open window cannot put the plan back. */
export class SceneBuilderDraft {
    private readonly key: string;
    private revision?: string;
    plan?: BuilderPlan;
    batch?: ReservedBatch;

    constructor(private app: Storage, readonly book: string) {
        this.key = 'radial-timeline:scene-builder:' + book;
        const raw: unknown = app.loadLocalStorage(this.key);
        if (raw == null) return;
        const data = raw as RecordV1; // SAFE: validate the version and payload before use.
        if (data.schemaVersion !== 1 || typeof data.revision !== 'string' ||
            (data.plan !== undefined && (!data.plan || !validPlan(data.plan)))) throw invalid();
        if (data.batch && (!data.plan || !Array.isArray(data.batch.notes) ||
            data.batch.notes.length !== data.plan.layout.scenesToGenerate || !strings(data.batch.beats)
            || data.batch.notes.some(note => !note || typeof note.path !== 'string'
                || typeof note.content !== 'string' || !isOpaqueSceneId(note.id)))) throw invalid();
        this.revision = data.revision;
        this.plan = data.plan;
        this.batch = data.batch;
    }

    get busy() { return Boolean(running.get(this.app)?.has(this.book)); }

    private store(plan?: BuilderPlan, batch?: ReservedBatch) {
        if (!this.book || this.busy) throw changed();
        const before = this.app.loadLocalStorage(this.key) as RecordV1 | null; // SAFE: compare version and revision before replacing.
        if (before?.revision !== this.revision || (before && before.schemaVersion !== 1)) throw changed();
        const revision = crypto.randomUUID();
        const value: RecordV1 = {schemaVersion:1,revision,plan,batch};
        this.app.saveLocalStorage(this.key,value);
        if ((this.app.loadLocalStorage(this.key) as RecordV1 | null)?.revision !== revision) throw invalid();
        this.revision = revision;
        this.plan = plan;
        this.batch = batch;
    }

    save(plan: BuilderPlan) {
        if (this.batch) throw changed();
        if (!validPlan(plan)) throw invalid();
        this.store(plan);
    }

    clear() {
        this.store();
        // A leftover checkpoint cannot match a new revision.
        try { this.app.saveLocalStorage(this.key + ':progress',null); }
        catch { /* The plan is already cleared. */ }
    }

    /** Reserve all names and IDs before creating even a chapter folder. A retry
     * never goes through the normal numbering or ID generators. */
    reserve(plan: BuilderPlan, batch: ReservedBatch) {
        if (this.batch || batch.notes.length !== plan.layout.scenesToGenerate) throw changed();
        if (!validPlan(plan)) throw invalid();
        this.store(plan,batch);
    }

    async write(app: App, owns: (path:string) => boolean, progress: (count:number) => void,
        writeBeats: () => Promise<void>) {
        const batch = this.batch;
        if (!batch || app !== this.app || this.busy) throw changed();
        const active = running.get(app) ?? new Set<string>();
        running.set(app,active);
        active.add(this.book);
        try {
            await this.writeReserved(app,batch,owns,progress,writeBeats);
        } finally {
            active.delete(this.book);
        }
        this.clear();
    }

    private async writeReserved(app: App, batch: ReservedBatch, owns: (path:string) => boolean,
        progress: (count:number) => void, writeBeats: () => Promise<void>) {
        const { vault } = app;
        const { folder, notes } = batch;
        const key = this.key + ':progress';
        const revision = this.revision;
        if ((app.loadLocalStorage(this.key) as RecordV1 | null)?.revision !== revision) throw changed();
        const saved = app.loadLocalStorage(key) as {revision:string; started:number} | null;
        const started = saved && saved.revision === revision ? saved.started : 0;
        if (!Number.isInteger(started) || started < 0 || started > notes.length + 1) throw invalid();
        const mark = (count: number) => {
            app.saveLocalStorage(key,{revision,started:count});
            const check = app.loadLocalStorage(key) as typeof saved;
            if (!check || check.revision !== revision || check.started !== count) throw invalid();
        };
        if (!folder || !owns(folder) || !revision) throw conflict();
        const paths = new Set(notes.map(note => note.path));
        const ids = new Set(notes.map(note => note.id));
        if (paths.size !== notes.length || ids.size !== notes.length) throw conflict();
        const numbers = new Set(notes.map(note => note.number));
        if (numbers.size !== notes.length) throw conflict();
        for (const file of vault.getMarkdownFiles()) {
            if (paths.has(file.path)) continue;
            const id = readSceneId(app.metadataCache.getFileCache(file)?.frontmatter);
            if (id && ids.has(id)) throw conflict();
            if (file.path.startsWith(folder + '/') && owns(file.path)
                && numbers.has(Number(splitNumberPrefix(file.basename).lead))) throw conflict();
        }
        // Check the entire prefix before writing any suffix. A renamed, missing
        // or replaced note is ambiguous, so stop rather than recreate it.
        for (const [i,note] of notes.entries()) {
            if (!Number.isSafeInteger(note.number) || !note.path.split('/').pop()?.startsWith(note.number + ' ')
                || noteId(note.content) !== note.id || !note.path.startsWith(folder + '/') || !owns(note.path) || !note.path.endsWith('.md')
                || note.path.split('/').some(part => !part || part === '..' || part === '.')
                || normalizePath(note.path) !== note.path || !isOpaqueSceneId(note.id)
                || (note.newFolder && note.newFolder !== note.path.slice(0,note.path.lastIndexOf('/')))) throw conflict();
            const file = vault.getFileByPath(note.path);
            if (i < started) {
                if (!file || noteId(await vault.read(file)) !== note.id) throw conflict();
            } else if (vault.getAbstractFileByPath(note.path)) throw conflict();
        }
        if (!vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
        for (let i = started; i < notes.length; i++) {
            const note = notes[i];
            if (!owns(note.path)) throw conflict();
            if (note.newFolder && !vault.getAbstractFileByPath(note.newFolder)) await vault.createFolder(note.newFolder);
            // SAFE: the vault index may lag behind a sync or an external write. Check the exact normalized path on disk before creating.
            if (!owns(note.path) || vault.getAbstractFileByPath(note.path) || await vault.adapter.exists(note.path)) throw conflict();
            // Record the attempt first. Even a crash between the write and its
            // acknowledgement cannot lead to this slot being generated twice.
            mark(i+1);
            try {
                await vault.create(note.path,note.content);
            } catch (error) {
                // SAFE: a failed create may have written a file the vault has not indexed yet. Check disk before allowing a retry.
                if (!vault.getAbstractFileByPath(note.path) && !await vault.adapter.exists(note.path)) mark(i);
                throw error;
            }
            progress(i+1);
        }
        if (batch.beats.length) {
            if (started > notes.length) throw new Error(t('sceneBuilder.partial'));
            mark(notes.length+1);
            await writeBeats();
        }
    }
}
