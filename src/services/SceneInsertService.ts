import { App, TFile, getFrontMatterInfo } from 'obsidian';
import type { RadialTimelineSettings, TimelineItem } from '../types';
import { getSceneTemplate } from '../utils/yamlTemplateNormalize';
import { generateSceneContent } from '../utils/sceneGenerator';
import { ensureSceneTemplateFrontmatter } from '../utils/sceneIds';
import { compareNatural, comparePrefixTokens, extractPrefixToken } from '../utils/prefixOrder';
import { getActiveBeatPaths } from '../utils/gossamer';
import { authorKeyFromMappings, canonicalNamesIn, getActiveFrontmatterMappings } from '../utils/frontmatter';
import { formatLocalDateKey, formatWhenDate, formatWhenForYaml } from '../utils/date';
import { escapeRegExp } from '../utils/regex';
import { fileStem } from '../utils/paths';
import { getMainPlotName } from '../utils/mainPlot';
import { applyFrontmatterEdits, formatYamlField, frontmatterValues, insertFieldEdits, readFrontmatterText, removeFieldEdit } from '../utils/frontmatterText';
import { timelineItemAct } from '../utils/acts';
import { t } from '../i18n';

export interface SceneInsertOptions {
    app: App;
    settings: RadialTimelineSettings;
    anchorFile: TFile;
    primarySubplot?: string;
    getSceneData: () => Promise<TimelineItem[]>;
    beatModel?: string;
}

export interface SceneInsertResult {
    path: string;
    filename: string;
}

export interface SceneInsertionPlan {
    anchorPath: string;
    anchorBasename: string;
    path: string;
    filename: string;
    actNumber: number;
    when: string;
    subplotLabel: string;
    yamlMode: 'Basic' | 'Advanced';
    frontmatter: string;
}

interface InsertionCandidate {
    path: string;
    itemType: 'Scene' | 'Beat';
    basename: string;
    actNumber: number;
    sourceIndex: number;
}

const NEW_SCENE_LABEL = 'New Scene';

function parentPathFor(file: TFile): string {
    return file.parent?.path ?? '';
}

function joinVaultPath(parentPath: string, filename: string): string {
    return parentPath ? `${parentPath}/${filename}` : filename;
}

function formatPrefixNumber(value: number): string {
    if (!Number.isFinite(value)) return '1';
    const fixed = value.toFixed(6).replace(/0+$/g, '').replace(/\.$/, '');
    return fixed || '1';
}

function parsePrefixNumber(prefix: string | null): number | null {
    if (!prefix) return null;
    const value = Number(prefix);
    return Number.isFinite(value) ? value : null;
}

function normalizePrimarySubplot(primarySubplot?: string): string[] {
    const normalized = (primarySubplot ?? '').trim();
    if (!normalized || normalized === getMainPlotName()) return [];
    return [normalized];
}

function collectCandidates(items: TimelineItem[], beatModel?: string): InsertionCandidate[] {
    const activeBeatPaths = getActiveBeatPaths(items, beatModel);
    const byPath = new Map<string, InsertionCandidate>();
    items.forEach((item, sourceIndex) => {
        if (!item.path) return;
        if (item.itemType !== 'Scene' && item.itemType !== 'Beat') return;
        if (item.itemType === 'Beat' && activeBeatPaths && !activeBeatPaths.has(item.path)) return;
        if (byPath.has(item.path)) return;
        byPath.set(item.path, {
            path: item.path,
            itemType: item.itemType,
            basename: fileStem(item.path),
            actNumber: timelineItemAct(item),
            sourceIndex
        });
    });
    return Array.from(byPath.values());
}

function sortCandidatesByManuscriptOrder(candidates: InsertionCandidate[]): InsertionCandidate[] {
    return candidates.slice().sort((a, b) => {
        if (a.actNumber !== b.actNumber) return a.actNumber - b.actNumber;
        const prefixCmp = comparePrefixTokens(extractPrefixToken(a.basename), extractPrefixToken(b.basename));
        if (prefixCmp !== 0) return prefixCmp;
        const basenameCmp = compareNatural(a.basename, b.basename);
        if (basenameCmp !== 0) return basenameCmp;
        const pathCmp = a.path.localeCompare(b.path);
        if (pathCmp !== 0) return pathCmp;
        return a.sourceIndex - b.sourceIndex;
    });
}

function findInsertionIndexAfterSceneBeatGap(ordered: InsertionCandidate[], anchorPath: string): number {
    const anchorIndex = ordered.findIndex((entry) => entry.path === anchorPath && entry.itemType === 'Scene');
    if (anchorIndex === -1) return ordered.length;
    let insertionIndex = anchorIndex + 1;
    while (insertionIndex < ordered.length && ordered[insertionIndex]?.itemType === 'Beat') {
        insertionIndex += 1;
    }
    return insertionIndex;
}

export function buildDecimalSceneInsertionPrefix(
    items: TimelineItem[],
    anchorPath: string,
    beatModel?: string
): string {
    const ordered = sortCandidatesByManuscriptOrder(collectCandidates(items, beatModel));
    const anchorIndex = ordered.findIndex((entry) => entry.path === anchorPath && entry.itemType === 'Scene');
    const insertionIndex = findInsertionIndexAfterSceneBeatGap(ordered, anchorPath);
    const anchor = anchorIndex >= 0 ? ordered[anchorIndex] : undefined;
    const next = ordered.slice(insertionIndex).find((entry) => entry.itemType === 'Scene');
    const existingPrefixes = new Set(ordered.map((entry) => extractPrefixToken(entry.basename)).filter((value): value is string => !!value));

    const anchorNumber = parsePrefixNumber(extractPrefixToken(anchor?.basename));
    const nextNumber = parsePrefixNumber(extractPrefixToken(next?.basename));

    if (anchorNumber !== null && nextNumber !== null && nextNumber > anchorNumber) {
        let high = nextNumber;
        for (let attempt = 0; attempt < 12; attempt += 1) {
            const candidate = formatPrefixNumber((anchorNumber + high) / 2);
            if (!existingPrefixes.has(candidate)) return candidate;
            high = Number(candidate);
        }
    }

    if (anchorNumber !== null) {
        let candidateNumber = Math.floor(anchorNumber) + 1;
        if (candidateNumber <= anchorNumber) candidateNumber = anchorNumber + 0.5;
        for (let attempt = 0; attempt < 100; attempt += 1) {
            const candidate = formatPrefixNumber(candidateNumber + attempt);
            if (!existingPrefixes.has(candidate)) return candidate;
        }
    }

    const fallback = anchorIndex >= 0 ? anchorIndex + 2 : ordered.length + 1;
    return formatPrefixNumber(fallback);
}

interface SceneInsertionGap {
    anchor: InsertionCandidate;
    previous: InsertionCandidate | undefined;
    next: InsertionCandidate | undefined;
    usedPrefixes: ReadonlySet<string>;
}

/** The ordered neighbours of the gap after an anchor scene, or null when the anchor is not a scene. */
function resolveSceneInsertionGap(items: TimelineItem[], anchorPath: string, beatModel?: string): SceneInsertionGap | null {
    const ordered = sortCandidatesByManuscriptOrder(collectCandidates(items, beatModel));
    const anchorIndex = ordered.findIndex(entry => entry.path === anchorPath && entry.itemType === 'Scene');
    if (anchorIndex < 0) return null;
    const insertIndex = findInsertionIndexAfterSceneBeatGap(ordered, anchorPath);
    const usedPrefixes = new Set(ordered.map(entry => extractPrefixToken(entry.basename)).filter((value): value is string => value !== null));
    return { anchor: ordered[anchorIndex], previous: ordered[insertIndex - 1], next: ordered[insertIndex], usedPrefixes };
}

function prefixFitsSceneInsertionGap(gap: SceneInsertionGap, prefix: string): boolean {
    const { anchor, previous, next } = gap;
    const previousPrefix = extractPrefixToken(previous?.basename);
    if (!previousPrefix || previous?.actNumber !== anchor.actNumber || comparePrefixTokens(previousPrefix, prefix) >= 0) return false;
    if (gap.usedPrefixes.has(prefix)) return false;
    if (!next || next.actNumber !== anchor.actNumber) return true;
    const nextPrefix = extractPrefixToken(next.basename);
    return nextPrefix !== null && comparePrefixTokens(prefix, nextPrefix) < 0;
}

/** Only accept a generated prefix if the manuscript comparator puts it in the intended gap. */
export function isSafeSceneInsertionPrefix(items: TimelineItem[], anchorPath: string, prefix: string, beatModel?: string): boolean {
    const gap = resolveSceneInsertionGap(items, anchorPath, beatModel);
    return gap !== null && prefixFitsSceneInsertionGap(gap, prefix);
}

/** Find a prefix using the same natural ordering as the manuscript. Decimal
 * arithmetic alone is insufficient: natural sorting places 4.25 after 4.5. */
export function findSafeSceneInsertionPrefix(items: TimelineItem[], anchorPath: string, beatModel?: string): string | null {
    const gap = resolveSceneInsertionGap(items, anchorPath, beatModel);
    if (!gap) return null;
    const initial = buildDecimalSceneInsertionPrefix(items, anchorPath, beatModel);
    if (prefixFitsSceneInsertionGap(gap, initial)) return initial;
    const token = extractPrefixToken(fileStem(anchorPath));
    const major = token?.split('.')[0];
    if (!major) return null;
    for (const minor of [...Array.from({ length: 999 }, (_, index) => index + 1), 0]) {
        for (let width = 1; width <= 6; width++) {
            const candidate = `${major}.${String(minor).padStart(width, '0')}`;
            if (prefixFitsSceneInsertionGap(gap, candidate)) return candidate;
        }
    }
    return null;
}

/** A safe unused number immediately before a scene, respecting beats in the
 * same act. Returns null when the existing numbering leaves no representable gap. */
export function scenePrefixBefore(items: TimelineItem[], beforePath: string, beatModel?: string): string | null {
    const ordered = sortCandidatesByManuscriptOrder(collectCandidates(items, beatModel));
    const index = ordered.findIndex(entry => entry.path === beforePath && entry.itemType === 'Scene');
    if (index < 0) return null;
    const before = ordered[index];
    const upper = extractPrefixToken(before.basename);
    if (!upper) return null;
    const previous = ordered[index - 1];
    const lower = previous?.actNumber === before.actNumber ? extractPrefixToken(previous.basename) : null;
    if (previous?.actNumber === before.actNumber && !lower) return null;
    const used = new Set(ordered.map(entry => extractPrefixToken(entry.basename)).filter((value): value is string => value !== null));
    const upperMajor = Number(upper.split('.')[0]);
    const candidates: string[] = [];
    if (!lower && upperMajor > 0) candidates.push(String(upperMajor - 1));
    const major = lower?.split('.')[0] ?? (upperMajor > 0 ? String(upperMajor - 1) : '0');
    for (let suffix = 1; suffix <= 999; suffix++) candidates.push(`${major}.${suffix}`);
    return candidates.find(candidate => !used.has(candidate) && (!lower || comparePrefixTokens(lower, candidate) < 0) && comparePrefixTokens(candidate, upper) < 0) ?? null;
}

/**
 * Scene numbers for notes joining the end of their acts, keyed by note and in
 * the order given. Whole numbers where they fit; in a narrower gap, decimals
 * that count upward (20.9, then 20.10), because prefixes compare naturally.
 * Returns null when an act has no room, before anything has changed.
 */
export function planActEndScenePrefixes(
    items: TimelineItem[],
    pathsByAct: ReadonlyMap<number, string[]>,
    beatModel?: string
): Map<string, string> | null {
    const numbered = sortCandidatesByManuscriptOrder(collectCandidates(items, beatModel))
        .flatMap(entry => {
            const prefix = extractPrefixToken(entry.basename);
            return prefix ? [{ act: entry.actNumber, prefix }] : [];
        });
    const used = new Set(numbered.map(entry => entry.prefix));
    const result = new Map<string, string>();

    for (const [act, paths] of [...pathsByAct].sort(([a], [b]) => a - b)) {
        const inserted = numbered.filter(entry => entry.act <= act).length;
        const previous = inserted > 0 ? numbered[inserted - 1].prefix : '0';
        const next = numbered[inserted]?.prefix;
        // A later act that restarts its numbering puts no ceiling on this one.
        const ceiling = next && comparePrefixTokens(previous, next) < 0 ? next : null;
        const [major, minor] = previous.split('.');
        const count = (first: number, format: (value: number) => string) => paths.map((_, index) => format(first + index));
        const fits = (prefixes: string[]) => prefixes.every(prefix => !used.has(prefix))
            && (ceiling === null || comparePrefixTokens(prefixes[prefixes.length - 1], ceiling) < 0);
        const prefixes = [
            count(Number(major) + 1, String),
            count(Number(minor ?? 0) + 1, value => `${major}.${value}`), // SAFE: a whole-number prefix has no minor part, so its decimals start at .1
        ].find(fits);
        if (!prefixes) return null;

        prefixes.forEach((prefix, index) => {
            result.set(paths[index], prefix);
            used.add(prefix);
        });
        numbered.splice(inserted, 0, ...prefixes.map(prefix => ({ act, prefix })));
    }
    return result;
}

function extractRawFrontmatterScalar(frontmatter: string, keys: string[]): string {
    const lines = frontmatter.split(/\r?\n/);
    for (const key of keys) {
        const pattern = new RegExp(`^${escapeRegExp(key)}\\s*:\\s*(.*)$`, 'i');
        for (const line of lines) {
            const match = pattern.exec(line);
            if (match) return (match[1] ?? '').trim();
        }
    }
    return '';
}

/** A noon Date is how a date-only When parses, so it goes back date-only. */
function formatDateForYaml(date: Date): string {
    const dateOnly = date.getHours() === 12 && date.getMinutes() === 0 && date.getSeconds() === 0;
    return dateOnly ? formatWhenDate(date) : formatWhenForYaml(date);
}

function normalizeWhenFallback(value: unknown): string {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return formatDateForYaml(value);
    if (Array.isArray(value)) return value.length > 0 ? normalizeWhenFallback(value[0]) : '';
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value.toString().trim();
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
        return String(value).trim();
    }
    if (typeof value === 'object') {
        try {
            return JSON.stringify(value).trim();
        } catch {
            return '';
        }
    }
    return '';
}

export async function readAnchorWhen(app: App, settings: RadialTimelineSettings, file: TFile): Promise<string> {
    const content = await app.vault.read(file);
    const info = getFrontMatterInfo(content);
    const mappedWhenKeys = Object.entries(getActiveFrontmatterMappings(settings) ?? {})
        .filter(([, canonical]) => canonical === 'When')
        .map(([raw]) => raw);
    const rawWhen = info.frontmatter
        ? extractRawFrontmatterScalar(info.frontmatter, ['When', ...mappedWhenKeys])
        : '';
    if (rawWhen) return rawWhen;
    const cache = app.metadataCache.getFileCache(file);
    return normalizeWhenFallback(cache?.frontmatter?.When);
}

async function resolveAnchorActNumber(items: TimelineItem[], anchorPath: string, app: App, file: TFile): Promise<number> {
    const fromSceneData = items.find((item) => item.path === anchorPath && item.itemType === 'Scene');
    if (fromSceneData) return timelineItemAct(fromSceneData);
    const cache = app.metadataCache.getFileCache(file);
    const rawAct: unknown = cache?.frontmatter?.Act;
    const act = Number(rawAct ?? 1);
    return Number.isFinite(act) && act > 0 ? act : 1;
}

function buildUniqueScenePath(app: App, parentPath: string, prefix: string): { path: string; filename: string } {
    for (let attempt = 1; attempt < 1000; attempt += 1) {
        const suffix = attempt === 1 ? '' : ` ${attempt}`;
        const filename = `${prefix} ${NEW_SCENE_LABEL}${suffix}.md`;
        const path = joinVaultPath(parentPath, filename);
        if (!app.vault.getAbstractFileByPath(path)) return { path, filename };
    }
    const filename = `${prefix} ${NEW_SCENE_LABEL} ${Date.now()}.md`;
    return { path: joinVaultPath(parentPath, filename), filename };
}

/** A new scene note, ready to write: where it goes and its frontmatter from the Core or Advanced template. */
export type NewScenePlan = Omit<SceneInsertionPlan, 'anchorPath' | 'anchorBasename'>;

/** The frontmatter of a new scene, from the Core or Advanced template, or the one asked for. */
export function newSceneFrontmatter(
    settings: RadialTimelineSettings,
    scene: { prefix: string | null; actNumber: number; when: string; subplots: string[]; synopsis?: string }
): { frontmatter: string; sceneId: string } {
    const content = generateSceneContent(getSceneTemplate(settings), {
        act: scene.actNumber,
        when: scene.when,
        due: formatLocalDateKey(),
        sceneNumber: scene.prefix ?? '', // SAFE: a scene in a book without numbers has none
        subplots: scene.subplots,
        character: '',
        place: '',
        characterList: [],
        placeList: []
    });
    const made = ensureSceneTemplateFrontmatter(content);
    if (!scene.synopsis) return made;
    return { ...made, frontmatter: withSynopsis(made.frontmatter, scene.synopsis, getActiveFrontmatterMappings(settings)) };
}

/**
 * One synopsis, under the author's own name for it: the Timetable's column goes by
 * that name, and the timeline by the first property that means Synopsis. Throws
 * rather than return broken YAML.
 */
function withSynopsis(frontmatter: string, synopsis: string, mappings: Record<string, string> | undefined): string {
    const text = readFrontmatterText(`---\n${frontmatter}\n---\n`);
    if (!text) throw new Error(t('ui.timetable.timelineDropComplexProperty'));
    const key = authorKeyFromMappings('Synopsis', mappings);
    const names = canonicalNamesIn(frontmatterValues(text), mappings);
    const lines = formatYamlField(key, synopsis);
    const [first, ...others] = text.fields.filter(field => field.key === key || names.get(field.key) === 'Synopsis');
    const edits = first
        ? [{ ...removeFieldEdit(first, text.raw), text: `${lines}\n` }, ...others.map(field => removeFieldEdit(field, text.raw))]
        : insertFieldEdits(text, [{ key, lines }]);
    return applyFrontmatterEdits(text, edits).slice('---\n'.length, -'\n---\n'.length);
}

/**
 * The number and act of a scene added after a book's last one; 1 in Act 1 for the
 * first. No number when the last scene has none, since any number would sort before it.
 */
export function planBookEnd(items: TimelineItem[], beatModel?: string): { prefix: string | null; actNumber: number } {
    const last = sortCandidatesByManuscriptOrder(collectCandidates(items, beatModel)).filter(entry => entry.itemType === 'Scene').at(-1);
    if (!last) return { prefix: '1', actNumber: 1 };
    const { actNumber } = last;
    if (!extractPrefixToken(last.basename)) return { prefix: null, actNumber };
    // Acts come before numbers in the order, so nothing in another act can be in the way.
    const inAct = items.filter(item => timelineItemAct(item) === actNumber);
    return { prefix: planActEndScenePrefixes(inAct, new Map([[actNumber, ['new']]]), beatModel)?.get('new') ?? null, actNumber }; // SAFE: with nothing after the last scene of an act a number is always free
}

/** The one place a scene added on the timeline gets its file name. */
function buildNewScenePlan(
    app: App,
    settings: RadialTimelineSettings,
    scene: { parentPath: string; prefix: string; actNumber: number; when: string; subplots: string[] }
): NewScenePlan {
    const { path, filename } = buildUniqueScenePath(app, scene.parentPath, scene.prefix);
    const useAdvanced = settings.sceneAdvancedPropertiesEnabled ?? true;
    return {
        path,
        filename,
        actNumber: scene.actNumber,
        when: scene.when,
        subplotLabel: scene.subplots[0] ?? getMainPlotName(),
        yamlMode: useAdvanced ? 'Advanced' : 'Basic',
        frontmatter: newSceneFrontmatter(settings, scene).frontmatter
    };
}

export async function planSceneInsertion(options: SceneInsertOptions): Promise<SceneInsertionPlan> {
    const anchorPath = options.anchorFile.path;
    const sceneData = await options.getSceneData();
    const actNumber = await resolveAnchorActNumber(sceneData, anchorPath, options.app, options.anchorFile);
    const when = await readAnchorWhen(options.app, options.settings, options.anchorFile);
    // Adding a scene always inserts a decimal between the anchor and the next
    // scene, so nothing else in the manuscript moves. Ripple renumbering is a
    // drag-reorder concern (`enableManuscriptRippleRename`) and deliberately
    // does not reach this path.
    const prefix = buildDecimalSceneInsertionPrefix(sceneData, anchorPath, options.beatModel);
    return {
        anchorPath,
        anchorBasename: options.anchorFile.basename,
        ...buildNewScenePlan(options.app, options.settings, {
            parentPath: parentPathFor(options.anchorFile),
            prefix,
            actNumber,
            when,
            subplots: normalizePrimarySubplot(options.primarySubplot),
        }),
    };
}

/**
 * The first scene of a book that has none: scene 1 of Act 1 in the book's
 * folder, with no When, from the same template as every added scene.
 */
export function planFirstScene(app: App, settings: RadialTimelineSettings, folderPath: string, subplots: string[]): NewScenePlan {
    return buildNewScenePlan(app, settings, { parentPath: folderPath, prefix: '1', actNumber: 1, when: '', subplots });
}

export async function applySceneInsertionPlan(app: App, plan: Pick<NewScenePlan, 'path' | 'filename' | 'frontmatter'>): Promise<SceneInsertResult> {
    await app.vault.create(plan.path, `---\n${plan.frontmatter}\n---\n\n`);
    return { path: plan.path, filename: plan.filename };
}

export async function insertSceneAfterAnchor(options: SceneInsertOptions): Promise<SceneInsertResult> {
    const plan = await planSceneInsertion(options);
    return applySceneInsertionPlan(options.app, plan);
}
