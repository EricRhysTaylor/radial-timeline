import { ButtonComponent, Notice, type App, type TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { t } from '../i18n';
import { capturePassage, locatePassage, type ManuscriptMarker, type PassageAnchor } from '../markers/model';
import { captureDestination } from '../markers/markerFolder';
import { booksForFile, describeError, proseBody } from '../markers/sceneContext';
import { liveSceneSource } from '../sceneTime/SceneTimePopover';
import { ErtModal } from '../ui/ErtModal';
import { getSagaBooks } from '../utils/books';
import { setAccessibleLabel } from '../utils/domTooltip';
import type { Note } from './DesignerStore';
import { designerNotes, type Entry } from './designerIndex';

const msg = (key: string) => t('designer.' + key);
type SetupStatus = 'setup' | 'setupMissing' | 'setupChanged' | 'setupUnreadable';

async function readScene(app: App, file: TFile) {
    const saved = await app.vault.cachedRead(file);
    return proseBody(liveSceneSource(app, file, () => saved)()).replace(/\r\n/g, '\n');
}

/** Share each check between the visible Saga row and inspector. Cache only the
 * outcome, never the manuscript. A new marker object also invalidates the check. */
export class SetupChecks {
    private files = new WeakMap<TFile, {
        time: number;
        results: WeakMap<ManuscriptMarker, Promise<SetupStatus>>;
        reading?: Promise<string>;
    }>();

    check(app: App, entry: Entry): Promise<SetupStatus> {
        const { marker, source } = entry;
        if (!source) return Promise.resolve('setupMissing');
        if (!marker?.anchor) return Promise.resolve('setup');
        const { file } = source;
        const time = file.stat.mtime;
        let cache = this.files.get(file);
        if (!cache || cache.time !== time) {
            cache = { time, results: new WeakMap() };
            this.files.set(file, cache);
        }
        const prior = cache.results.get(marker);
        if (prior) return prior;
        const anchor = marker.anchor;
        const read = cache.reading ??= readScene(app, file).finally(() => { cache.reading = undefined; });
        const result = read.then<SetupStatus>(body => locatePassage(body, anchor) ? 'setup' : 'setupChanged')
            .catch((): SetupStatus => {
                cache.results.delete(marker);
                return 'setupUnreadable';
            });
        cache.results.set(marker, result);
        return result;
    }
}

export function canMoveSetup(entry: Entry, note: Note) {
    return note.kind === 'Scene' && !!note.id &&
        note.id !== entry.key && note.id !== entry.marker?.sourceSceneId && note.id !== entry.marker?.linkedSceneId &&
        !entry.thread.links.includes(note.id);
}

/** Recheck identities and text at save time. A repair only edits the original marker. */
export async function repairSetup(plugin: RadialTimelinePlugin, entry: Entry, note: Note, anchor?: PassageAnchor) {
    const marker = entry.marker;
    const books = getSagaBooks(plugin.settings);
    const [book, extra] = booksForFile(note.file.path, plugin.settings.books);
    const matches = designerNotes(plugin, books).filter(n => n.id === note.id);
    if (!marker || !note.id || !book || extra || book.id !== note.book ||
        matches.length !== 1 || matches[0].file !== note.file || matches[0].kind !== note.kind ||
        (note !== entry.source && !canMoveSetup(entry, note))) {
        throw new Error(msg('changed'));
    }
    const changes: Pick<ManuscriptMarker, 'bookFolder' | 'sourceSceneId' | 'anchor' | 'markerFolder'> = {
        bookFolder: book.sourceFolder, sourceSceneId: note.id, anchor,
    };
    if (note !== entry.source || marker.bookFolder !== book.sourceFolder) {
        const { data } = await plugin.designerStore.load();
        if (data.threads.find(thread => thread.key === entry.key)?.links.includes(note.id)) throw new Error(msg('changed'));
        const reservation = data.adoptions.find(item => item.marker.id === marker.id);
        // Do not invalidate an interrupted save or relocate an existing Markdown note.
        if (reservation && !reservation.complete) throw new Error(msg('changed'));
        if (!reservation && marker.bookFolder !== book.sourceFolder) {
            changes.markerFolder = captureDestination(plugin, book.id).markerFolder;
        }
    }
    if (anchor && !locatePassage(await readScene(plugin.app, note.file), anchor)) throw new Error(msg('ambiguousPassage'));
    await plugin.markerStore.update(marker, changes);
}

class SetupDialog extends ErtModal {
    constructor(private plugin: RadialTimelinePlugin, private entry: Entry, private note: Note, private text: string) {
        super(plugin.app);
    }
    onOpen() {
        const moving = this.note !== this.entry.source;
        const anchor = this.entry.marker?.anchor;
        const match = anchor && locatePassage(this.text, anchor);
        this.applyShell({ size: 'md', zoned: true });
        const action = msg(moving ? 'moveSetup' : 'reanchor');
        this.mountHeader({ title: action });
        const body = this.createBody();
        body.createEl('strong', { text: this.note.file.basename });
        if (anchor) body.createEl('blockquote', { text: anchor.excerpt });
        const actions = this.createFooter().actions;
        const save = async (next?: PassageAnchor) => {
            try {
                await repairSetup(this.plugin, this.entry, this.note, next);
                this.close();
            } catch (error) { new Notice(describeError(error)); }
        };
        new ButtonComponent(actions).setButtonText(msg('cancel')).onClick(() => this.close());
        if (match || !anchor) {
            if (match) body.createEl('p', { text: msg('samePassage') });
            new ButtonComponent(actions).setCta().setButtonText(action).onClick(() => save(anchor));
            return;
        }
        body.createEl('p', { text: msg('selectPassage') });
        const prose = setAccessibleLabel(body.createEl('textarea', { cls: 'ert-designer-passage' }), msg('selectPassage'));
        prose.readOnly = true;
        prose.value = this.text;
        if (moving) new ButtonComponent(actions).setButtonText(msg('useScene')).onClick(() => save());
        new ButtonComponent(actions).setCta().setButtonText(action).onClick(() => {
            const next = capturePassage(this.text, prose.selectionStart, prose.selectionEnd);
            if (!next) { new Notice(msg('selectPassage')); return; }
            void save(next);
        });
    }
}

export async function openSetupDialog(plugin: RadialTimelinePlugin, entry: Entry, note: Note) {
    new SetupDialog(plugin, entry, note, await readScene(plugin.app, note.file)).open();
}
