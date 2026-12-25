import { getFrontMatterInfo, parseYaml, TFile, TFolder } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import { buildSceneRefIndex } from '../ai/references/sceneRefNormalizer';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { isPulseStamp } from '../utils/pulseUpdate';
import { isPathInExplicitFolderScope, rebaseVaultPath } from '../utils/pathScope';
import { isSceneClassFrontmatter, readSceneId } from '../utils/sceneIds';
import { systemFolderPath } from '../utils/systemFolder';
import { pulseHighlight } from '../services/pulsePassage';
import { getPulseUpdateFlag, moveUpdateTimestamps, sceneSourceRevision as digest } from './data';
import { validPhrase } from './passageExcerpt';
import { passageFindings, passageInput, pulseLinesFrom, roles, type PassageLinks, type PassageQuote, type Role } from './passageLookup';
import type { PulseLines, SceneData } from './types';
import type { Triplet } from './TripletBuilder';

const folder = systemFolderPath('Pulse', 'Passages');
const location = (path: string) => folder + '/' + digest(path) + '.json';
type Identity = { path: string; id?: string; created: number };
type Sources = Partial<Record<Role, Identity>> & { current: Identity };
type RecordV1 = {
    schemaVersion: 1;
    run: string;
    fingerprint: string;
    updated?: string;
    sources: Sources;
    links: PassageLinks;
};

function identity(file: TFile, fields: Record<string, unknown>): Identity {
    return { path: file.path, id: readSceneId(fields)?.toLowerCase(), created: file.stat.ctime };
}

function fingerprint(lines: PulseLines, stamp: unknown) {
    return digest(JSON.stringify([pulseLinesFrom(lines), stamp]));
}

function validRecord(value: unknown): value is RecordV1 {
    if (!value || typeof value !== 'object') return false;
    const record = value as Partial<RecordV1>;
    return record.schemaVersion === 1 && typeof record.run === 'string' && typeof record.fingerprint === 'string' &&
        (record.updated === undefined || typeof record.updated === 'string') &&
        !!record.sources && !Array.isArray(record.sources) && !!record.sources.current &&
        Object.entries(record.sources).every(([role, ref]) =>
            roles.some(r => r === role) && ref && typeof ref.path === 'string' && ref.path.endsWith('.md') &&
            (ref.id === undefined || typeof ref.id === 'string') && Number.isFinite(ref.created)) &&
        !!record.links && typeof record.links === 'object' && !Array.isArray(record.links) &&
        Object.values(record.links).every(links => Array.isArray(links) && links.length <= 2 &&
            links.every(ref => ref && (ref.linker === undefined || typeof ref.linker === 'string') && roles.includes(ref.scene) && validPhrase(ref.quote) && typeof ref.context === 'string'));
}

export type SavedPassages = {
    record: RecordV1;
    files: Partial<Record<Role, TFile>>;
    findings: ReturnType<typeof passageFindings>;
    version: string;
    analysisModel?: string;
    liveLinks?: PassageLinks;
};

/** Single source of truth for passage links that can actually open in the editor. */
export function activeLinks(saved: SavedPassages, key: string): PassageQuote[] {
    return (saved.liveLinks ?? saved.record.links)[key] ?? [];
}

/** Only the plugin's passage files are writable here. Queue short disk operations, never provider calls. */
export class PulsePassageStore {
    private tail = Promise.resolve();
    private unavailable = new Set<string>();
    private readonly vault: RadialTimelinePlugin['app']['vault'];
    constructor(private plugin: RadialTimelinePlugin) {
        const { vault } = plugin.app;
        this.vault = vault;
        plugin.registerEvent(vault.on('rename', (file, old) => {
            if (file instanceof TFolder || old.endsWith('.md')) {
                this.rebase(old, file instanceof TFolder || file.path.endsWith('.md') ? file.path : undefined);
                if (moveUpdateTimestamps(plugin.settings, old, file.path)) void plugin.saveSettings();
            }
        }));
        plugin.registerEvent(vault.on('delete', file => {
            if (file instanceof TFolder || file.path.endsWith('.md')) this.rebase(file.path);
        }));
    }

    private queue<T>(work: () => Promise<T>) {
        const task = this.tail.then(work);
        this.tail = task.then(() => undefined, () => undefined);
        return task;
    }

    private async read(file: TFile) {
        const text = await this.vault.read(file);
        const parsed: unknown = JSON.parse(text);
        if (!validRecord(parsed) || location(parsed.sources.current.path) !== file.path) throw new Error('Invalid passage record');
        return { record: parsed, version: digest(text) };
    }

    private async save(record: RecordV1, expected?: string, current?: () => boolean) {
        const path = location(record.sources.current.path);
        const text = JSON.stringify(record);
        const file = this.vault.getFileByPath(path);
        if (file) {
            await this.vault.process(file, previous => {
                if ((current && !current()) || (expected !== undefined && digest(previous) !== expected)) throw new Error('Superseded');
                return text;
            });
        } else {
            if (expected) throw new Error('Missing passage record');
            if (!this.vault.getFolderByPath(folder)) await this.vault.createFolder(folder);
            if (current && !current()) throw new Error('Superseded');
            await this.vault.create(path, text);
        }
        this.unavailable.delete(record.sources.current.path);
        return digest(text);
    }

    async recordRun(triplet: Triplet<SceneData>, lines: PulseLines, stamp: unknown) {
        const path = triplet.current.file.path;
        this.unavailable.add(path);
        const source = (scene: SceneData) => identity(scene.file, scene.frontmatter);
        const sources: Sources = { current: source(triplet.current) };
        if (triplet.prev) sources.previous = source(triplet.prev);
        if (triplet.next) sources.next = source(triplet.next);
        await this.queue(() => this.save({
            schemaVersion: 1, run: crypto.randomUUID(), sources, links: {}, fingerprint: fingerprint(lines, stamp),
            updated: this.plugin.settings.aiUpdateTimestamps?.[path]?.pulseUpdated
        }));
    }

    clear(path: string) {
        this.unavailable.add(path);
        return this.queue(async () => {
            const file = this.vault.getFileByPath(location(path));
            if (file) await this.plugin.app.fileManager.trashFile(file);
            this.unavailable.delete(path);
        });
    }

    private rebase(old: string, to?: string) {
        void this.queue(async () => {
            for (const file of [...(this.vault.getFolderByPath(folder)?.children ?? [])]) {
                if (!(file instanceof TFile) || !/^[a-f0-9]{64}\.json$/.test(file.name)) continue;
                try {
                    const { record, version } = await this.read(file);
                    const source = record.sources.current.path;
                    const changed = roles.filter(role => {
                        const path = record.sources[role]?.path;
                        return path && (path === old || path.startsWith(old + '/'));
                    });
                    if (!changed.length) continue;
                    if (!to && changed.includes('current')) {
                        await this.plugin.app.fileManager.trashFile(file);
                        continue;
                    }
                    for (const role of changed) {
                        const target = record.sources[role];
                        if (to && target) target.path = rebaseVaultPath(target.path, old, to);
                        else {
                            delete record.sources[role];
                            for (const key of Object.keys(record.links)) {
                                record.links[key] = record.links[key].filter(ref => ref.scene !== role);
                            }
                        }
                    }
                    if (source !== record.sources.current.path) {
                        await this.save(record, '');
                        await this.plugin.app.fileManager.trashFile(file);
                    } else await this.save(record, version);
                } catch {
                    // A broken or conflicted sidecar must not prevent the rest from moving.
                    continue;
                }
            }
        });
    }

    private fields(raw: string) {
        const info = getFrontMatterInfo(raw);
        const fields: unknown = info.exists ? parseYaml(info.frontmatter) : null;
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Missing scene metadata');
        const normalized = normalizeFrontmatterKeys(fields as Record<string, unknown>, getActiveFrontmatterMappings(this.plugin.settings));
        if (!isSceneClassFrontmatter(normalized)) throw new Error('Not a scene');
        return normalized;
    }

    private bookIndex() {
        const { settings, app } = this.plugin;
        const mappings = getActiveFrontmatterMappings(settings);
        return buildSceneRefIndex(this.vault.getMarkdownFiles().flatMap(file => {
            if (!isPathInExplicitFolderScope(file.path, settings.sourcePath)) return [];
            const fm = app.metadataCache.getFileCache(file)?.frontmatter;
            const sceneId = fm && readSceneId(mappings ? normalizeFrontmatterKeys(fm, mappings) : fm);
            return sceneId ? [{ sceneId, path: file.path }] : [];
        }));
    }

    private matches(target: Identity, file: TFile, index: ReturnType<typeof buildSceneRefIndex>) {
        if (target.path !== file.path || !isPathInExplicitFolderScope(file.path, this.plugin.settings.sourcePath)) return false;
        return target.id ? index.bySceneId.get(target.id)?.path === file.path
            : file.stat.ctime === target.created && !index.byPath.has(file.path.toLowerCase());
    }

    /** Read the active book only. Older runs have no trustworthy neighbor identities. */
    async scanBook(current: () => boolean) {
        await this.tail;
        const index = this.bookIndex();
        const bodies = new Map<TFile, string>();
        const saved: SavedPassages[] = [];
        let skipped = 0;
        const settings = this.plugin.settings;
        const mappings = getActiveFrontmatterMappings(settings);
        const files = this.vault.getMarkdownFiles()
            .filter(file => isPathInExplicitFolderScope(file.path, settings.sourcePath))
            .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
        for (const file of files) {
            if (!current()) break;
            const fm = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
            if (!fm) continue;
            const fields = normalizeFrontmatterKeys(fm, mappings);
            if (!isSceneClassFrontmatter(fields)) continue;
            const lines = pulseLinesFrom(fields);
            if (!passageFindings(lines).length) continue;
            try {
                const entry = await this.load(file, lines, settings.showFullTripletAnalysis ?? true, index, bodies);
                if (entry.findings.length) saved.push(entry);
                else skipped++;
            } catch {
                // An ambiguous ID or a changed note should not block the remaining scenes.
                skipped++;
            }
        }
        return { saved, skipped };
    }

    async load(file: TFile, lines: PulseLines, full: boolean, snapshot?: ReturnType<typeof buildSceneRefIndex>,
        bodies = new Map<TFile, string>()): Promise<SavedPassages> {
        await this.tail;
        const path = file.path;
        let raw = bodies.get(file);
        if (raw === undefined) {
            raw = await this.vault.read(file);
            bodies.set(file, raw);
        }
        const fields = this.fields(raw);
        const fingerprintNow = fingerprint(pulseLinesFrom(fields), getPulseUpdateFlag(fields));
        if (fingerprintNow !== fingerprint(lines, getPulseUpdateFlag(fields))) throw new Error('Pulse changed');
        const sidecar = this.vault.getFileByPath(location(path));
        let saved: { record: RecordV1; version: string } | undefined;
        let version = '';
        if (sidecar) {
            const rawSidecar = await this.vault.read(sidecar);
            version = digest(rawSidecar);
            try {
                const parsed: unknown = JSON.parse(rawSidecar);
                if (validRecord(parsed) && location(parsed.sources.current.path) === sidecar.path) {
                    saved = { record: parsed, version };
                }
            } catch {
                // Treat damaged JSON as unverified so the current scene can be relinked cleanly.
            }
        }
        const index = snapshot ?? this.bookIndex();
        const current = identity(file, fields);
        if (!this.matches(current, file, index)) throw new Error('Ambiguous source');
        const updated = this.plugin.settings.aiUpdateTimestamps?.[path]?.pulseUpdated;
        const verified = saved && (!updated || !saved.record.updated || saved.record.updated === updated) &&
            !this.unavailable.has(path) && saved.record.fingerprint === fingerprintNow &&
            this.matches(saved.record.sources.current, file, index);
        const record: RecordV1 = saved && verified ? saved.record : {
            schemaVersion: 1, run: crypto.randomUUID(), sources: { current }, links: {}, updated, fingerprint: fingerprintNow
        };
        const files: SavedPassages['files'] = { current: file };
        if (full) for (const role of ['previous', 'next'] as const) {
            const target = record.sources[role];
            const candidate = target && this.vault.getFileByPath(target.path);
            if (target && candidate && candidate !== file && this.matches(target, candidate, index)) files[role] = candidate;
        }
        const findings = passageFindings(lines).filter(item => files[item.scene]);
        const liveLinks: PassageLinks = {};
        const verifiedBodies = new Map<Role, string | null>([['current', raw]]);
        for (const finding of findings) {
            const stored = record.links[finding.key];
            if (!stored?.length) continue;
            const live: PassageQuote[] = [];
            for (const ref of stored) {
                const target = files[ref.scene];
                const source = record.sources[ref.scene];
                if (!target || !source) continue;
                let text = verifiedBodies.get(ref.scene);
                if (text === undefined) {
                    try {
                        let candidateRaw = bodies.get(target);
                        if (candidateRaw === undefined) {
                            candidateRaw = await this.vault.read(target);
                            bodies.set(target, candidateRaw);
                        }
                        const targetFields = this.fields(candidateRaw);
                        text = source.id === readSceneId(targetFields)?.toLowerCase() ? candidateRaw : null;
                    } catch {
                        text = null;
                    }
                    verifiedBodies.set(ref.scene, text);
                }
                if (text && pulseHighlight(text, ref.quote, ref.context)) live.push(ref);
            }
            if (live.length) liveLinks[finding.key] = live;
        }
        const update = getPulseUpdateFlag(fields);
        // "Read by Sam" is the author's, not a model's name.
        const stamp = [update, fields['Pulse Last Updated'], fields['Beats Last Updated']].find(isPulseStamp);
        const analysisModel = stamp?.slice(stamp.indexOf(' by ') + 4);
        return { record, files, findings, analysisModel, version, liveLinks };
    }

    async verify(saved: SavedPassages, role: Role, target: TFile, content: string) {
        await this.tail;
        const source = saved.record.sources.current;
        const sidecar = this.vault.getFileByPath(location(source.path));
        const ref = saved.record.sources[role];
        const index = this.bookIndex();
        if (!saved.files.current || !sidecar || !ref) return false;
        const fields = this.fields(target === saved.files.current ? content : await this.vault.read(saved.files.current));
        const targetFields = target === saved.files.current ? fields : this.fields(content);
        if (ref.id !== readSceneId(targetFields)?.toLowerCase() || source.id !== readSceneId(fields)?.toLowerCase()) return false;
        return this.matches(source, saved.files.current, index) &&
            this.matches(ref, target, index) && !this.unavailable.has(source.path) &&
            digest(await this.vault.read(sidecar)) === saved.version &&
            fingerprint(pulseLinesFrom(fields), getPulseUpdateFlag(fields)) === saved.record.fingerprint;
    }

    async prepare(saved: SavedPassages) {
        const { files, findings, record } = saved;
        // Advance only this plan after its own write. Other plans still
        // hold their original version and cannot overwrite a newer run.
        let version = saved.version;
        let committed = record.links;
        const bodies: Partial<Record<Role, string>> = {};
        const checks: (() => boolean)[] = [];
        for (const role of roles) {
            const file = files[role];
            const source = record.sources[role];
            if (!file || !source) continue;
            const raw = await this.vault.read(file);
            const fields = this.fields(raw);
            if (source.id !== readSceneId(fields)?.toLowerCase() ||
                (role === 'current' && record.fingerprint !== fingerprint(pulseLinesFrom(fields), getPulseUpdateFlag(fields)))) {
                throw new Error('Changed scene');
            }
            const mtime = file.stat.mtime;
            checks.push(() => file.stat.mtime === mtime && this.vault.getFileByPath(source.path) === file);
            bodies[role] = raw;
        }
        const guard = async () => {
            const index = this.bookIndex();
            for (const role of roles) {
                const file = files[role];
                const source = record.sources[role];
                if (file && (!source || !this.matches(source, file, index) || await this.vault.read(file) !== bodies[role])) return false;
            }
            const file = this.vault.getFileByPath(location(record.sources.current.path));
            return (file ? digest(await this.vault.read(file)) : '') === version && checks.every(check => check());
        };
        return {
            input: passageInput(findings, bodies), guard,
            commit: (links: PassageLinks, current: () => boolean, linker?: string) => this.queue(async () => {
                if (!await guard() || !current()) return false;
                const merged = { ...committed };
                for (const finding of findings) {
                    // An invalid quotation does not invalidate a previous verified match.
                    const replacement = links[finding.key];
                    if (replacement?.length) {
                        merged[finding.key] = linker ? replacement.map(ref => ({ ...ref, linker })) : replacement;
                    }
                }
                version = await this.save({ ...record, links: merged }, version, () => current() && checks.every(check => check()));
                committed = merged;
                return true;
            })
        };
    }
}
