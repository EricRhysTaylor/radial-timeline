import { MarkdownView, type App, type TFile } from 'obsidian';
import { authorKeyFromMappings, canonicalizeFrontmatterKey } from '../utils/frontmatter';
import { getBaseKeys } from '../utils/yamlTemplateNormalize';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { sha256Hex } from '../utils/sha256';
import type { Mapping } from './duration';

export type LinkKind = 'Character' | 'Place';
export interface CastEdit {
    place?: true;
    name: string;
    target: string;
    mode: 'alias' | 'merge';
    proof: string;
}

export interface CastField { key: string; entries: string[]; source: string }

const lower = (s: string) => s.normalize('NFC').toLowerCase();
const leaf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export function validName(s: string): boolean {
    return typeof s === 'string' && !!s && s.length <= 120 && s === s.trim() && !/[\r\n\t[\]|#^/\\:*?"<>]/.test(s)
        && !/^\.+$|\.md$|\.$/i.test(s);
}
export function validCast(edit: CastEdit): boolean {
    return !!edit && validName(edit.name) && typeof edit.target === 'string' && edit.target.split('/').every(validName) &&
        (edit.mode === 'alias' || edit.mode === 'merge') && typeof edit.proof === 'string' && (edit.place === undefined || edit.place === true);
}

export function parts(entry: string) {
    const link = /^\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]$/.exec(entry.trim());
    const target = (link?.[1] ?? entry).trim().replace(/\.md$/i, '');
    return { target, display: link?.[2]?.trim() || leaf(target) };
}

export function linkFor(edit: CastEdit): string {
    const display = edit.mode === 'alias' ? edit.name : leaf(edit.target);
    return '[[' + edit.target + (display === edit.target ? '' : '|' + display) + ']]';
}

export function castField(fields: Record<string, unknown>, mapping: Mapping, draft = false, kind: LinkKind = 'Character'): CastField | null {
    const mapped = authorKeyFromMappings(kind, mapping);
    let keys = Object.keys(fields).filter(k => canonicalizeFrontmatterKey(k, mapping) === kind);
    // The structure reader supplies an empty Character list even for an export with a custom column.
    if (draft && keys.length === 2 && keys.includes(kind) && Array.isArray(fields[kind]) && !fields[kind].length) {
        keys = keys.filter(k => k !== kind);
    }
    const source = keys[0] ?? mapped;
    const key = draft && source === kind ? mapped : source;
    const canonical = canonicalizeFrontmatterKey(key);
    if (keys.length > 1 || Object.values(mapping ?? {}).filter(t => t === kind).length > 1 ||
        canonicalizeFrontmatterKey(key, mapping) !== kind || /[\r\n]/.test(key) ||
        (canonical !== kind && (canonical !== key || getBaseKeys('Scene', DEFAULT_SETTINGS).includes(key)))) return null;
    const raw = fields[source];
    const entries = Array.isArray(raw) ? raw : raw == null || raw === '' ? [] : [raw];
    if (!entries.every((v): v is string => typeof v === 'string' && !!v.trim() && !/[\r\n]/.test(v))) return null;
    return { key, source, entries };
}

/** Match whole names, including accented words. A match in prose is never an approval. */
export function excerpt(body: string, name: string): string | undefined {
    if (!validName(name)) return;
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const found = new RegExp('(?:^|[^\\p{L}\\p{M}\\p{N}_-])' + literal + '(?![\\p{L}\\p{M}\\p{N}_-])', 'iu').exec(body);
    if (!found) return;
    const start = Math.max(0, found.index - 75);
    const end = found.index + name.length + 100;
    return (start ? '…' : '') + body.slice(start, end).replace(/\s+/g, ' ') + (body.length > end ? '…' : '');
}

/** Never retarget a path or a display alias already attached to another person. */
export function revise(entries: string[], edits: CastEdit[]): string[] | null {
    const next = [...entries];
    const named = new Set<string>();
    const destinations = new Set<string>();
    for (const edit of edits) {
        if (!validCast(edit)) return null;
        const name = lower(edit.name);
        const destination = lower(leaf(edit.target));
        if (named.has(name) || destinations.has(name) || named.has(destination)) return null;
        named.add(name);
        destinations.add(destination);
        const link = linkFor(edit);
        const matches = next.filter(s => lower(parts(s).display) === lower(edit.name));
        if (matches.length > 1 || next.includes(link)) return null;
        const before = matches[0];
        if (before) {
            const old = parts(before);
            if (lower(old.target) !== lower(edit.name) && old.target !== edit.target) return null;
            if (before.includes('#') || (old.target.includes('/') && edit.target !== old.target)) return null;
            next[next.indexOf(before)] = link;
        } else next.push(link);
    }
    return next;
}

interface PersonFile { file: TFile; character: boolean; aliases: string[]; dirty: boolean }

/** A bare name may stay unlinked. An existing target must be one unambiguous character note. */
export function directory(app: App, mapping: Mapping, type: LinkKind = 'Character') {
    const files: PersonFile[] = [];
    const byName = new Map<string, PersonFile[]>();
    const byPath = new Map<string, PersonFile[]>();
    const claims = new Map<string, Set<PersonFile>>();
    const open = new Set<string>();
    app.workspace.iterateAllLeaves(({ view }) => {
        if (view instanceof MarkdownView && view.file && view.getMode() === 'source') open.add(view.file.path);
    });
    for (const file of app.vault.getMarkdownFiles()) {
        const fm = app.metadataCache.getFileCache(file)?.frontmatter;
        const aliases: string[] = [];
        for (const [key, raw] of Object.entries(fm ?? {})) {
            if (!/^alias(?:es)?$/i.test(key)) continue;
            // A legacy scalar can list several names. Preserve literal commas in list entries.
            if (typeof raw === 'string') aliases.push(raw, ...raw.split(','));
            else if (Array.isArray(raw)) aliases.push(...raw.filter((s): s is string => typeof s === 'string'));
        }
        const key = Object.keys(fm ?? {}).find(k => lower(k) === 'class' || mapping?.[k] === 'Class');
        const kind: unknown = key && fm?.[key];
        const person = { file, aliases, character: (Array.isArray(kind) ? kind : [kind]).some(c => typeof c === 'string' && lower(c) === lower(type)),
            dirty: open.has(file.path) };
        files.push(person);
        const keyName = lower(file.basename);
        const keyPath = lower(file.path.slice(0, -3));
        byName.set(keyName, [...(byName.get(keyName) ?? []), person]);
        byPath.set(keyPath, [...(byPath.get(keyPath) ?? []), person]);
        for (const alias of aliases) {
            const id = lower(alias.trim());
            const owners = claims.get(id) ?? new Set<PersonFile>();
            owners.add(person);
            claims.set(id, owners);
        }
    }
    const proof = (name: string, target: string, field: CastField, path: string): string | null => {
        if (!validName(name) || !target.split('/').every(validName)) return null;
        const qualified = target.includes('/');
        const matches = (qualified ? byPath : byName).get(lower(target)) ?? [];
        const person = matches[0];
        if (matches.length > 1 || (qualified && !person) || (person && (!person.character || person.dirty))) return null;
        const resolved = app.metadataCache.getFirstLinkpathDest(target, path);
        if ((resolved?.path ?? null) !== (person?.file.path ?? null)) return null;
        const alias = lower(name);
        const canonical = lower(leaf(target));
        if ([alias, canonical].some(id => [...(claims.get(id) ?? [])].some(owner => owner !== person))) return null;
        if (alias !== canonical && byName.get(alias)?.some(owner => owner.character && owner !== person)) return null;
        const file = person?.file;
        const zone: unknown = type === 'Place' && file && app.metadataCache.getFileCache(file)?.frontmatter?.['Time zone'];
        return sha256Hex(JSON.stringify([field, mapping, name, target, file?.path, file?.stat.mtime, file?.stat.size, person?.aliases, ...(type === 'Place' ? [type, zone] : [])]));
    };
    const profiles = files.filter(p => p.character).map(({ file }) => {
        const shared = byName.get(lower(file.basename))!.length > 1;
        return { path: file.path, target: shared ? file.path.slice(0, -3) : file.basename };
    });
    return { proof, profiles, type };
}

export function verifiedCast(index: ReturnType<typeof directory>, field: CastField, path: string, edits: CastEdit[]): boolean {
    return edits.length > 0 && edits.every(e => validCast(e) && !!e.place === (index.type === 'Place') && e.proof === index.proof(e.name, e.target, field, path));
}
