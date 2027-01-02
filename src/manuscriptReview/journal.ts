import type { App } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { sha256Hex } from '../utils/sha256';
import { castField, directory, validCast, verifiedCast } from './cast';
import { readFrontmatterText, frontmatterValues } from '../utils/frontmatterText';
import { normalizeFrontmatterKeys } from '../utils/frontmatter';
import { clockImpact, type Impact } from './clockImpact';
import { checkedEdit, validDate, planProperty, validSpan, type Change, type Selection } from './duration';
import { contextOf, editing, inspect, matches, sameBook, scopedFiles, type Inspection, type Row, type Scope } from './inspect';

interface SavedEdit extends Change { writtenAt?: number }
interface RecordV1 {
    schemaVersion: 1;
    book: Scope;
    pending: Selection[];
    history: SavedEdit[];
}

export class ReviewStore {
    readonly key: string;
    private previous: string;
    private data: RecordV1;
    get pending(): readonly Selection[] { return this.data.pending; }
    get history(): readonly SavedEdit[] { return this.data.history; }

    constructor(private app: App, book: Scope) {
        this.key = 'radial-timeline:review:' + sha256Hex(JSON.stringify(book));
        const raw = app.loadLocalStorage(this.key) as RecordV1 | null;
        this.previous = JSON.stringify(raw);
        if (raw != null && (raw.schemaVersion !== 1 || raw.book?.folder !== book.folder || raw.book?.id !== book.id ||
            !Array.isArray(raw.pending) || !Array.isArray(raw.history) ||
            ![...raw.history, ...raw.pending].every(item => item && typeof item.path === 'string' &&
                typeof item.value === 'string' && (item.cast ? Array.isArray(item.cast) && item.cast.length && item.cast.every(validCast) : item.when === true ? validDate(item.value) : validSpan(item.value)) && typeof item.before === 'string' && typeof item.context === 'string') ||
            !raw.history.every(item => typeof item.original === 'string' && typeof item.replacement === 'string' &&
                typeof item.after === 'string' && Number.isInteger(item.offset)))) throw new Error('Invalid review history');
        this.data = raw ?? { schemaVersion: 1, book, pending: [], history: [] };
    }

    current(): boolean { return JSON.stringify(this.app.loadLocalStorage(this.key)) === this.previous; }

    /** A failed/missing journal or another session's changes stop all writes. */
    save(pending: readonly Selection[], history: readonly SavedEdit[] = this.history): void {
        if (!this.current()) throw new Error('Review changed');
        const next = { ...this.data, pending: [...pending], history: [...history] };
        this.app.saveLocalStorage(this.key, next);
        const encoded = JSON.stringify(next);
        if (JSON.stringify(this.app.loadLocalStorage(this.key)) !== encoded) throw new Error('Review not saved');
        this.data = next;
        this.previous = encoded;
    }

    /** Interrupted between process and readback. Retain a matching result for explicit undo. */
    reconcile(rows: Row[]): void {
        const applied = new Set<Selection>();
        const history = this.history.filter(item => {
            const row = rows.find(r => r.path === item.path);
            if (!row || row.identity !== item.id || row.duplicate || row.editing) return true;
            const actual = sha256Hex(row.content);
            if (actual === item.after && item.writtenAt === undefined) {
                this.pending.filter(p => p.path === item.path && p.before === item.before && p.value === item.value)
                    .forEach(p => applied.add(p));
            }
            return actual !== item.before || item.writtenAt !== undefined;
        });
        if (history.length !== this.history.length || applied.size) this.save(this.pending.filter(p => !applied.has(p)), history);
    }
}

export interface Target { change: SavedEdit; undo: boolean; revision: number; impact?: Impact }

function timingTarget(row: Row, change: Change, book: Inspection, undo: boolean): Target | null {
    const target = { change, undo, revision: row.revision };
    if (!change.when && !change.cast?.[0].place) return target;
    if (!undo && change.when && (row.readsOn?.world || row.timeZoneProblem)) return null;
    const content = checkedEdit(row.content, change, book.mapping, undo);
    const text = content && readFrontmatterText(content);
    if (!text) return null;
    const fields = normalizeFrontmatterKeys(frontmatterValues(text), book.mapping);
    const impact = clockImpact(book.plugin, book.scope.folder, book.rows, book.rows.indexOf(row), fields);
    if (!undo) {
        if (change.impact !== impact.stamp) return null;
        change.afterContext = contextOf(book.plugin, row.file, fields);
    } else if (contextOf(book.plugin, row.file, fields) !== change.context) return null;
    return { ...target, impact };
}
export function preview(row: Row | undefined, pick: Selection, book: Inspection): Target | null {
    if (book.failures.length || !matches(row, pick, false, !!pick.cast)) return null;
    const change = planProperty(row.content, pick, book.mapping);
    return change ? timingTarget(row, change, book, false) : null;
}

export function restoreTarget(row: Row | undefined, item: SavedEdit, book: Inspection): Target | null {
    if (book.failures.length || !matches(row, item, true, !!item.cast) || (item.writtenAt !== undefined && item.writtenAt !== row.revision)) return null;
    return checkedEdit(row.content, item, book.mapping, true) ? timingTarget(row, item, book, true) : null;
}

export interface Outcome { applied: string[]; skipped: string[]; failed: string[]; pending: string[] }

/** File membership and revisions cover other notes that might have acquired a duplicate ID. */
function stable(plugin: RadialTimelinePlugin, scope: Scope, book: Inspection): boolean {
    if (!sameBook(plugin, scope) || book.failures.length) return false;
    const files = scopedFiles(plugin, scope);
    return files.length === book.versions.size && files.every(f => book.versions.get(f.path) === f.stat.mtime + '/' + f.stat.size);
}

/** Each note is independent. Nothing is written until a reversible record has been read back. */
export async function commitReview(plugin: RadialTimelinePlugin, scope: Scope, store: ReviewStore, targets: Target[],
    alive: () => boolean): Promise<Outcome> {
    const result: Outcome = { applied: [], skipped: [], failed: [], pending: [] };
    const { vault } = plugin.app;
    const fresh = await inspect(plugin, scope);
    for (const { change, undo, revision, impact } of targets) {
        const path = change.path;
        const row = fresh.rows.find(scene => scene.path === path);
        const safeLinks = () => {
            if (!change.cast || undo || !row) return true;
            const text = readFrontmatterText(row.content);
            const kind = change.cast[0].place ? 'Place' : 'Character';
            const field = text && castField(frontmatterValues(text), fresh.mapping, false, kind);
            return field && verifiedCast(directory(plugin.app, fresh.mapping, kind), field, path, change.cast);
        };
        const guard = () => alive() && stable(plugin, scope, fresh) && store.current() &&
            row && vault.getFileByPath(path) === row.file && row.file.stat.mtime === revision &&
            contextOf(plugin, row.file, row.frontmatter) === (undo ? change.afterContext ?? change.context : change.context) &&
            (!(change.when || change.cast?.[0].place) || (!!impact && timingTarget(row, { ...change }, fresh, undo)?.impact?.stamp === impact.stamp)) &&
            !editing(plugin, row.file, row.content) && safeLinks();
        try {
            const tracked = undo ? store.history.includes(change) :
                store.pending.some(p => p.path === path && p.value === change.value && p.before === change.before &&
                    p.when === change.when && p.impact === change.impact && JSON.stringify(p.cast) === JSON.stringify(change.cast));
            if (!tracked || !matches(row, change, undo, !!change.cast) || !guard() ||
                !checkedEdit(row.content, change, fresh.mapping, undo)) {
                result.skipped.push(path);
                continue;
            }
            if (!undo) store.save(store.pending, [...store.history, change]);
            let conflict = false;
            try {
                await vault.process(row.file, content => {
                    const next = content === row.content && guard() ? checkedEdit(content, change, fresh.mapping, undo) : null;
                    if (!next) {
                        conflict = true;
                        throw new Error('Scene changed');
                    }
                    return next;
                });
            } catch (error) {
                if (!conflict) throw error;
                if (!undo) store.save(store.pending, store.history.filter(item => item !== change));
                result.skipped.push(path);
                continue;
            }
            const written = await vault.read(row.file);
            if (row.file.path !== path || sha256Hex(written) !== (undo ? change.before : change.after)) {
                result.failed.push(path);
                continue;
            }
            const { mtime, size } = row.file.stat;
            const updated = readFrontmatterText(written);
            if (updated) row.frontmatter = normalizeFrontmatterKeys(frontmatterValues(updated), fresh.mapping);
            fresh.versions.set(path, mtime + '/' + size);
            if (undo) {
                const history = store.history.filter(item => item !== change);
                // Keep consecutive edits reversible only when the previous write led directly to this edit.
                const previous = [...history].reverse().find(item => item.path === path);
                if (previous && previous.after === change.before && previous.writtenAt === change.revision) {
                    history[history.indexOf(previous)] = { ...previous, writtenAt: mtime };
                }
                store.save(store.pending, history);
            } else store.save(store.pending.filter(p => p.path !== path),
                store.history.map(item => item === change ? { ...change, writtenAt: mtime } : item));
            result.applied.push(path);
        } catch {
            result.failed.push(path);
            break;
        }
    }
    const accounted = new Set([...result.applied, ...result.failed, ...result.skipped]);
    result.pending = targets.map(t => t.change.path).filter(path => !accounted.has(path));
    return result;
}
