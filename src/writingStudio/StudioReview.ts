/// <reference lib="dom.iterable" />
import { hasDesktopFeatures } from '../platform/nodeModules';
import { App, Component, Menu, Notice, Platform, TFile, setIcon, getFrontMatterInfo } from 'obsidian';
import { canShareSceneText, hasCommunityConnection, normalizeCommunityShareSettings } from '../communityShare/communityShareSettings';
import { isOpaqueSceneId } from '../utils/sceneIds';
import { stripEditorialistReviewBlocks } from '../utils/manuscriptSanitize';
import { setAccessibleLabel, setTooltip } from '../utils/domTooltip';
import { action, markDialog, passDialog, previewDialog, removeDialog, summaryDialog, type RevisionActions } from './reviewDialogs';
import { checkSource, type CheckedItem } from './reviewSource';
import { numberPass, reviewReference, firstRevision, summarizePass, type ReviewPass, decided, decisionFor, isClosed, type ReviewMark, type StudioItem, type MarkKind, type Passage } from './reviewModel';
import { dockedBar, passageBar } from './passageBar';
import { proseMap } from './reviewRanges';
import { editorialist, label, report, ReviewConflict, ReviewStore } from './reviewStore';
import type { StudioBook, StudioScene } from './studioModel';
import type RadialTimelinePlugin from '../main';
import { threadDialog } from './threadDialog';
import { threadOwner } from './threadModel';
import { followDialog, readerDialog, readerService, type Guard } from './readerReview';
import { aiDialog, matchesAiTarget } from './aiReview';
import { importWord, wordDialog } from './wordReview';

interface ReviewHost {
    plugin: RadialTimelinePlugin;
    text: HTMLElement;
    head: HTMLElement;
    details: HTMLElement;
    book: () => StudioBook | null;
    folder: () => string;
    current: () => number;
    enabled: () => boolean;
    visible: () => ReadonlySet<number>;
    prose: (index: number) => HTMLElement | undefined;
    refresh: () => void;
    jump: (index: number) => void;
    panel: (open: boolean) => void;
}

// Only the isolated Community TEST builder may opt into reader questions.
declare const __RT_STUDIO_READERS__: boolean;
const allowReaders = typeof __RT_STUDIO_READERS__ !== 'undefined' && __RT_STUDIO_READERS__;

type MenuEntry = [string, string, () => void];

function menuButton(parent: HTMLElement, key: string, icon: string, populate: (menu: Menu) => void, showText = false) {
    const button = action(parent, key, () => {
        const menu = new Menu();
        populate(menu);
        const rect = button.getBoundingClientRect();
        button.setAttribute('aria-expanded', 'true');
        menu.onHide(() => button.setAttribute('aria-expanded', 'false'));
        menu.showAtPosition({ x: rect.right, y: rect.bottom, left: true }, button.ownerDocument);
    });
    button.setAttribute('aria-haspopup', 'menu');
    button.addClass(showText ? 'ert-review-menu-label' : 'ert-review-icon');
    setIcon(button, icon);
    if (showText) return button.createSpan({ text: label(key) });
    setAccessibleLabel(button, label(key));
    setTooltip(button, label(key));
    return button;
}

function moreButton(parent: HTMLElement, key: string, entries: MenuEntry[]) {
    menuButton(parent, key, 'ellipsis', menu => {
        for (const [name, icon, run] of entries) menu.addItem(item => item.setTitle(label(name)).setIcon(icon).onClick(run));
    });
}

const blank = { quote: '', prefix: '', suffix: '' };

export class StudioReview extends Component {
    private active = '';
    private tag = '';
    private local = false;
    private closed = false;
    private sending = false;
    private attaching = '';
    private toolbar?: HTMLElement;
    private highlights: Range[] = [];
    private pins: HTMLElement[] = [];
    private invalid = new Set<string>();
    private pendingFocus?: string;
    private syncing = false;
    private timer = 0;
    private revealActive = false;
    private store: ReviewStore;
    private ready?: Promise<void>;

    constructor(private app: App, private host: ReviewHost, id: string) {
        super();
        this.store = new ReviewStore(app, id);
    }

    onload() {
        const doc = this.host.text.ownerDocument;
        if (allowReaders) {
            this.registerDomEvent(this.host.text.win, 'focus', () => { void this.checkReaders(); });
            this.registerInterval(window.setInterval(() => { void this.checkReaders(); }, 300000));
        }
        this.register(() => { window.clearTimeout(this.readerTimer); window.clearTimeout(this.readerRefresh); this.readerCheck++; });
        this.registerDomEvent(doc, 'selectionchange', () => {
            if (!this.host.enabled()) return;
            window.clearTimeout(this.timer);
            this.timer = window.setTimeout(() => this.selection(), 180);
        });
        this.registerDomEvent(doc, 'keydown', (event: KeyboardEvent) => {
            if (event.key === 'Escape') { window.clearTimeout(this.timer); this.dismiss(); this.attaching = ''; }
        });
        this.registerDomEvent(this.host.text.parentElement!, 'scroll', () => this.dismiss());
        this.registerDomEvent(this.host.text.win, 'resize', () => this.dismiss());
        this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => {
            if (this.host.enabled() && leaf?.view.containerEl.contains(this.host.text)) void this.sync();
            else this.dismiss();
        }));
        this.register(() => { this.clear(); window.clearTimeout(this.timer); });
        // Another window or Sync wrote this book's review file: read it, so the next
        // action here starts from what is on disk instead of being refused.
        this.store.onReload = () => {
            // The note waiting for a new passage may have been removed or sent there.
            if (this.attaching && !this.canMove(this.attaching)) { this.dismiss(); this.attaching = ''; }
            if (this.host.enabled()) this.host.refresh();
        };
        const reread = (file: { path: string }) => {
            // SAFE: a failed background reread is silent; the next write still checks the file and refuses
            if (file.path === this.store.path) void this.store.reloadIfChanged().catch(() => undefined);
        };
        this.registerEvent(this.app.vault.on('modify', reread));
        this.registerEvent(this.app.vault.on('create', reread));
        void this.loadBook();
    }

    private loadBook() {
        this.ready = this.readBook();
        return this.ready;
    }

    private async readBook() {
        try {
            await this.store.open();
            this.host.refresh();
            await this.sync();
        } catch (error) { report(error); }
    }

    private dismiss() {
        this.toolbar?.remove();
        this.toolbar = undefined;
    }

    clear() {
        this.dismiss();
        this.clearMarks();
    }

    private clearMarks() {
        const registry = this.host.text.ownerDocument.defaultView?.CSS.highlights;
        const highlight = registry?.get('ert-studio-mark');
        for (const range of this.highlights) highlight?.delete(range);
        this.highlights = [];
        for (const pins of this.pins) pins.remove();
        this.pins = [];
    }

    private indexedBook?: StudioBook;
    private scenes = new Map<string, StudioScene | undefined>();

    private sceneFor(mark: ReviewMark) {
        const book = this.host.book();
        if (!book) return;
        if (this.indexedBook !== book) {
            this.indexedBook = book;
            this.scenes.clear();
            for (const scene of book.scenes) if (scene.sceneId) {
                this.scenes.set(scene.sceneId, this.scenes.has(scene.sceneId) ? undefined : scene);
            }
        }
        return this.scenes.get(mark.sceneId);
    }

    private ordered() {
        return [...(this.store.pass?.marks ?? [])].sort((a, b) => {
            const ai = this.sceneFor(a)?.index ?? Infinity;
            const bi = this.sceneFor(b)?.index ?? Infinity;
            return ai === bi ? a.position - b.position : ai - bi;
        });
    }

    paint() {
        this.clearMarks();
        if (!this.host.enabled()) return;
        const host = this.host;
        const win = host.text.ownerDocument.defaultView;
        if (!win) return;
        const marked = win.CSS.highlights.get('ert-studio-mark') ?? new win.Highlight();
        win.CSS.highlights.set('ert-studio-mark', marked);
        const { numbers, open } = numberPass(this.ordered());
        const scenes = host.book()?.scenes ?? [];
        const target = this.pendingFocus && this.store.pass?.marks.find(m => m.id === this.pendingFocus);
        if (target) {
            const scene = this.sceneFor(target);
            if (scene) this.scrollToMark(target, scene);
        }
        const current = host.current();
        const visible = host.visible();
        for (const scene of scenes) {
            if (Math.abs(scene.index - current) > 1 && !visible.has(scene.index)) continue;
            const prose = host.prose(scene.index);
            const marks = open.filter(mark => this.sceneFor(mark) === scene && mark.quote);
            if (!prose || !marks.length) continue;
            const map = proseMap(prose);
            const origin = prose.getBoundingClientRect().top;
            const groups = new Map<number, ReviewMark[]>();
            let last = -Infinity;
            for (const mark of marks) {
                const range = map.rangeFor(mark);
                if (!range) { this.invalid.add(mark.id); continue; }
                this.invalid.delete(mark.id);
                this.highlights.push(range);
                marked.add(range);
                const y = (range.getClientRects()[0]?.top ?? origin) - origin;
                if (y - last >= 26) last = y;
                const group = groups.get(last) ?? [];
                group.push(mark);
                groups.set(last, group);
            }
            const pins = prose.createDiv({ cls: 'ert-review-pins' });
            this.pins.push(pins);
            groups.forEach((group, y) => {
                const mark = group[0];
                const num = numbers.get(mark);
                const button = pins.createEl('button', { text: group.length > 2 ? num + ' +' + (group.length - 1) : group.length > 1 ? group.map(m => numbers.get(m)).join(' · ') : String(num) });
                button.style.setProperty('--ert-review-y', y + 'px'); // SAFE: measured position of the passage.
                const preview = group.map(m => label(m.kind) + ' · ' + (m.note || m.replacement || m.quote)).join('\n');
                setAccessibleLabel(button, preview);
                setTooltip(button, preview);
                button.toggleClass('is-active', group.some(m => m.id === this.active));
                button.onclick = () => {
                    const index = group.findIndex(m => m.id === this.active);
                    this.focus(group[(index + 1) % group.length], true);
                };
            });
        }
    }

    private selected() {
        const selection = this.host.text.ownerDocument.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        const range = selection.getRangeAt(0);
        const el = range.startContainer.instanceOf(HTMLElement) ? range.startContainer : range.startContainer.parentElement;
        const prose = el?.closest<HTMLElement>('.ert-studio__prose');
        if (!prose || !this.host.text.contains(prose) || !prose.contains(range.endContainer)) return;
        const scene = this.host.book()?.scenes[Number(prose.parentElement?.dataset.sceneIndex)];
        if (!scene) return;
        const map = proseMap(prose);
        const anchor = map.capture(range);
        if (!anchor) return;
        return { scene, anchor, range, position: map.text.indexOf(anchor.quote, Math.max(0, map.text.indexOf(anchor.prefix + anchor.quote))) };
    }

    private selection() {
        this.dismiss();
        if (!this.host.enabled() || !this.store.pass || (this.store.pass.finishedAt !== undefined && !this.attaching)) return;
        const selected = this.selected();
        if (!selected) return;
        const { scene, anchor, range, position } = selected;
        const box = range.getBoundingClientRect();
        const pane = this.host.text.parentElement!.getBoundingClientRect();
        const top = Math.max(pane.top, this.host.head.getBoundingClientRect().bottom);
        if (!box.height || box.bottom <= top || box.top >= pane.bottom) return;
        const doc = this.host.text.ownerDocument;
        const bar = setAccessibleLabel(doc.win.createDiv({ cls: 'ert-review-bar', attr: { role: 'toolbar' } }), label('selection'));
        doc.body.appendChild(bar);
        this.toolbar = bar;
        bar.onmousedown = event => event.preventDefault();
        if (this.attaching) {
            action(bar, 'attach', () => {
                const id = this.attaching;
                this.dismiss();
                if (!this.validScene(scene)) return;
                void this.reattach(id, { ...anchor, position, sceneId: scene.sceneId, path: scene.path }).catch(report);
            }, true);
        } else {
            for (const [kind, icon] of [['comment', 'message-square'], ['question', 'circle-help'], ['edit', 'pencil'], ['reference', 'bookmark']] as const) {
                const button = action(bar, kind, () => this.compose(scene, kind, anchor, position));
                setIcon(button, icon);
                button.createSpan({ text: label(kind) });
            }
        }
        const cancel = action(bar, 'cancel', () => { this.dismiss(); this.attaching = ''; });
        setIcon(cancel, 'x');
        cancel.addClass('ert-review-dismiss');
        setAccessibleLabel(cancel, label('cancel'));
        setTooltip(cancel, label('cancel'));
        const bounds = { top, bottom: Math.min(pane.bottom, bar.win.innerHeight), left: Math.max(0, pane.left), right: Math.min(pane.right, bar.win.innerWidth) };
        const width = bounds.right - bounds.left - 16;
        if (!this.attaching && bar.scrollWidth > width) {
            for (const button of bar.querySelectorAll<HTMLButtonElement>('button:not(.ert-review-dismiss)')) {
                const text = button.textContent ?? '';
                button.querySelector('span')?.remove();
                setAccessibleLabel(button, text);
                setTooltip(button, text);
            }
        }
        bar.style.setProperty('--ert-review-width', width + 'px'); // SAFE: constrain controls to the reading pane.
        const { x, y } = (Platform.isMobile ? dockedBar : passageBar)(box, bounds, bar.offsetWidth, bar.offsetHeight);
        bar.style.setProperty('--ert-review-x', x + 'px'); // SAFE: place the toolbar beside the selection, or docked on a tablet.
        bar.style.setProperty('--ert-review-y', Math.max(8, y) + 'px'); // SAFE: keep it in the viewport.
    }

    private validScene(scene: StudioScene): boolean {
        if (scene.sceneId && isOpaqueSceneId(scene.sceneId) && this.host.book()?.scenes.filter(s => s.sceneId === scene.sceneId).length === 1) return true;
        new Notice(label('invalid'));
        return false;
    }

    private compose(scene: StudioScene, kind: MarkKind, anchor: Passage = blank, position = 0) {
        this.dismiss();
        if (!this.validScene(scene) || !scene.sceneId) return;
        this.edit({ id: crypto.randomUUID(), sceneId: scene.sceneId, path: scene.path, kind, ...anchor,
            position, tags: [], note: '', replacement: '', resolved: false });
    }

    private async requireWithdrawn(mark: ReviewMark) {
        if (!mark.readerShares?.length) return;
        const list = await this.readerService().list();
        if (mark.readerShares.some(s => s.project !== list.project_id || list.questions.some(q => q.id === s.id))) {
            throw new Error(label('withdrawFirst'));
        }
    }

    private edit(mark: ReviewMark) {
        this.host.text.ownerDocument.getSelection()?.removeAllRanges();
        const pass = this.store.pass;
        if (!pass) return;
        const baseline = pass.marks.find(m => m.id === mark.id);
        markDialog(this.app, mark, async (next, retry) => {
            if (this.sending) throw new Error(label('busy'));
            if (baseline && next.kind === 'reference' && baseline.kind !== 'reference') {
                await this.requireWithdrawn(baseline);
                if (this.sending) throw new Error(label('busy'));
            }
            await this.store.saveMark(pass.id, baseline, next, retry);
            this.active = next.id;
            this.revealActive = true;
            this.closed = this.local = false;
            this.tag = '';
            this.host.refresh();
        });
    }

    private async update(edit: (marks: ReviewMark[]) => void) {
        if (this.sending) throw new Error(label('busy'));
        await this.store.change(pass => edit(pass.marks));
        this.host.refresh();
    }

    /**
     * Move a note to the passage just selected, and leave attach mode. Says so when the note was removed, sent or left
     * behind in another pass meanwhile: nothing is left to move then, so that leaves attach mode too. A move that
     * failed for another reason (a save under way) keeps it, for another try.
     */
    private async reattach(id: string, place: Partial<ReviewMark>) {
        let moved = false;
        try {
            const pass = this.store.pass;
            const original = pass?.marks.find(m => m.id === id);
            if (!original || original.receipt) throw new Error(label('conflict'));
            const scene = original.sceneId;
            const shares = JSON.stringify(original.readerShares);
            if (place.sceneId && place.sceneId !== scene && original.readerShares?.length) {
                await this.requireWithdrawn(original);
            }
            await this.update(marks => {
                const mark = marks.find(m => m.id === id);
                if (this.store.pass !== pass || !mark || mark.receipt || mark.sceneId !== scene ||
                    JSON.stringify(mark.readerShares) !== shares) throw new Error(label('conflict'));
                Object.assign(mark, place);
            });
            moved = true;
        } finally {
            // A write that another window's change refused has read the file again: the note may be gone only now.
            if ((moved || !this.canMove(id)) && this.attaching === id) this.attaching = '';
        }
    }

    /** The note is still in the pass and was not sent, so it can be given a new passage. */
    private canMove(id: string): boolean {
        const mark = this.store.pass?.marks.find(m => m.id === id);
        return !!mark && !mark.receipt;
    }

    private focus(mark: ReviewMark, panel = false) {
        const scene = this.sceneFor(mark);
        if (!scene) { new Notice(label('missing')); return; }
        this.active = mark.id;
        this.pendingFocus = mark.id;
        this.revealActive = panel;
        if (panel) { this.closed = isClosed(mark); this.local = false; this.tag = ''; }
        this.host.panel(panel);
        this.host.jump(scene.index);
        this.host.refresh();
        this.scrollToMark(mark, scene);
    }

    private scrollToMark(mark: ReviewMark, scene: StudioScene) {
        this.host.text.win.requestAnimationFrame(() => {
            if (!this.host.enabled() || this.pendingFocus !== mark.id || this.host.current() !== scene.index) return;
            const prose = this.host.prose(scene.index);
            if (!prose) return;
            this.pendingFocus = undefined;
            if (!mark.quote) return;
            const range = proseMap(prose).rangeFor(mark);
            if (!range) { if (!isClosed(mark)) new Notice(label('missing')); return; }
            const main = this.host.text.parentElement!;
            main.scrollTop += range.getBoundingClientRect().top - this.host.head.getBoundingClientRect().bottom - main.clientHeight * 0.2;
        });
    }

    private async sync() {
        const bridge = editorialist(this.app);
        const pass = this.store.pass;
        if (!pass || !bridge || this.syncing || this.sending) return;
        const linked = pass.marks.filter(mark => mark.receipt);
        if (!linked.length) return;
        this.syncing = true;
        try {
            const decisions: Record<string, string> = {};
            for (const key of new Set(linked.map(m => m.receipt?.key))) {
                const group = linked.filter(m => m.receipt?.key === key);
                const receipt = group[0].receipt;
                if (receipt) Object.assign(decisions, await bridge.status(receipt, group.map(m => this.item(m))));
            }
            if (pass !== this.store.pass || !linked.some(m => decisionFor(m, decisions[m.id]) !== m.decision)) return;
            await this.update(marks => {
                for (const m of marks) if (m.receipt) m.decision = decisionFor(m, decisions[m.id]);
            });
        } catch (error) { report(error); } finally { this.syncing = false; }
    }

    private item(mark: ReviewMark): StudioItem {
        const { id, kind, sceneId, path, note, quote, tags, replacement } = mark;
        if (kind === 'reference') throw new Error(label('private'));
        return { id, kind, sceneId, path: this.sceneFor(mark)?.path ?? path, note, quote: mark.sourceQuote ?? quote, tags, replacement };
    }

    private async preflight(marks: ReviewMark[]): Promise<CheckedItem[]> {
        const checks = new Map<string, ReturnType<typeof checkSource>>();
        const rows: CheckedItem[] = [];
        for (const mark of marks) {
            const item = this.item(mark);
            const file = this.app.vault.getAbstractFileByPath(item.path);
            if (!this.sceneFor(mark) || !(file instanceof TFile) || this.invalid.has(mark.id)) {
                rows.push({ item, blocked: 'missing' });
                continue;
            }
            let check = checks.get(item.path);
            if (!check) {
                const raw = await this.app.vault.read(file);
                check = checkSource(stripEditorialistReviewBlocks(raw.slice(getFrontMatterInfo(raw).contentStart), true));
                checks.set(item.path, check);
            }
            rows.push(check(item));
        }
        return rows;
    }

    private async finish(pass: ReviewPass) {
        if (this.sending || this.store.locked) throw new Error(label('busy'));
        this.dismiss();
        this.attaching = '';
        await this.store.setFinished(pass.id, true);
        this.host.refresh();
        this.host.details.scrollTop = 0;
        const current = this.store.pass;
        if (current?.id === pass.id && this.host.enabled()) this.summary(current);
    }

    private summary(pass: ReviewPass) {
        summaryDialog(this.app, pass, this.revisions(pass), async () => {
            if (this.sending) throw new Error(label('busy'));
            await this.store.setFinished(pass.id, false);
            this.host.refresh();
            this.host.details.scrollTop = 0;
        });
    }

    get threadBusy() { return this.sending || this.store.locked; }
    get threadStore() { return this.store; }

    refreshAfterThreadWrite() {
        void this.store.reloadIfChanged().then(() => {
            if (this.host.enabled()) this.host.refresh();
        }).catch(report);
    }

    async openThread(key: string) {
        await this.ready;
        if (this.threadBusy) throw new Error(label('busy'));
        await this.store.reloadIfChanged();
        const hit = this.store.book && threadOwner(this.store.book, key);
        if (!hit || !this.sceneFor(hit.mark)) throw new Error(label('threadMissing'));
        const { pass, mark } = hit;
        if (pass === this.store.pass) {
            this.attaching = '';
            this.focus(mark, true);
        }
        this.conversation(pass, mark, key);
    }

    private conversation(pass: ReviewPass, mark: ReviewMark, key?: string) {
        threadDialog(this.app, pass, mark, this.host.folder(), key, parent => {
            if (pass !== this.store.pass || !this.host.enabled()) throw new Error(label('conflict'));
            this.ask(pass, [mark], parent);
        }, this.sharingEnabled() ? id => this.readers(pass, { mark, id }) : undefined, pass === this.store.pass, hasDesktopFeatures() && this.host.plugin.settings.enableAiSceneAnalysis === true);
    }

    private alertButton?: HTMLButtonElement;
    private feedbackLabel?: HTMLElement;

    readerAlert(location: HTMLElement) {
        if (!allowReaders) return;
        const button = location.createEl('button', { cls: 'clickable-icon ert-studio__reader-alert', attr: { type: 'button', 'data-studio-control': 'replies' } });
        button.onclick = () => {
            const pass = this.store.pass;
            if (pass) void this.readers(pass, undefined, true).catch(report);
        };
        setIcon(button, 'messages-square');
        this.alertButton = button;
        this.showUnread(this.unread, this.staleCount);
    }
    private unread = 0;
    private readerCheck = 0;
    private lastCheck = 0;
    private readerTimer = 0;

    private readerRefresh = 0;
    private staleCount = false;

    private showUnread(count: number, stale = false) {
        this.staleCount = stale;
        this.unread = count;
        if (this.alertButton) {
            this.alertButton.toggle(count > 0 || stale);
            if (count || stale) {
                const name = label(stale ? 'readerCheckFailed' : 'readerNewInbox', { count });
                const badge = this.alertButton.querySelector('span') ?? this.alertButton.createSpan();
                badge.setText(stale && !count ? '?' : String(count));
                setAccessibleLabel(this.alertButton, name);
                setTooltip(this.alertButton, name);
            }
        }
        this.feedbackLabel?.setText(count ? label('feedbackCount', { count }) : label('getFeedback'));
        this.feedbackLabel?.toggleClass('ert-reader-new', count > 0);
    }

    private async checkReaders(force = false) {
        const host = this.host;
        const active = () => host.enabled() && host.text.isShown() && !host.text.ownerDocument.hidden &&
            host.plugin.getActiveBook()?.id === this.store.id;
        if (!this.sharingEnabled() || (!force && Date.now() - this.lastCheck < 60000) || !active() ||
            !this.store.book?.passes.some(p => p.marks.some(mark => mark.readerShares?.length))) return;
        this.lastCheck = Date.now();
        const check = ++this.readerCheck;
        const connection = host.plugin.settings.communityShare?.connection?.connectionId;
        try {
            const { unread } = await this.readerService().updates();
            if (this.readerCheck === check && active() && connection === host.plugin.settings.communityShare?.connection?.connectionId) {
                this.showUnread(unread);
            }
        } catch {
            if (this.readerCheck === check && active()) this.showUnread(this.unread, true);
        }
    }

    private sharingEnabled() {
        if (!allowReaders) return false;
        const settings = normalizeCommunityShareSettings(this.host.plugin.settings.communityShare);
        return hasCommunityConnection(settings) && !settings.sharingPaused && canShareSceneText(settings);
    }

    private readerService() {
        if (!allowReaders) throw new Error(label('readerNotEnabled'));
        return readerService(this.host.plugin, this.store.id);
    }

    private async readers(pass: ReviewPass, follow?: { mark: ReviewMark; id: string }, inbox = false) {
        const book = this.host.book();
        const folder = this.host.folder();
        let owner = pass;
        const current = () => this.host.enabled() && this.host.folder() === folder &&
            this.store.pass === owner && this.host.plugin.getActiveBook()?.id === this.store.id && !this.sending;
        if (!book || !current()) throw new Error(label('sameBook'));
        const guard: Guard = {
            current,
            refresh: count => {
                if (count === undefined) {
                    window.clearTimeout(this.readerRefresh);
                    this.readerRefresh = window.setTimeout(() => {
                        this.host.plugin.communityMailbox?.studioChanged();
                        void this.checkReaders(true);
                    }, 1500);
                } else {
                    this.readerCheck++;
                    this.showUnread(count);
                }
            },
            unchanged: () => this.store.unchanged(owner),
            record: async edit => {
                if (!current()) throw new Error(label('conflict'));
                await this.update(edit);
                if (!this.store.pass || this.store.pass.id !== owner.id) throw new Error(label('conflict'));
                owner = this.store.pass;
            },
        };
        if (follow) return followDialog(this.app, pass.marks, follow.mark, follow.id, this.readerService(), guard);
        await readerDialog(this.app, book, this.ordered(), folder, this.readerService(), guard, inbox);
    }

    private ask(pass: ReviewPass, marks: ReviewMark[], parent?: string) {
        if (!hasDesktopFeatures() || this.host.plugin.settings.enableAiSceneAnalysis !== true) return;
        const book = this.host.book();
        if (!book) throw new Error(label('missing'));
        const folder = this.host.folder();
        const store = this.store;
        const sameBook = () => this.host.enabled() && this.host.folder() === folder &&
            this.host.plugin.getActiveBook()?.id === store.id && this.store === store;
        // The pass the last preview was made from. Another window's save gives the same pass a new object.
        let previewed = pass;
        const latestPass = async () => {
            await store.reloadIfChanged();
            const active = store.pass;
            if (!active || !await store.unchanged(active) || this.sending || !sameBook()) return;
            return store.book?.passes.find(p => p.id === pass.id);
        };
        aiDialog(this.host.plugin, book, pass, marks, folder, {
            sameBook,
            current: () => sameBook() && store.pass === previewed && !this.sending,
            unchanged: () => store.unchanged(previewed),
            latestPass,
            accept: async chosen => {
                const latest = await latestPass();
                if (!latest || store.pass !== latest || chosen.some(mark => {
                    const saved = latest.marks.find(m => m.id === mark.id);
                    return !matchesAiTarget(saved, mark, parent) || isClosed(saved);
                })) return false;
                previewed = latest;
                return true;
            },
            record: async entries => {
                if (!sameBook() || this.sending) throw new Error(label('busy'));
                await store.change((_, data) => {
                    const all = data.passes.find(p => p.id === pass.id)?.marks;
                    if (!all) throw new Error(label('passGone'));
                    for (const { mark, turn } of entries) {
                        const owner = all.find(m => m.id === mark.id);
                        if (!matchesAiTarget(owner, mark, parent)) throw new Error(label('conflict'));
                        const thread = owner.thread ??= [];
                        if (!thread.some(t => t.id === turn.id)) thread.push(turn);
                    }
                });
                this.host.refresh();
            },
        }, parent);
    }

    private revisions(pass: ReviewPass): RevisionActions {
        const bridge = editorialist(this.app);
        const stats = summarizePass(pass.marks);
        const actions: RevisionActions = {};
        const book = this.host.book();
        // The Word file is written with Node: Mac or PC only.
        if (book && hasDesktopFeatures() && stats.unsent.length + stats.linked.length) actions.word = () => {
            wordDialog(this.host.plugin, book, pass, this.ordered(),
                () => this.host.enabled() && this.host.book() === book && this.store.pass?.id === pass.id);
        };
        if (book && actions.word && this.host.plugin.settings.enableAiSceneAnalysis === true) actions.ai = () => this.ask(pass, this.ordered());
        if (stats.unsent.length) actions.begin = () => { void this.preview(pass.id, true).catch(report); };
        if (bridge && firstRevision(stats.linked, bridge)) {
            actions.resume = () => { void this.openRevision(pass.id).catch(report); };
        }
        return actions;
    }

    private async openRevision(owner: string, selected?: ReadonlySet<string>) {
        const bridge = editorialist(this.app);
        if (!bridge) throw new Error(label('install'));
        if (this.store.pass?.id !== owner || !this.host.enabled()) return;
        const next = firstRevision(this.ordered(), bridge, selected);
        if (!next?.receipt) { new Notice(label('none')); return; }
        await bridge.open(next.receipt, this.item(next));
    }

    private async preview(owner: string, begin = false) {
        const bridge = editorialist(this.app);
        if (!bridge) { new Notice(label('install')); return; }
        const pass = this.store.pass;
        if (!pass || this.sending || pass.id !== owner || !this.host.enabled()) return;
        const marks = summarizePass(this.ordered()).unsent;
        const folder = this.host.folder();
        const rows = await this.preflight(marks);
        // Compare by id: a reread after Sync gives the same pass a new object.
        if (this.store.pass?.id !== pass.id || this.host.folder() !== folder) throw new Error(label('conflict'));
        previewDialog(this.app, pass, rows, async selected => {
            if (this.store.pass?.id !== pass.id || this.sending || this.store.locked || this.host.folder() !== folder) throw new Error(label('conflict'));
            this.sending = true;
            const ids = new Set(selected.map(item => item.id));
            try {
                // Another window or Sync may have changed a selected note while the preview was open:
                // send only what the author saw.
                const now = this.store.pass?.marks ?? [];
                if (marks.some(m => ids.has(m.id) && JSON.stringify(now.find(c => c.id === m.id)) !== JSON.stringify(m))) {
                    throw new Error(label('noteChanged'));
                }
                const fresh = await this.preflight(marks.filter(m => ids.has(m.id)));
                if (fresh.length !== selected.length || fresh.some(({ item, blocked }, i) =>
                    blocked || item.path !== selected[i].path || item.quote !== selected[i].quote)) throw new Error(label('changed'));
                if (this.host.folder() !== folder) throw new Error(label('conflict'));
                await bridge.send({ title: pass.title, author: pass.author, items: selected, folder }, async (receipt, ids) => {
                    try {
                        const linked = await this.store.linkReceipts(pass.id, receipt, selected.filter(item => ids.includes(item.id)), marks);
                        new Notice(label('sent') + ' · ' + label(receipt.type) + ' · ' + linked);
                        if (linked < ids.length) new Notice(label('notLinked', { count: ids.length - linked }));
                    } catch { throw new Error(label('linkedFailure')); }
                });
            } finally {
                this.sending = false;
                this.host.refresh();
                void this.sync();
            }
            if (begin) {
                try { await this.openRevision(pass.id, ids); }
                catch { new Notice(label('openFailed')); }
            }
        });
    }

    render(el: HTMLElement) {
        const pass = this.store.pass;
        const book = this.store.book;
        const current = this.host.book()?.scenes[this.host.current()];
        if (!pass || !book || !current) {
            action(el, 'retry', () => { void this.loadBook(); });
            return;
        }
        const line = (parent: HTMLElement) => parent.createDiv({ cls: 'ert-review-line' });
        const reset = () => {
            this.active = this.tag = this.attaching = '';
            this.pendingFocus = undefined;
            this.closed = this.local = false;
            this.host.refresh();
            void this.sync();
        };
        const settings = (create: boolean) => passDialog(this.app, pass, create, async (title, author) => {
            if (this.sending) throw new Error(label('busy'));
            await this.store.change((p, b) => {
                if (create) {
                    b.current = crypto.randomUUID();
                    b.passes.push({ id: b.current, title, author, marks: [] });
                } else {
                    // Another window may have switched pass while this dialog was open.
                    if (p.id !== pass.id) throw new ReviewConflict();
                    Object.assign(p, { title, author });
                }
            });
            reset();
        });
        const ordered = this.ordered();
        const { numbers, open } = numberPass(ordered);
        const finished = pass.finishedAt !== undefined;
        const revisions = this.revisions(pass);
        const panel = el.createDiv({ cls: 'ert-review-pass' });
        const heading = line(panel);
        heading.createSpan({ cls: 'ert-studio__card-kicker', text: label(finished ? 'finished' : 'pass') });
        const entries: MenuEntry[] = [
            ['rename', 'settings', () => settings(false)],
            ['newPass', 'plus', () => settings(true)],
        ];
        if (!finished && open.some(m => !m.receipt && m.kind !== 'reference')) {
            entries.push(['send', 'send', () => { void this.preview(pass.id).catch(report); }]);
        }
        if (pass.marks.some(m => m.receipt)) entries.push(['sync', 'refresh-cw', () => {
            if (!editorialist(this.app)) new Notice(label('install'));
            else void this.sync();
        }]);
        if (finished && revisions.begin && revisions.resume) entries.push(['continueRevisions', 'arrow-right', revisions.resume]);
        moreButton(heading, 'passActions', entries);
        const dropdown = setAccessibleLabel(panel.createEl('select', { cls: 'dropdown ert-review-select' }), label('pass'));
        for (const p of book.passes) dropdown.createEl('option', { value: p.id, text: p.title });
        dropdown.value = pass.id;
        dropdown.onchange = () => {
            const id = dropdown.value;
            if (!this.sending) void this.store.change((_, b) => { b.current = id; }).then(reset).catch(report);
        };

        const capture = line(panel);
        el.addClass('ert-review-with-footer');
        const footer = el.createDiv({ cls: 'ert-review-footer' });
        if (finished) {
            action(capture, 'summary', () => this.summary(pass));
            if (revisions.begin) action(footer, 'begin', revisions.begin, true);
            else if (revisions.resume) action(footer, 'continueRevisions', revisions.resume, true);
        } else {
            action(capture, 'add', () => {
                const selected = this.selected();
                if (selected) this.compose(selected.scene, 'comment', selected.anchor, selected.position);
                else this.compose(current, 'comment');
            });
            action(footer, 'finish', () => { void this.finish(pass).catch(report); }, true);
        }
        this.feedbackLabel = menuButton(capture, 'getFeedback', 'chevron-down', menu => {
            if (this.sharingEnabled()) menu.addItem(item => item.setTitle(this.unread ? label('readerUnread', { count: this.unread }) : label('readers'))
                .setIcon('users').onClick(() => { void this.readers(pass).catch(report); }));
            const { ai, word } = revisions;
            if (ai) menu.addItem(item => item.setTitle(label('aiEditor')).setIcon('sparkles').onClick(ai));
            if (ai || this.sharingEnabled()) menu.addSeparator();
            if (word) menu.addItem(item => item.setTitle(label('wordExport')).setIcon('file-output').onClick(word));
            menu.addItem(item => item.setTitle(label('wordReturn')).setIcon('file-input')
                .onClick(() => importWord(this.host.plugin, this.host.folder())));
        }, true);
        this.showUnread(this.unread, this.staleCount);
        if (allowReaders && !this.readerTimer) this.readerTimer = window.setTimeout(() => {
            this.readerTimer = 0;
            void this.checkReaders();
        }, 900);

        const tags = [...new Set(pass.marks.flatMap(m => m.tags))].sort();
        if (!tags.includes(this.tag)) this.tag = '';
        const matches = (m: ReviewMark) => (!this.local || this.sceneFor(m) === current) && (!this.tag || m.tags.includes(this.tag));
        const filtered = ordered.filter(matches);
        const pending = filtered.filter(m => !isClosed(m));
        if (pass.marks.length) {
            const filters = line(el);
            filters.addClass('ert-review-scope');
            for (const closed of [false, true]) {
                const key = closed ? 'resolved' : 'open';
                const button = action(filters, key, () => { this.closed = closed; this.host.refresh(); });
                button.setAttribute('aria-pressed', String(this.closed === closed));
                button.createSpan({ text: String(closed ? filtered.length - pending.length : pending.length) });
            }
            menuButton(filters, 'filterMarks', 'list-filter', menu => {
                for (const local of [false, true]) menu.addItem(item => item.setTitle(label(local ? 'thisScene' : 'wholeBook'))
                    .setChecked(this.local === local).onClick(() => { this.local = local; this.host.refresh(); }));
                if (tags.length) {
                    menu.addSeparator();
                    for (const tag of ['', ...tags]) menu.addItem(item => item.setTitle(tag || label('allTags'))
                        .setChecked(this.tag === tag).onClick(() => { this.tag = tag; this.host.refresh(); }));
                }
            });
            const next = action(filters, 'next', () => {
                this.closed = false;
                this.focus(pending[(pending.findIndex(m => m.id === this.active) + 1) % pending.length]);
            });
            next.disabled = !pending.length;
            next.addClass('ert-review-icon');
            setIcon(next, 'arrow-down');
            setAccessibleLabel(next, label('next'));
            setTooltip(next, label('next'));
            if (this.local || this.tag) {
                const active = line(el);
                active.createSpan({ text: [this.local && label('thisScene'), this.tag].filter(Boolean).join(' · ') });
                const clear = action(active, 'clearFilter', () => { this.local = false; this.tag = ''; this.host.refresh(); });
                clear.addClass('ert-review-icon');
                setIcon(clear, 'x');
                setAccessibleLabel(clear, label('clearFilter'));
                setTooltip(clear, label('clearFilter'));
            }
        }
        const visible = this.closed ? filtered.filter(isClosed) : pending;
        if (!visible.length) el.createEl('p', { text: label(pass.marks.length ? 'noNotes' : finished ? 'noWork' : 'empty') });
        for (const mark of visible) {
            const scene = this.sceneFor(mark);
            const card = el.createDiv({ cls: 'ert-review-card' });
            card.toggleClass('is-active', mark.id === this.active);
            const head = line(card);
            const jump = action(head, 'jump', () => this.focus(mark));
            jump.empty();
            jump.addClass('ert-review-jump');
            jump.createSpan({ text: numbers.get(mark) + ' · ' + label(mark.kind) });
            jump.createSpan({ text: scene?.title ?? mark.path });
            setTooltip(jump, label('jump'));
            if (!this.closed && (!scene || this.invalid.has(mark.id))) card.createEl('strong', { text: label('missing') });
            if (mark.quote) card.createEl('blockquote', { text: mark.quote });
            if (mark.replacement) card.createDiv({ cls: 'ert-review-revised', text: mark.replacement });
            const reference = mark.kind === 'reference' ? reviewReference(mark.note) : null;
            if (mark.note) card.createDiv({ text: reference?.label ?? mark.note });
            if (mark.tags.length) card.createEl('small', { text: mark.tags.join(' · ') });
            const row = line(card);
            const resolution = () => {
                action(row, mark.resolved ? 'reopen' : mark.receipt ? 'resolveHere' : 'resolve', () => {
                    void this.update(marks => {
                        const entry = marks.find(m => m.id === mark.id);
                        if (entry) entry.resolved = !entry.resolved;
                    }).catch(report);
                }).addClass('ert-review-resolution');
            };
            if (mark.thread?.length) {
                const thread = action(row, 'thread', () => this.conversation(pass, mark));
                thread.setText(label('thread') + ' · ' + mark.thread.length);
            }
            if (mark.receipt) {
                const receipt = mark.receipt;
                head.createSpan({ text: label(mark.decision || 'linked') });
                const bridge = editorialist(this.app);
                const unavailable = bridge?.isCleaned?.(receipt) || mark.decision === 'unavailable' || mark.decision === 'cleaned' || !bridge;
                if (!unavailable) action(row, 'source', () => {
                    const bridge = editorialist(this.app);
                    if (bridge) void bridge.open(receipt, this.item(mark)).catch(report);
                    else new Notice(label('install'));
                });
                if ((unavailable || mark.resolved) && !decided(mark.decision)) resolution();
            } else {
                if (reference) action(row, 'jumpLink', () => {
                    const link = reference.target;
                    if (this.app.metadataCache.getFirstLinkpathDest(link.split('#')[0], mark.path)) void this.app.workspace.openLinkText(link, mark.path, true);
                    else new Notice(label('unavailable'));
                });
                resolution();
                const noteActions: MenuEntry[] = [['revise', 'pencil', () => this.edit(mark)]];
                if (mark.quote) noteActions.push(['newLocation', 'link', () => {
                    this.attaching = mark.id;
                    this.host.panel(false);
                    new Notice(label('relink'));
                }]);
                noteActions.push(['remove', 'trash', () => removeDialog(this.app, async () => {
                    await this.requireWithdrawn(mark);
                    if (pass !== this.store.pass) throw new Error(label('conflict'));
                    await this.update(marks => {
                        const i = marks.findIndex(m => m.id === mark.id);
                        if (i >= 0) marks.splice(i, 1);
                    });
                })]);
                moreButton(head, 'markActions', noteActions);
            }
        }
        el.appendChild(footer);
        const active = el.querySelector<HTMLElement>('.ert-review-card.is-active');
        if (active && this.revealActive) active.scrollIntoView({ block: 'nearest' });
        this.revealActive = false;
    }
}
