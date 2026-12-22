import { contentsDepth, documentContentsHeader } from '../publishing/documentContents';
/*
 * Export format helpers (manuscript + outline + Pandoc).
 * Keep this module focused on formatting and process execution.
 */

import { normalizePath, FileSystemAdapter, Platform, TFile } from 'obsidian';
import type RadialTimelinePlugin from '../main';
import type { PandocLayoutTemplate, LegacyPersistedSettings } from '../types';
import type { ManuscriptSceneSelection, ManuscriptOrder } from './manuscript';
import { nodeChildProcess, nodeFs, nodeOs, nodePath } from '../platform/nodeModules';
import { formatRuntimeValue, RuntimeSettings } from './runtimeEstimator';
import { getActiveBook } from './books';
import type { BookPublishingPreferences, ExportProfile, RadialTimelineSettings } from '../types/settings';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { getVaultFontDir } from './pandocBundledLayouts';
import type { DesignedStyleSpec } from '../publishing/designedStyle';
import { BUNDLED_FICTION_SPECS, isBundledFictionId } from '../publishing/bundledStyleSpecs';
import { FONT_REGISTRY, vaultDirHasFont } from '../publishing/fontResolver';
import { assertNever } from './assertNever';
import { ExportFailure, categorizeExportError } from './exportErrors';
import { buildPandocLuaFilter } from './pandocLuaFilters';
import { t } from '../i18n';

export type ExportType = 'manuscript' | 'outline';
export type ManuscriptPreset = 'screenplay' | 'podcast' | 'novel';
export type OutlinePreset = 'beat-sheet' | 'episode-rundown' | 'shooting-schedule' | 'index-cards-csv' | 'index-cards-json';
export type ExportFormat = 'markdown' | 'pdf' | 'docx' | 'csv' | 'json';

// ════════════════════════════════════════════════════════════════════════════
// Pandoc Layout Helpers
// ════════════════════════════════════════════════════════════════════════════

/** Look up a layout by its unique ID. */
export function getLayoutById(plugin: RadialTimelinePlugin, id: string | undefined): PandocLayoutTemplate | undefined {
    if (!id) return undefined;
    return (plugin.settings.pandocLayouts || []).find(l => l.id === id);
}

/**
 * Resolve the configured Pandoc folder, falling back to the default literal
 * baked into `DEFAULT_SETTINGS`. `pandocFolder` is required by the settings
 * type and the defaults const always populates it, so this single coalesce
 * covers both the "user blanked the field" and "settings merge succeeded"
 * cases.
 */
export function getPandocFolder(plugin: RadialTimelinePlugin): string {
    return normalizePath(plugin.settings.pandocFolder.trim() || DEFAULT_SETTINGS.pandocFolder);
}

export function readResolvedTemplateText(templatePath: string): { text: string; error?: string } {
    if (!templatePath.trim()) return { text: '', error: t('ui.exportFormats.noTemplatePath') };
    if (!nodePath().isAbsolute(templatePath) || !nodeFs().existsSync(templatePath)) {
        return { text: '', error: t('ui.exportFormats.templateFileNotFound', { path: templatePath }) };
    }
    try {
        return { text: nodeFs().readFileSync(templatePath, 'utf8') };
    } catch (error) {
        return {
            text: '',
            error: (error as Error)?.message || t('ui.exportFormats.unableToReadTemplate', { path: templatePath }),
        };
    }
}

function getTemplatePathCandidates(plugin: RadialTimelinePlugin, templatePath: string): string[] {
    const trimmed = templatePath.trim();
    if (!trimmed) return [];
    if (nodePath().isAbsolute(trimmed)) return [trimmed];

    const normalized = normalizePath(trimmed.replace(/^\/+/, ''));
    if (!normalized) return [];

    const candidates = [normalized];
    const pandocFolder = getPandocFolder(plugin);
    const prefixed = normalizePath(`${pandocFolder}/${normalized}`);
    if (!normalized.startsWith(`${pandocFolder}/`) && prefixed !== normalized) {
        candidates.push(prefixed);
    }
    return Array.from(new Set(candidates));
}

/**
 * Validate that a layout's .tex file exists.
 * Used by both Pro Settings (flash validation) and the export runner (hard-guard).
 */
export function validatePandocLayout(
    plugin: RadialTimelinePlugin,
    layout: PandocLayoutTemplate
): { valid: boolean; error?: string } {
    if (!layout.path || !layout.path.trim()) {
        return { valid: false, error: t('ui.exportFormats.noTemplatePath') };
    }
    const trimmed = layout.path.trim();
    const ext = nodePath().extname(trimmed).toLowerCase();
    if (ext !== '.tex') {
        return { valid: false, error: t('ui.exportFormats.templateMustBeTex') };
    }

    // Absolute path: check via Node fs
    if (nodePath().isAbsolute(trimmed)) {
        try {
            nodeFs().accessSync(trimmed, nodeFs().constants.R_OK);
            return { valid: true };
        } catch {
            return { valid: false, error: t('ui.exportFormats.fileNotFound', { path: trimmed }) };
        }
    }

    const candidates = getTemplatePathCandidates(plugin, trimmed);
    for (const candidate of candidates) {
        const file = plugin.app.vault.getAbstractFileByPath(candidate);
        if (file instanceof TFile) {
            return { valid: true };
        }
    }
    const fallbackCandidate = candidates.find(candidate => candidate !== trimmed);
    if (fallbackCandidate) {
        return { valid: false, error: t('ui.exportFormats.fileNotFoundInVaultAlsoChecked', { path: trimmed, fallback: fallbackCandidate }) };
    }
    return { valid: false, error: t('ui.exportFormats.fileNotFoundInVault', { path: trimmed }) };
}

/**
 * Convert slugified stem to readable form (hyphens → spaces) for filenames.
 */
export function stemToReadable(stem: string): string {
    return stem.replace(/-+/g, ' ').trim() || 'Manuscript';
}

/**
 * Build the precursor compiled-markdown filename.
 * Pattern: "Manuscript {Preset} {Order} {Timestamp}.md" or "{ReadableStem} {Preset} {Order} {Timestamp}.md"
 * Example: "Working Title Novl Narr Feb 14 @ 11.51AM.md"
 */
export function buildPrecursorFilename(
    fileStem: string,
    preset: ManuscriptPreset,
    order: ManuscriptOrder,
    subplotFilter?: string
): string {
    const presetAcronym = getManuscriptPresetAcronym(preset);
    const orderAcronym = getOrderAcronym(order);
    const hasSubplotFilter = subplotFilter && subplotFilter !== 'All Subplots';
    const orderPart = hasSubplotFilter ? `Sub-${orderAcronym}` : orderAcronym;
    const timestamp = generateFriendlyTimestamp();
    const readableStem = stemToReadable(fileStem);
    const isDefault = fileStem === 'Manuscript' || fileStem === 'Untitled-Manuscript';
    const prefix = isDefault ? 'Manuscript' : readableStem;
    return `${prefix} ${presetAcronym} ${orderPart} ${timestamp}.md`;
}

// ════════════════════════════════════════════════════════════════════════════
// Export Filename Acronyms
// ════════════════════════════════════════════════════════════════════════════

function getOrderAcronym(order: ManuscriptOrder): string {
    switch (order) {
        case 'narrative': return 'Narr';
        case 'reverse-narrative': return 'RevN';
        case 'chronological': return 'Chro';
        case 'reverse-chronological': return 'RevC';
        default: return assertNever(order, 'getOrderAcronym');
    }
}

function getOutlinePresetAcronym(preset: OutlinePreset): string {
    switch (preset) {
        case 'beat-sheet': return 'BtSh';
        case 'episode-rundown': return 'EpRn';
        case 'shooting-schedule': return 'ShSc';
        case 'index-cards-csv': return 'IdxC';
        case 'index-cards-json': return 'IdxJ';
        default: return assertNever(preset, 'getOutlinePresetAcronym');
    }
}

function getManuscriptPresetAcronym(preset: ManuscriptPreset): string {
    switch (preset) {
        case 'screenplay': return 'Scrn';
        case 'podcast': return 'Podc';
        case 'novel': return 'Novl';
        default: return assertNever(preset, 'getManuscriptPresetAcronym');
    }
}

export function generateFriendlyTimestamp(): string {
    const now = new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[now.getMonth()];
    const day = now.getDate();
    const hours = now.getHours();
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const hour12 = hours % 12 || 12;
    return `${month} ${day} @ ${hour12}.${minutes}${ampm}`;
}

export interface ExportFilenameOptions {
    exportType: ExportType;
    order: ManuscriptOrder;
    subplotFilter?: string;
    manuscriptPreset?: ManuscriptPreset;
    outlinePreset?: OutlinePreset;
    extension: string;
    /** Book title-derived stem used for manuscript PDF naming. */
    fileStem?: string;
    /**
     * Two-letter layout abbreviation appended in square brackets to the PDF
     * filename so the template that produced the file is visible at a glance
     * (e.g. "[CL]" for Contemporary Literary, "[DS]" for designed styles).
     * See `getLayoutAbbreviation` in src/publishing/templateTiering.ts.
     * Only applied to manuscript PDF exports.
     */
    layoutAbbreviation?: string;
}

/**
 * Build export filename with acronyms
 * Pattern: "[Category/Title] [Preset] [Sub-][Order] [Timestamp].[ext]"
 * Examples:
 *   - "Manuscript Novl Narr Jan 12 @ 3.32PM.md"
 *   - "Working Title PDF Feb 14 @ 11.51AM.pdf"
 *   - "Outline BtSh RevN Jan 12 @ 3.32PM.md"
 *   - "Outline IdxC Sub-RevC Jan 12 @ 3.32PM.csv"
 */
export function buildExportFilename(options: ExportFilenameOptions): string {
    const timestamp = generateFriendlyTimestamp();
    const orderAcronym = getOrderAcronym(options.order);
    const hasSubplotFilter = options.subplotFilter && options.subplotFilter !== 'All Subplots';
    const orderPart = hasSubplotFilter ? `Sub-${orderAcronym}` : orderAcronym;
    const isPandocExport = options.exportType === 'manuscript'
        && (options.extension === 'pdf' || options.extension === 'docx');

    // Manuscript Pandoc exports (PDF, Word) use formal, title-first naming —
    // these are the files writers attach to submissions.
    if (isPandocExport) {
        const isDefault = options.fileStem === 'Manuscript' || options.fileStem === 'Untitled-Manuscript';
        const prefix = options.fileStem
            ? (isDefault ? 'Manuscript' : stemToReadable(options.fileStem))
            : 'Manuscript';
        const abbrev = options.layoutAbbreviation && /^[A-Z]{2}$/.test(options.layoutAbbreviation)
            ? ` [${options.layoutAbbreviation}]`
            : '';
        const formatLabel = options.extension === 'docx' ? 'Word' : 'PDF';
        return `${prefix} ${formatLabel} ${timestamp}${abbrev}.${options.extension}`;
    }
    
    if (options.exportType === 'outline') {
        const presetAcronym = getOutlinePresetAcronym(options.outlinePreset || 'beat-sheet');
        return `Outline ${presetAcronym} ${orderPart} ${timestamp}.${options.extension}`;
    } else {
        const category = isPandocExport ? 'Pandoc' : 'Manuscript';
        const presetAcronym = getManuscriptPresetAcronym(options.manuscriptPreset || 'novel');
        return `${category} ${presetAcronym} ${orderPart} ${timestamp}.${options.extension}`;
    }
}

export interface PandocOptions {
    /** Finish local Word review comments before atomic publication. */
    transformDocx?: (bytes: Uint8Array) => Uint8Array;
    targetFormat: 'pdf' | 'docx';
    documentContents?: boolean;
    tocDepth?: number;
    pandocPath?: string;
    /** LaTeX template — PDF only. Ignored for docx. */
    templatePath?: string;
    /** Word reference document (styles) — docx only. Ignored for pdf. */
    referenceDocPath?: string;
    /**
     * Raw LaTeX injected into the preamble via `--include-in-header` (PDF only).
     * Carries the opt-in binding gutter (`\geometry{bindingoffset=…}`) and any
     * Pro custom preamble the author supplies. Ignored for docx because it is
     * LaTeX, not Word styling.
     */
    headerIncludes?: string;
    /** Every source line break starts a new paragraph (scenes written with single returns). */
    lineBreaksAsParagraphs?: boolean;
    /**
     * Pass `--disable-write18` to the PDF engine, so the template cannot run
     * programs even from the short list LaTeX allows by default. Set for an
     * imported template, which is the author's own LaTeX and not ours. This
     * spelling is the one both TeX Live and MiKTeX accept (TeX Live also calls
     * it `-no-shell-escape`; MiKTeX documents only this one).
     */
    disableShellEscape?: boolean;
    workingDir?: string;
    metadata?: Record<string, string | undefined>;
}

export interface OutlineExportResult {
    text: string;
    extension: 'md' | 'csv' | 'json';
    label: string;
}

/**
 * Parse the Pro "custom Pandoc metadata" setting: one `key: value` per line.
 * Blank lines and `#` comment lines are skipped. Keys are restricted to
 * Pandoc-legal metadata identifiers; anything else is ignored rather than
 * passed through to the CLI (fail-quiet at export time is deliberate — the
 * Publish tab reports skipped lines when the field is edited, and a malformed
 * line must never abort an export or leak arbitrary strings into subprocess
 * args). `title`/`author` keys are accepted here but overridden by BookMeta
 * at the call sites.
 */
export function parseCustomPandocMetadata(raw: string | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    if (!raw) return out;
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const idx = trimmed.indexOf(':');
        if (idx <= 0) continue;
        const key = trimmed.slice(0, idx).trim();
        const value = trimmed.slice(idx + 1).trim();
        if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(key) || !value) continue;
        out[key] = value;
    }
    return out;
}

/**
 * LaTeX snippet for the opt-in paperback binding gutter (see
 * settings.pdfBindingGutter). `twoside` is included at the geometry level so
 * the offset alternates inner/outer even for layouts whose documentclass is
 * oneside (Standard Manuscript) — paperbacks print duplex, so a fixed left
 * offset would land on the wrong edge of every verso page. For layouts that
 * are already twoside it is a no-op.
 */
export const BINDING_GUTTER_LATEX = '\\geometry{twoside,bindingoffset=0.25in}';

function resolveVaultAbsolutePath(plugin: Pick<RadialTimelinePlugin, 'app'>, vaultPath: string): string | null {
    const adapter = plugin.app.vault.adapter; // SAFE: adapter needed to resolve absolute path for Pandoc output
    const fileSystemAdapterCtor = FileSystemAdapter as unknown as (new (...args: unknown[]) => FileSystemAdapter) | undefined;
    if (fileSystemAdapterCtor && adapter instanceof fileSystemAdapterCtor) {
        const basePath = (adapter).getBasePath();
        return nodePath().join(basePath, normalizePath(vaultPath));
    }
    return null;
}

function resolvePandocBinary(options: PandocOptions): string {
    const configured = options.pandocPath && options.pandocPath.trim()
        ? options.pandocPath.trim()
        : 'pandoc';

    // Recover from settings values incorrectly normalized as vault paths
    // (e.g. "/opt/homebrew/bin/pandoc" stored as "opt/homebrew/bin/pandoc").
    if (
        getCurrentPlatform() !== 'win'
        && configured.includes('/')
        && !configured.startsWith('/')
        && !configured.startsWith('./')
        && !configured.startsWith('../')
    ) {
        const candidate = `/${configured.replace(/^\/+/, '')}`;
        if (nodeFs().existsSync(candidate)) {
            return candidate;
        }
    }

    if (
        configured !== 'pandoc'
        && (nodePath().isAbsolute(configured) || /^[A-Za-z]:[\\/]/.test(configured) || configured.includes('/') || configured.includes('\\'))
        && !nodeFs().existsSync(configured)
    ) {
        // Fail clearly instead of spawning a dead path (which surfaces as an
        // opaque "spawn … ENOENT"). A stale configured path is a settings
        // problem the user can fix in one click — say so.
        throw new Error(`Pandoc not found at the configured path: ${configured}. Open Settings → Publish → Export tools → Paths and click Auto locate, or clear the Pandoc path to use the system default.`);
    }

    return configured;
}

/** Use the same executable and PATH for preflight and rendering. */
export function isPandocAvailable(pandocPath?: string): boolean {
    try {
        const binary = resolvePandocBinary({ targetFormat: 'docx', pandocPath });
        const resolved = nodePath().isAbsolute(binary) || binary.includes('/') || binary.includes('\\')
            ? binary
            : nodeChildProcess().execFileSync(getCurrentPlatform() === 'win' ? 'where' : 'which', [binary], {
                env: getPandocSubprocessEnv(), encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'],
            }).trim().split(/\r?\n/)[0];
        nodeFs().accessSync(resolved, nodeFs().constants.X_OK);
        return true;
    } catch {
        return false;
    }
}

function getPandocSubprocessEnv(): NodeJS.ProcessEnv {
    const env = buildMinimalSubprocessEnv();
    const separator = getCurrentPlatform() === 'win' ? ';' : ':';
    const extraPaths = getCurrentPlatform() === 'win'
        ? ['C:\\Program Files\\MiKTeX\\miktex\\bin\\x64', 'C:\\Program Files\\texlive\\2024\\bin\\win32']
        : ['/Library/TeX/texbin', '/opt/homebrew/bin', '/usr/local/bin', nodePath().join(nodeOs().homedir(), '.local', 'bin'), '/usr/bin'];
    env.PATH = [env.PATH, ...extraPaths].filter(Boolean).join(separator);
    return env;
}

export type PdfEngine = 'pdflatex' | 'xelatex' | 'lualatex';

export interface PdfEngineSelection {
    engine: PdfEngine;
    path: string | null;
    available: Array<{ engine: PdfEngine; path: string }>;
    templateNeedsUnicode: boolean;
}

export interface TemplateFontDiagnostics {
    usesFontspec: boolean;
    fontsEmbeddedInPdf: boolean;
    requiredFonts: string[];
    optionalFonts: string[];
    missingRequiredFonts: string[];
    missingOptionalFonts: string[];
    canVerifySystemFonts: boolean;
}

let systemFontCatalogCache: string[] | null = null;
let systemFontCatalogLoaded = false;

function readTemplateText(templatePath?: string): string {
    if (!templatePath || !templatePath.trim()) return '';
    const trimmed = templatePath.trim();
    if (!nodePath().isAbsolute(trimmed) || !nodeFs().existsSync(trimmed)) return '';
    try {
        return nodeFs().readFileSync(trimmed, 'utf8');
    } catch {
        return '';
    }
}

function normalizeFontFamilyName(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractFontFamiliesFromTemplate(tex: string): string[] {
    const fonts = new Set<string>();
    const add = (value: string) => {
        const trimmed = value.trim();
        if (trimmed) fonts.add(trimmed);
    };
    const patterns = [
        /\\setmainfont(?:\[[^\]]*])?\{([^}]+)\}(?:\[[^\]]*])?/g,
        /\\newfontface\\[A-Za-z@]+(?:\[[^\]]*])?\{([^}]+)\}(?:\[[^\]]*])?/g
    ];

    for (const pattern of patterns) {
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(tex)) !== null) {
            add(match[1]);
        }
    }

    return Array.from(fonts);
}

function extractConditionalFontsFromTemplate(tex: string): string[] {
    const fonts = new Set<string>();
    const conditionalPattern = /\\IfFontExistsTF\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = conditionalPattern.exec(tex)) !== null) {
        const trimmed = match[1].trim();
        if (trimmed) fonts.add(trimmed);
    }
    return Array.from(fonts);
}

function extractHardRequiredConditionalFontsFromTemplate(tex: string): string[] {
    const fonts = new Set<string>();
    const conditionalPattern = /\\IfFontExistsTF\{([^}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = conditionalPattern.exec(tex)) !== null) {
        const font = match[1].trim();
        if (!font) continue;
        const nextConditional = tex.indexOf('\\IfFontExistsTF{', conditionalPattern.lastIndex);
        const searchEnd = nextConditional === -1 ? tex.length : nextConditional;
        const conditionalBody = tex.slice(conditionalPattern.lastIndex, searchEnd);
        if (/\\errmessage\s*\{/.test(conditionalBody)) {
            fonts.add(font);
        }
    }
    return Array.from(fonts);
}

/**
 * Classify every font declared with an explicit `Path =` block.
 *
 * `satisfied` — the block's font files all exist on disk. fontspec loads them
 * directly and never consults the OS font catalog, so such a font is available
 * whether or not it is installed system-wide. Asking the OS about it produces
 * a false "Missing required system font(s): Source Serif 4" warning on an
 * export that succeeds — exactly what a bundled font looks like after a
 * successful install into the vault Pandoc folder.
 *
 * `missing` — a `Path =` was declared but at least one file is absent. That is
 * a real failure and must still be reported.
 */
function extractExplicitPathFontStatus(
    tex: string,
    templatePath?: string
): { satisfied: string[]; missing: string[] } {
    const satisfied = new Set<string>();
    const missing = new Set<string>();
    const templateDir = templatePath && nodePath().isAbsolute(templatePath) ? nodePath().dirname(templatePath) : process.cwd();
    const commandPattern = /\\(?:setmainfont|newfontface\\[A-Za-z@]+)(?:\[[^\]]*])?\{([^}]+)\}\s*\[([\s\S]*?)\]/g;
    let match: RegExpExecArray | null;
    while ((match = commandPattern.exec(tex)) !== null) {
        const fontName = match[1].trim();
        const options = match[2];
        const pathMatch = options.match(/(?:^|\n)\s*Path\s*=\s*([^,\]\n]+)\s*,?/);
        if (!fontName || !pathMatch) continue;

        const rawRoot = pathMatch[1].trim();
        if (!rawRoot) continue;
        const root = nodePath().isAbsolute(rawRoot) ? rawRoot : nodePath().resolve(templateDir, rawRoot);
        const fileMatches = Array.from(options.matchAll(/(?:UprightFont|ItalicFont|BoldFont|BoldItalicFont)\s*=\s*([^,\]\n]+)\s*,?/g));
        if (fileMatches.length === 0) continue;

        const anyMissing = fileMatches.some(fileMatch => {
            const fileName = fileMatch[1].trim();
            if (!fileName) return false;
            return !nodeFs().existsSync(nodePath().resolve(root, fileName));
        });
        if (anyMissing) missing.add(fontName);
        else satisfied.add(fontName);
    }
    return { satisfied: Array.from(satisfied), missing: Array.from(missing) };
}

function parseFcListFamilies(output: string): string[] {
    return output
        .split(/\r?\n/)
        .flatMap(line => line.split(':')[0]?.split(',') || [])
        .map(entry => entry.trim())
        .filter(Boolean);
}

function loadFontCatalogFromFcList(): string[] | null {
    const candidates = getCurrentPlatform() === 'mac'
        ? ['fc-list', '/opt/homebrew/bin/fc-list', '/usr/local/bin/fc-list', '/usr/bin/fc-list']
        : ['fc-list', '/usr/bin/fc-list', '/usr/local/bin/fc-list'];

    for (const candidate of candidates) {
        try {
            const output = nodeChildProcess().execFileSync(candidate, [':', 'family'], {
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'ignore'],
                timeout: 3000,
                maxBuffer: 1024 * 1024 * 8
            });
            const entries = parseFcListFamilies(output);
            if (entries.length > 0) {
                return Array.from(new Set(entries));
            }
        } catch {
            // Try next candidate path.
        }
    }
    return null;
}

/**
 * Ground-truth font availability: ask XeLaTeX whether it can actually load
 * the family, by compiling a one-line document that requests it.
 *
 * WHY NOT JUST fc-list
 * --------------------
 * fontconfig scans font *directories*. XeTeX on macOS resolves families
 * through Core Text, which honours Font Book activation. Deactivate a font
 * and the file stays on disk, so `fc-list` keeps reporting it while XeLaTeX
 * refuses to load it. Verified on this machine with EB Garamond deactivated:
 * fc-list listed four EB Garamond entries and XeLaTeX still failed with
 * "The font \"EB Garamond\" cannot be found".
 *
 * Every font bug in this module has had the same shape — the plugin asking a
 * different question than the engine answers. This asks the engine.
 *
 * Returns true/false, or null when XeLaTeX is unavailable (caller falls back
 * to the fontconfig catalog, which is better than nothing).
 *
 * Costs ~0.25s on first call per family and is cached for the session;
 * `clearFontAvailabilityCache()` drops it so a user who just installed or
 * deactivated a font gets a truthful answer on the next check.
 */
const fontProbeCache = new Map<string, boolean>();

export function clearFontAvailabilityCache(): void {
    fontProbeCache.clear();
    systemFontCatalogCache = null;
    systemFontCatalogLoaded = false;
}

function probeFontWithXelatex(fontName: string): boolean | null {
    // Honour the RT_FONT_CATALOG test seam: when a catalog is pinned, that is
    // the declared source of truth and the probe must not answer over it, or
    // results would vary with whatever fonts the dev machine has active.
    if (process.env.RT_FONT_CATALOG !== undefined) return null;

    const key = normalizeFontFamilyName(fontName);
    if (!key) return null;
    const cached = fontProbeCache.get(key);
    if (cached !== undefined) return cached;

    // A font name reaching LaTeX must not be able to close the argument group
    // or start a new control sequence. Anything odd → decline to probe rather
    // than build a document we cannot reason about.
    if (/[\\{}$%#&~^_]/.test(fontName)) return null;

    let dir: string | undefined;
    try {
        dir = nodeFs().mkdtempSync(nodePath().join(nodeOs().tmpdir(), 'rt-fontprobe-'));
        const texPath = nodePath().join(dir, 'probe.tex');
        nodeFs().writeFileSync(texPath, [
            '\\documentclass{article}',
            '\\usepackage{fontspec}',
            `\\setmainfont{${fontName}}`,
            '\\begin{document}x\\end{document}',
            '',
        ].join('\n'));

        const engine = getEngineCandidatePaths('xelatex').find(candidate => nodeFs().existsSync(candidate));
        if (!engine) return null;

        let available = true;
        try {
            nodeChildProcess().execFileSync(engine, ['-interaction=nonstopmode', '-halt-on-error', 'probe.tex'], {
                cwd: dir,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
                timeout: 20000,
                env: buildMinimalSubprocessEnv(),
                maxBuffer: 1024 * 1024 * 4,
            });
        } catch {
            available = false;
        }
        fontProbeCache.set(key, available);
        return available;
    } catch {
        return null;
    } finally {
        if (dir) {
            try { nodeFs().rmSync(dir, { recursive: true, force: true }); } catch { /* temp dir cleanup is best-effort */ }
        }
    }
}

function loadSystemFontCatalog(): string[] | null {
    // Test/CI seam: RT_FONT_CATALOG forces a deterministic catalog (comma-
    // separated font names) so font diagnostics do not depend on which fonts
    // the host machine happens to have installed (e.g. Arial is absent on
    // Linux CI runners). Checked before the cache so it is never poisoned by a
    // prior real fc-list read, and not cached itself so different callers can
    // vary it. Unset → normal system detection.
    const override = process.env.RT_FONT_CATALOG;
    if (override !== undefined) {
        return override.split(',').map(name => name.trim()).filter(Boolean);
    }

    if (systemFontCatalogLoaded) return systemFontCatalogCache;
    systemFontCatalogLoaded = true;

    const catalog = loadFontCatalogFromFcList();
    systemFontCatalogCache = catalog;
    return systemFontCatalogCache;
}

function isFontInstalled(fontName: string, catalog: string[]): boolean {
    const target = normalizeFontFamilyName(fontName);
    if (!target) return true;

    for (const entry of catalog) {
        const normalizedEntry = normalizeFontFamilyName(entry);
        if (!normalizedEntry) continue;
        if (normalizedEntry === target) return true;
    }
    return false;
}

function requiredSystemFontFileExists(fontName: string, platform: FontDiagnosticPlatform): boolean {
    const target = normalizeFontFamilyName(fontName);
    if (target !== 'arial') return false;

    if (platform === 'mac') {
        return [
            '/System/Library/Fonts/Supplemental/Arial.ttf',
            '/Library/Fonts/Arial.ttf',
            nodePath().join(nodeOs().homedir(), 'Library/Fonts/Arial.ttf'),
        ].some(fontPath => nodeFs().existsSync(fontPath));
    }

    if (platform === 'win') {
        const windowsRoot = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
        return nodeFs().existsSync(nodePath().join(windowsRoot, 'Fonts', 'arial.ttf'));
    }

    return false;
}

function isLikelyBundledLatexFont(fontName: string): boolean {
    const normalized = fontName.trim().toLowerCase();
    return normalized.startsWith('tex gyre')
        || normalized.startsWith('latin modern')
        || normalized.startsWith('computer modern');
}

/**
 * Whether a `\setmainfont{...}` argument names a font FILE rather than a
 * family — e.g. `lmroman10-regular.otf`.
 *
 * fontspec resolves a file name through kpathsea (the texmf tree) or through
 * an accompanying `Path =` directive. It never consults the OS font catalog,
 * so asking the OS whether "lmroman10-regular.otf" is installed is a category
 * error: the answer is always no, and the font compiles regardless.
 *
 * Templates started emitting this form when Latin Modern moved to TeX-tree
 * resolution — `\setmainfont{Latin Modern Roman}` does not resolve on a stock
 * TeX install, while the file name does. Without this guard the scanner
 * reported "Missing required system font(s): lmroman10-regular.otf" on an
 * export that then succeeded.
 */
function isFontFileReference(fontName: string): boolean {
    return /\.(otf|ttf|ttc|woff2?)$/i.test(fontName.trim());
}

export function getTemplateFontDiagnostics(templatePath?: string): TemplateFontDiagnostics {
    const tex = readTemplateText(templatePath);
    const usesFontspec = /\\usepackage\s*\{fontspec\}|\\setmainfont|\\newfontface|\\defaultfontfeatures/i.test(tex);
    const allFonts = extractFontFamiliesFromTemplate(tex);
    const hardRequiredConditionalFonts = extractHardRequiredConditionalFontsFromTemplate(tex);
    const hardRequiredConditionalSet = new Set(hardRequiredConditionalFonts.map(font => font.toLowerCase()));
    const optionalFonts = extractConditionalFontsFromTemplate(tex)
        .filter(font => !hardRequiredConditionalSet.has(font.toLowerCase()));
    const optionalSet = new Set(optionalFonts.map(font => font.toLowerCase()));
    const requiredFonts = Array.from(new Set([
        ...allFonts.filter(font => !optionalSet.has(font.toLowerCase())),
        ...hardRequiredConditionalFonts,
    ]));
    const explicitPathStatus = extractExplicitPathFontStatus(tex, templatePath);
    const missingExplicitPathFonts = explicitPathStatus.missing;
    const missingExplicitPathSet = new Set(missingExplicitPathFonts.map(font => font.toLowerCase()));
    // A font whose `Path =` files are all present is loaded straight off disk
    // by fontspec. It is available regardless of what the OS has installed, so
    // it must be exempt from the system-catalog check below.
    const satisfiedExplicitPathSet = new Set(explicitPathStatus.satisfied.map(font => font.toLowerCase()));
    const catalog = loadSystemFontCatalog();
    const canVerifySystemFonts = Array.isArray(catalog) || missingExplicitPathFonts.length > 0;

    const catalogMissingRequiredFonts = Array.isArray(catalog)
        ? requiredFonts.filter(font =>
            !isLikelyBundledLatexFont(font)
            && !isFontFileReference(font)
            && !satisfiedExplicitPathSet.has(font.toLowerCase())
            && !isFontInstalled(font, catalog))
        : [];
    const missingRequiredFonts = Array.from(new Set([
        ...catalogMissingRequiredFonts,
        ...requiredFonts.filter(font => missingExplicitPathSet.has(font.toLowerCase())),
    ]));
    const missingOptionalFonts = Array.isArray(catalog)
        ? optionalFonts.filter(font =>
            !isFontFileReference(font)
            && !satisfiedExplicitPathSet.has(font.toLowerCase())
            && !isFontInstalled(font, catalog))
        : [];

    return {
        usesFontspec,
        fontsEmbeddedInPdf: usesFontspec,
        requiredFonts,
        optionalFonts,
        missingRequiredFonts,
        missingOptionalFonts,
        canVerifySystemFonts
    };
}

// ════════════════════════════════════════════════════════════════════════════
// Structured Font Diagnostic
// ════════════════════════════════════════════════════════════════════════════
//
// `FontDiagnostic` is the structured, action-affordance-friendly counterpart
// to `TemplateFontDiagnostics`. Where the latter is the raw scan output, this
// one classifies the result into `ok | missing-system | missing-bundled` and adds
// an install hint suitable for surfacing as an inline link in the modal's
// Export Checks panel.

export type FontDiagnosticState = 'ok' | 'missing-system' | 'missing-bundled';

export type FontDiagnosticPlatform = 'mac' | 'win' | 'linux';

export interface FontDiagnosticInstallHint {
    source: 'google-fonts' | 'ctan' | 'bundled';
    /** Primary download URL (any platform). */
    url?: string;
    /** OS-tailored instruction line. */
    message: string;
    /** Short actionable bullet list, OS-tailored when relevant. */
    steps?: string[];
}

/**
 * Resolve the current OS family for diagnostic hint copy. Prefers Obsidian's
 * `Platform` (covers desktop + mobile cleanly) and falls back to
 * `process.platform` when the import is unavailable in a test environment.
 */
function getCurrentPlatform(): FontDiagnosticPlatform {
    try {
        if (Platform && typeof Platform === 'object') {
            if (Platform.isMacOS) return 'mac';
            if (Platform.isWin) return 'win';
            if (Platform.isLinux) return 'linux';
        }
    } catch {
        // Fall through to process.platform.
    }
    const p = typeof process !== 'undefined' ? process.platform : '';
    if (p === 'darwin') return 'mac';
    if (p === 'win32') return 'win';
    return 'linux';
}

/**
 * Build the OS-tailored Google Fonts install hint. Exported for direct
 * platform-coverage testing — `getStructuredFontDiagnostic` wires this in via
 * its `overridePlatform` argument, so tests can exercise the full hint shape
 * without depending on whether `fc-list` is present in the test runner.
 */
export function buildGoogleFontsHint(
    primaryFontName: string,
    url: string,
    platform: FontDiagnosticPlatform
): FontDiagnosticInstallHint {
    if (platform === 'mac') {
        return {
            source: 'google-fonts',
            url,
            message: t('ui.exportFormats.installViaFontBook', { font: primaryFontName }),
            steps: [
                t('ui.exportFormats.stepDownloadFromGoogleFonts'),
                t('ui.exportFormats.stepOpenZip'),
                t('ui.exportFormats.stepDragToFontBook'),
                t('ui.exportFormats.stepReExport'),
            ],
        };
    }
    if (platform === 'win') {
        return {
            source: 'google-fonts',
            url,
            message: t('ui.exportFormats.installFromGoogleFonts', { font: primaryFontName }),
            steps: [
                t('ui.exportFormats.stepDownloadZip'),
                t('ui.exportFormats.stepWindowsInstallAllUsers'),
                t('ui.exportFormats.stepReExport'),
            ],
        };
    }
    return {
        source: 'google-fonts',
        url,
        message: t('ui.exportFormats.installFromGoogleFonts', { font: primaryFontName }),
        steps: [
            t('ui.exportFormats.stepDownloadZip'),
            t('ui.exportFormats.stepLinuxCopyFonts'),
            t('ui.exportFormats.stepLinuxFcCache'),
            t('ui.exportFormats.stepReExport'),
        ],
    };
}

export function buildCtanHint(primaryFontName: string): FontDiagnosticInstallHint {
    // CTAN-source fonts cover system-installed TeX fonts whose download path
    // varies enough across distributions that fabricating platform-specific
    // steps would be misleading. Keep the message generic — the user will
    // already have a working TeX install if they're exporting PDFs.
    return {
        source: 'ctan',
        message: t('ui.exportFormats.installForIntendedLook', { font: primaryFontName }),
    };
}

export interface FontDiagnostic {
    state: FontDiagnosticState;
    /** Display name of the font the spec / template requested. */
    primaryFontName: string;
    /** Font XeLaTeX is expected to use. Missing fonts fail instead of falling back. */
    resolvedFontName: string;
    installHint?: FontDiagnosticInstallHint;
    /**
     * Whether this verdict came from a layout spec (bundled fiction or a
     * Designed Style), meaning an actual font key was resolved through the
     * vault → TeX tree → system chain.
     *
     * `state: 'ok'` alone is ambiguous: it also means "no spec, so there was
     * nothing to check." Callers that would otherwise fall back to the legacy
     * template-scan probe must gate on this flag. That probe only asks whether
     * a font is installed *system-wide*, so for a vault-installed bundled font
     * it reports "not installed" and contradicts this diagnostic in the same
     * panel — which is what users saw after a successful font install.
     */
    specDriven: boolean;
    /**
     * Where an 'ok' spec-driven font was found: the vault's copy of a font
     * that ships with the plugin, the LaTeX installation, or this computer's
     * installed fonts. Only the last depends on the machine, so the layout
     * card says so (a style that prints here may not print elsewhere).
     */
    resolvedFrom?: 'vault' | 'latex' | 'computer';
}

const FONT_KEY_TO_DISPLAY: Record<DesignedStyleSpec['body']['font'], string> = {
    'sorts-mill-goudy': 'Sorts Mill Goudy',
    'latin-modern':     'Latin Modern Roman',
    'source-serif':     'Source Serif 4',
    'eb-garamond':      'EB Garamond',
    'crimson':          'Crimson Text',
    'system-serif':     'TeX Gyre Pagella',
    'system-sans':      'Arial',
    'tex-gyre-heros':   'TeX Gyre Heros',
    // Placeholder only — 'custom' always resolves its display name from the
    // spec's own customFontName in resolveFontDiagnosticForKey, never from here.
    'custom':           'Custom font',
};

const GOOGLE_FONTS_BY_KEY: Partial<Record<DesignedStyleSpec['body']['font'], string>> = {
    'sorts-mill-goudy': 'https://fonts.google.com/specimen/Sorts+Mill+Goudy',
    'eb-garamond':      'https://fonts.google.com/specimen/EB+Garamond',
    'crimson':          'https://fonts.google.com/specimen/Crimson+Text',
};

/**
 * Pick a DesignedStyleSpec for a layout. Bundled fiction layouts have a spec
 * registered in `BUNDLED_FICTION_SPECS`; user-authored designed layouts carry
 * their own `designedSpec`. Other layouts have no spec.
 */
function specForLayout(layout?: PandocLayoutTemplate): DesignedStyleSpec | undefined {
    if (!layout) return undefined;
    if (layout.designedSpec) return layout.designedSpec;
    if (isBundledFictionId(layout.id)) return BUNDLED_FICTION_SPECS[layout.id];
    return undefined;
}

/**
 * Verify that bundled font files for a font key are actually present in the
 * vault's `Radial Timeline/Pandoc/fonts/<slug>/` directory. Delegates to the
 * font resolver — same source of truth used by the LaTeX emit, so the
 * diagnostic and the actual export agree on what counts as "present".
 */
function vaultHasFontFiles(fontKey: DesignedStyleSpec['body']['font']): boolean {
    // Custom fonts are never vault-bundled — always resolved via system
    // font activation, same as eb-garamond/crimson/system-serif/system-sans.
    if (fontKey === 'custom') return false;
    const root = getVaultFontDir();
    if (!root) return false;
    const entry = FONT_REGISTRY[fontKey];
    if (!entry || !entry.files.upright) return false;
    return vaultDirHasFont(root, entry.files);
}

/**
 * Spec-driven font diagnostic.
 *
 * Returns the structured `FontDiagnostic` for a layout. The state is:
 *   - 'ok'              → primary font resolves by an explicit verified path
 *   - 'missing-system'  → required system font is not installed; export should fail
 *   - 'missing-bundled' → primary is a plugin-bundled font but the asset files
 *                         aren't on disk (build artifact missing)
 *
 * Latin Modern is a hard contract for Modern Classic: the plugin must have
 * resolved a concrete TeX font directory and all four lmroman OTF faces must
 * exist there. No font-name or filename fallback is treated as ready.
 */
/**
 * Spec-key driven font diagnostic. Identical resolution logic to
 * `getStructuredFontDiagnostic` but takes a `body.font` enum value directly
 * rather than a full layout. Used by the Designed Style wizard's live
 * preview where the user is editing a working spec that has not yet been
 * persisted as a layout.
 *
 * Strict policy (Phase 1): no fallback resolution. The state is exactly
 * what the export pipeline will see when this font key is selected.
 */
export function getFontDiagnosticForFontKey(
    fontKey: DesignedStyleSpec['body']['font'] | undefined,
    overridePlatform?: FontDiagnosticPlatform,
    customFontName?: string
): FontDiagnostic {
    return resolveFontDiagnosticForKey(fontKey, overridePlatform, customFontName);
}

/**
 * Single resolution path: vault → TeX tree → system → missing.
 *
 * Mirrors the LaTeX emit logic in `fontResolver.buildFontspecBlock` so the
 * Export Checks panel and the actual export agree on what counts as
 * resolvable.
 *
 *   1. Vault: `Radial Timeline/Pandoc/fonts/<slug>/` has the required files
 *      → 'ok' (export will use a `\setmainfont{...}[Path = ...]` block).
 *   2. TeX tree: the registry lists `texUpright` file names → 'ok' (export
 *      will use the filename form and let kpathsea resolve it). Checked
 *      before the system catalog because texmf fonts are not registered
 *      with the OS and would otherwise read as missing.
 *   3. System: font is in the system catalog → 'ok' (export will use plain
 *      `\setmainfont{Name}` and let XeLaTeX resolve via the OS).
 *   4. Neither → 'missing-bundled' if the registry advertises bundled files
 *      (instructive: tell the user to run Install fonts), otherwise
 *      'missing-system' (instructive: link to Google Fonts / CTAN).
 */
function resolveFontDiagnosticForKey(
    fontKey: DesignedStyleSpec['body']['font'] | undefined,
    overridePlatform?: FontDiagnosticPlatform,
    customFontName?: string
): FontDiagnostic {
    const platform = overridePlatform ?? getCurrentPlatform();
    if (!fontKey) {
        // No spec on this layout — nothing was resolved, so callers must not
        // read this 'ok' as a font verdict.
        return { state: 'ok', primaryFontName: t('ui.exportFormats.defaultSerif'), resolvedFontName: t('ui.exportFormats.defaultSerif'), specDriven: false };
    }

    // Custom: the display name IS the user's own text, not a registry
    // lookup. Same vault→system→missing resolution, just keyed on that name.
    if (fontKey === 'custom') {
        const name = customFontName?.trim();
        if (!name) {
            return {
                state: 'missing-system',
                primaryFontName: t('ui.exportFormats.customFont'),
                resolvedFontName: t('ui.exportFormats.customFont'),
                installHint: {
                    source: 'ctan',
                    message: t('ui.exportFormats.enterCustomFontName'),
                },
                specDriven: true,
            };
        }
        // XeLaTeX decides, exactly as for the preset system fonts. This matters
        // most here: the name is arbitrary user text, so a typo, a font that
        // fontconfig can see but Core Text cannot, or one deactivated in Font
        // Book after it was typed would otherwise read as available right up
        // until the export failed on it.
        const probed = probeFontWithXelatex(name);
        if (probed === true) {
            return { state: 'ok', primaryFontName: name, resolvedFontName: name, specDriven: true, resolvedFrom: 'computer' };
        }
        const catalog = loadSystemFontCatalog();
        const canVerify = Array.isArray(catalog);
        const installed = probed === null
            && ((canVerify && isFontInstalled(name, catalog))
                || requiredSystemFontFileExists(name, platform));
        if (installed) {
            return { state: 'ok', primaryFontName: name, resolvedFontName: name, specDriven: true, resolvedFrom: 'computer' };
        }
        return {
            state: 'missing-system',
            primaryFontName: name,
            resolvedFontName: name,
            installHint: buildCtanHint(name),
            specDriven: true,
        };
    }

    const primaryFontName = FONT_KEY_TO_DISPLAY[fontKey];

    // 1. Vault-bundled files present → ready (Path-based emit).
    if (vaultHasFontFiles(fontKey)) {
        return { state: 'ok', primaryFontName, resolvedFontName: primaryFontName, specDriven: true, resolvedFrom: 'vault' };
    }

    // 2. TeX-distribution font → ready (filename emit, resolved by kpathsea).
    //    These live in the texmf tree and are invisible to the OS font
    //    catalog, so the system check below would wrongly report them
    //    missing and hard-block export on a machine that compiles them fine.
    if (FONT_REGISTRY[fontKey]?.files.texUpright) {
        return { state: 'ok', primaryFontName, resolvedFontName: primaryFontName, specDriven: true, resolvedFrom: 'latex' };
    }

    // 3. System install present → ready (system-name emit).
    //
    // XeLaTeX is the authority: it is the process that has to load the font,
    // and on macOS it resolves through Core Text while fontconfig scans
    // directories. A font deactivated in Font Book stays on disk and keeps
    // appearing in `fc-list` long after XeLaTeX stops being able to load it.
    // Only fall back to the catalog when XeLaTeX is unavailable to ask.
    const probed = probeFontWithXelatex(primaryFontName);
    if (probed === true) {
        return { state: 'ok', primaryFontName, resolvedFontName: primaryFontName, specDriven: true, resolvedFrom: 'computer' };
    }
    const catalog = loadSystemFontCatalog();
    const canVerify = Array.isArray(catalog);
    const installed = probed === null
        && ((canVerify && isFontInstalled(primaryFontName, catalog))
            || requiredSystemFontFileExists(primaryFontName, platform));
    if (installed) {
        return { state: 'ok', primaryFontName, resolvedFontName: primaryFontName, specDriven: true, resolvedFrom: 'computer' };
    }

    // 4. Missing. If the registry knows about bundled files for this font,
    //    prompt the user to install them; otherwise prompt for a system install.
    const entry = FONT_REGISTRY[fontKey];
    const hasBundledFiles = !!entry?.files.upright;
    if (hasBundledFiles) {
        return {
            state: 'missing-bundled',
            primaryFontName,
            resolvedFontName: primaryFontName,
            specDriven: true,
            installHint: {
                source: 'bundled',
                message: t('ui.exportFormats.bundledFontFilesMissing', { font: primaryFontName, slug: entry.files.slug }),
            },
        };
    }
    const url = GOOGLE_FONTS_BY_KEY[fontKey];
    const installHint: FontDiagnosticInstallHint = url
        ? buildGoogleFontsHint(primaryFontName, url, platform)
        : buildCtanHint(primaryFontName);
    return { state: 'missing-system', primaryFontName, resolvedFontName: primaryFontName, installHint, specDriven: true };
}

export function getStructuredFontDiagnostic(
    layout?: PandocLayoutTemplate,
    overridePlatform?: FontDiagnosticPlatform
): FontDiagnostic {
    const spec = specForLayout(layout);
    return resolveFontDiagnosticForKey(spec?.body.font, overridePlatform, spec?.body.customFontName);
}

function templateNeedsUnicodeEngine(templatePath?: string): boolean {
    const diagnostics = getTemplateFontDiagnostics(templatePath);
    return diagnostics.usesFontspec;
}

// Environment variables a Pandoc/LaTeX subprocess legitimately needs. Spawned
// processes receive ONLY these keys — never the full process.env, which can
// carry credentials from the host session.
const SUBPROCESS_ENV_ALLOWLIST = [
    'PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'LC_CTYPE',
    'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
    'ProgramData', 'SystemRoot', 'windir', 'ComSpec', 'PATHEXT',
    'TEXMFHOME', 'TEXMFVAR', 'TEXMFCACHE', 'FONTCONFIG_PATH', 'FONTCONFIG_FILE'
];

export function buildMinimalSubprocessEnv(pathOverride?: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    for (const key of SUBPROCESS_ENV_ALLOWLIST) {
        const value = process.env[key];
        if (value !== undefined) env[key] = value;
    }
    if (pathOverride) env.PATH = pathOverride;
    return env;
}

function getEngineCandidatePaths(engine: PdfEngine): string[] {
    if (getCurrentPlatform() === 'win') {
        const localAppData = nodePath().join(nodeOs().homedir(), 'AppData', 'Local');
        const programFiles = 'C:\\Program Files';
        const programFilesX86 = 'C:\\Program Files (x86)';
        return [
            `${programFiles}\\MiKTeX\\miktex\\bin\\x64\\${engine}.exe`,
            `${programFiles}\\MiKTeX\\miktex\\bin\\${engine}.exe`,
            `${programFilesX86}\\MiKTeX\\miktex\\bin\\${engine}.exe`,
            `${programFiles}\\texlive\\2024\\bin\\win32\\${engine}.exe`,
            `${programFilesX86}\\texlive\\2024\\bin\\win32\\${engine}.exe`,
            `${localAppData}\\Programs\\MiKTeX\\miktex\\bin\\x64\\${engine}.exe`
        ];
    }

    return [
        `/Library/TeX/texbin/${engine}`,
        `/opt/homebrew/bin/${engine}`,
        `/usr/local/bin/${engine}`,
        `/usr/bin/${engine}`
    ];
}

export function selectPdfEngine(available: Array<{ engine: PdfEngine; path: string }>, preferUnicode: boolean): PdfEngineSelection {
    const order: PdfEngine[] = preferUnicode ? ['xelatex', 'lualatex'] : ['pdflatex', 'xelatex', 'lualatex'];
    const selected = order.map(engine => available.find(candidate => candidate.engine === engine)).find(candidate => candidate !== undefined);
    return {
        engine: selected?.engine || order[0],
        path: selected?.path || null,
        available,
        templateNeedsUnicode: preferUnicode,
    };
}

export function getAutoPdfEngineSelection(templatePath?: string): PdfEngineSelection {
    const available: Array<{ engine: PdfEngine; path: string }> = [];
    for (const engine of ['pdflatex', 'xelatex', 'lualatex'] as const) {
        const found = getEngineCandidatePaths(engine).find(candidate => nodeFs().existsSync(candidate));
        if (found) available.push({ engine, path: found });
    }
    return selectPdfEngine(available, templateNeedsUnicodeEngine(templatePath));
}

// Typesetting only: preserve literal source text while allowing long lines and
// highlighted tokens to wrap. Author-supplied preamble follows these defaults.
const PDF_LITERAL_BLOCK_HEADER = String.raw`\usepackage{fvextra}
\fvset{formatcom={\hyphenpenalty=50\exhyphenpenalty=50},breaklines=true,breakanywhere=true,breaknonspaceingroup=true,breaksymbolleft={},breaksymbolright={},breakanywheresymbolpre={},breakanywheresymbolpost={}}
\DefineVerbatimEnvironment{verbatim}{Verbatim}{}`;

export async function runPandocOnContent(
    content: string,
    outputAbsolutePath: string,
    options: PandocOptions
): Promise<string> {
    const binary = resolvePandocBinary(options);
    const isPdf = options.targetFormat === 'pdf';
    // Stage beside the destination so final publication is atomic on the same filesystem.
    const tmpDir = await nodeFs().promises.mkdtemp(nodePath().join(nodePath().dirname(outputAbsolutePath), '.rt-export-'));
    const tmpOutput = nodePath().join(tmpDir, `output.${options.targetFormat}`);
    const tmpInput = nodePath().join(tmpDir, 'input.md');
    try {
        const preparedContent = preparePandocContent(content, options);
        await nodeFs().promises.writeFile(tmpInput, preparedContent, 'utf8');

        // PDF defaults, then opt-in binding gutter and Pro custom LaTeX.
        // Written to its own temp file so `--include-in-header` can reference it, and
        // cleaned up alongside the markdown temp file in the finally block.
        let tmpHeader: string | null = null;
        if (isPdf) {
            tmpHeader = nodePath().join(tmpDir, 'header.tex');
            const header = [PDF_LITERAL_BLOCK_HEADER, options.documentContents ? documentContentsHeader(contentsDepth(options.tocDepth)) : '', options.headerIncludes?.trim()].filter(Boolean).join('\n');
            await nodeFs().promises.writeFile(tmpHeader, header, 'utf8');
        }

        let tmpFilter: string | null = null;
        const luaFilter = buildPandocLuaFilter(options);
        if (luaFilter) {
            tmpFilter = nodePath().join(tmpDir, 'filter.lua');
            await nodeFs().promises.writeFile(tmpFilter, luaFilter, 'utf8');
        }

        const args = ['-f', 'markdown', '-t', options.targetFormat, '-o', tmpOutput, tmpInput];
        if (options.documentContents) {
            args.push('--toc-depth', String(contentsDepth(options.tocDepth)));
            if (!isPdf) args.push('--toc');
            if (isPdf && /\\rt(?:SceneOpener|Chapter|Part|SceneSep)\b/.test(content) && options.templatePath
                && !(await nodeFs().promises.readFile(options.templatePath, 'utf8')).includes('\\providecommand{\\rtNavigationFlush}')) {
                throw new ExportFailure({ category: 'invalid_template', message: t('ui.exportFormats.contentsLayoutHooks') });
            }
        }
        if (isPdf) {
            const pdfEngineSelection = getAutoPdfEngineSelection(options.templatePath);
            if (!pdfEngineSelection.path) {
                throw new ExportFailure({ category: 'missing_dependency', message: t('ui.exportFormats.noPdfEngine') });
            }
            args.push('--pdf-engine', pdfEngineSelection.path);
            if (options.disableShellEscape) args.push('--pdf-engine-opt=--disable-write18');
            if (options.templatePath && options.templatePath.trim()) {
                args.push('--template', options.templatePath.trim());
            }
            if (tmpHeader) {
                args.push('--include-in-header', tmpHeader);
            }
        } else {
            // docx — reader-style Word document from a reference doc (submission format).
            if (options.referenceDocPath && options.referenceDocPath.trim()) {
                args.push('--reference-doc', options.referenceDocPath.trim());
            }
        }
        if (tmpFilter) {
            args.push('--lua-filter', tmpFilter);
        }
        if (options.metadata) {
            for (const [key, rawValue] of Object.entries(options.metadata)) {
                const value = typeof rawValue === 'string' ? rawValue.trim() : '';
                if (!value) continue;
                const normalized = value.replace(/\r?\n/g, ' ');
                args.push('--metadata', `${key}=${normalized}`);
            }
        }

        await new Promise<void>((resolve, reject) => {
            const env = getPandocSubprocessEnv();
            nodeChildProcess().execFile(binary, args, { cwd: options.workingDir, env }, (error, _stdout, stderr) => {
                if (error) {
                    const failure = categorizeExportError(new Error(stderr || error.message));
                    failure.rawOutput = stderr || error.message;
                    if (!isPdf && failure.category === 'pandoc_compile_failure') {
                        failure.message = t('ui.exportFormats.wordDocumentFailed');
                    }
                    reject(failure);
                    return;
                }
                // LaTeX can exit successfully while replacing manuscript glyphs
                // with boxes. Keep that render staged rather than publish it.
                if (isPdf && /^\s*(?:\[WARNING\]\s*)?Missing character:/im.test(stderr)) {
                    const failure = new ExportFailure({
                        category: 'pandoc_compile_failure',
                        message: t('ui.exportFormats.pdfMissingGlyphs'),
                        detail: stderr.trim(),
                    });
                    failure.rawOutput = stderr;
                    reject(failure);
                    return;
                }
                resolve();
            });
        });
        if (options.targetFormat === 'docx' && options.transformDocx) {
            const bytes = await nodeFs().promises.readFile(tmpOutput);
            await nodeFs().promises.writeFile(tmpOutput, options.transformDocx(bytes));
        }
        return await publishRenderedExport(tmpOutput, outputAbsolutePath, options.targetFormat);
    } finally {
        try {
            await nodeFs().promises.rm(tmpDir, { recursive: true, force: true });
        } catch (error) {
            console.warn('Could not remove export staging directory', tmpDir, error);
        }
    }
}

/** Publish only a complete render, preserving every existing deliverable. */
async function publishRenderedExport(stagedPath: string, requestedPath: string, format: 'pdf' | 'docx'): Promise<string> {
    const file = await nodeFs().promises.open(stagedPath, 'r');
    try {
        const header = Buffer.alloc(5);
        await file.read(header, 0, header.length, 0);
        const valid = format === 'pdf'
            ? header.toString('ascii') === '%PDF-'
            : header.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
        if (!valid) throw new ExportFailure({ category: 'write_failure', message: t('ui.exportFormats.renderedOutputInvalid', { format: format.toUpperCase() }) });
    } finally {
        await file.close();
    }
    const extension = nodePath().extname(requestedPath);
    const stem = requestedPath.slice(0, -extension.length);
    for (let copy = 1; ; copy++) {
        const destination = copy === 1 ? requestedPath : `${stem} (${copy})${extension}`;
        try {
            // link is an atomic, exclusive publication of the already-verified file.
            await nodeFs().promises.link(stagedPath, destination);
            return destination;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
                throw new ExportFailure({ category: 'write_failure', message: t('ui.exportFormats.renderedSaveFailed'), detail: (error as Error).message });
            }
        }
    }
}

function preparePandocContent(content: string, options: PandocOptions): string {
    if (options.targetFormat !== 'pdf') return content;

    const injectLines: string[] = [];

    // Some custom/legacy templates do not define \tightlist, but Pandoc emits it for markdown lists.
    const hasTightlistDefinition = /\\(?:providecommand|newcommand|def)\s*\\tightlist|\\(?:providecommand|newcommand)\s*\{\\tightlist\}/.test(content);
    if (!hasTightlistDefinition) {
        injectLines.push('\\providecommand{\\tightlist}{\\setlength{\\itemsep}{0pt}\\setlength{\\parskip}{0pt}}');
    }

    if (injectLines.length === 0) return content;
    return `${injectLines.join('\n')}\n\n${content}`;
}

function formatCsvValue(value: string | null | undefined): string {
    const safe = value ?? '';
    if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
        return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
}

export function buildOutlineExport(
    selection: ManuscriptSceneSelection,
    preset: OutlinePreset,
    includeSynopsis = false,
    runtimeSettings?: RuntimeSettings
): OutlineExportResult {
    const titles = selection.titles;
    const whenDates = selection.whenDates;
    const sceneNumbers = selection.sceneNumbers;
    const subplots = selection.subplots;
    const synopses = selection.synopses || [];
    const runtimes = selection.runtimes ?? [];
    const wordCounts = selection.wordCounts ?? [];

    const totalRuntimeSeconds = (runtimes).reduce<number>(
        (sum, r) => sum + (r ?? 0),
        0
    );
    const totalFormattedRuntime = formatRuntimeValue(totalRuntimeSeconds);

    const draftingWpm = runtimeSettings?.sessionPlanning?.draftingWpm || 0;
    const dailyMinutes = runtimeSettings?.sessionPlanning?.dailyMinutes || 0;

    const calculateWritingHours = (words: number) => {
        if (!draftingWpm || draftingWpm <= 0) return 0;
        return (words / draftingWpm) / 60;
    };

    const totalWords = (wordCounts).reduce<number>(
        (sum, w) => sum + (w ?? 0),
        0
    );
    const totalWritingHours = calculateWritingHours(totalWords);

    const dailyHours = dailyMinutes > 0 ? dailyMinutes / 60 : 0;
    const totalSessions = dailyHours > 0 ? Math.ceil(totalWritingHours / dailyHours) : 0;

    switch (preset) {
        case 'index-cards-csv': {
            const header = includeSynopsis 
                ? ['Scene', 'Title', 'When', 'Subplot', 'Synopsis', 'Runtime', 'Words', 'Path']
                : ['Scene', 'Title', 'When', 'Subplot', 'Runtime', 'Words', 'Path'];
            const rows = titles.map((title, idx) => {
                const sceneLabel = sceneNumbers[idx] || idx + 1;
                const runtime = runtimes[idx];
                const rt = runtime ? formatRuntimeValue(runtime) : '';
                const wc = wordCounts[idx] || 0;
                
                const base = [
                    sceneLabel.toString(),
                    formatCsvValue(title),
                    formatCsvValue(whenDates[idx] || ''),
                    formatCsvValue(subplots[idx] || ''),
                    formatCsvValue(rt),
                    wc.toString()
                ];
                if (includeSynopsis) {
                    base.push(formatCsvValue(synopses[idx] || ''));
                }
                base.push(formatCsvValue(selection.files[idx]?.path || ''));
                return base.join(',');
            });
            return {
                text: [header.join(','), ...rows].join('\n'),
                extension: 'csv',
                label: 'Index cards (CSV)'
            };
        }
        case 'index-cards-json': {
            const cards = titles.map((title, idx) => {
                const rt = runtimes[idx];
                const wc = wordCounts[idx] || 0;
                const writingTimeHours = calculateWritingHours(wc);
                
                const card: Record<string, unknown> = {
                    scene: sceneNumbers[idx] || idx + 1,
                    title,
                    when: whenDates[idx],
                    subplot: subplots[idx] || null,
                    runtime: rt ? formatRuntimeValue(rt) : null,
                    runtimeSeconds: rt,
                    words: wc,
                    writingTimeHours: Number(writingTimeHours.toFixed(2))
                };
                if (includeSynopsis) {
                    card.synopsis = synopses[idx] || null;
                }
                card.path = selection.files[idx]?.path || null;
                return card;
            });
            
            const output: Record<string, unknown> = {
                cards,
                summary: {
                    totalScenes: titles.length,
                    totalWords,
                    totalRuntime: totalFormattedRuntime,
                    totalRuntimeSeconds
                }
            };
            
            if (draftingWpm > 0) {
                output.planning = {
                    draftingWpm,
                    dailyMinutes,
                    estimatedWritingHours: Number(totalWritingHours.toFixed(1)),
                    estimatedSessions: totalSessions
                };
            }
            
            return {
                text: JSON.stringify(output, null, 2),
                extension: 'json',
                label: 'Index cards (JSON)'
            };
        }
        case 'episode-rundown': {
            const lines = ['# Episode rundown', ''];
            
            lines.push(`**Total Runtime:** ${totalFormattedRuntime} (${titles.length} scenes)`);
            lines.push('');
            
            titles.forEach((title, idx) => {
                const sceneLabel = sceneNumbers[idx] || idx + 1;
                const when = whenDates[idx] ? ` · ${whenDates[idx]}` : '';
                const runtime = runtimes[idx];
                const rt = runtime ? ` [${formatRuntimeValue(runtime)}]` : '';
                
                lines.push(`${sceneLabel}. ${title}${when}${rt}`);
                if (includeSynopsis && synopses[idx]) {
                    lines.push(`   > ${synopses[idx]}`);
                    lines.push('');
                }
            });
            return { text: lines.join('\n'), extension: 'md', label: 'Episode rundown' };
        }
        case 'shooting-schedule': {
            const header = includeSynopsis
                ? ['# Shooting schedule', '', '| Scene | Title | When | Subplot | Runtime | Synopsis |', '|-------|-------|------|---------|---------|----------|']
                : ['# Shooting schedule', '', '| Scene | Title | When | Subplot | Runtime |', '|-------|-------|------|---------|---------|'];
            const lines = [...header];
            titles.forEach((title, idx) => {
                const sceneLabel = sceneNumbers[idx] || idx + 1;
                const runtime = runtimes[idx];
                const rt = runtime ? formatRuntimeValue(runtime) : '—';
                
                if (includeSynopsis) {
                    const synopsis = (synopses[idx] || '—').replace(/\|/g, '\\|'); // Escape pipes for markdown table
                    lines.push(`| ${sceneLabel} | ${title} | ${whenDates[idx] || '—'} | ${subplots[idx] || '—'} | ${rt} | ${synopsis} |`);
                } else {
                    lines.push(`| ${sceneLabel} | ${title} | ${whenDates[idx] || '—'} | ${subplots[idx] || '—'} | ${rt} |`);
                }
            });
            
            lines.push('');
            lines.push(`**Total Estimated Runtime:** ${totalFormattedRuntime}`);
            
            if (draftingWpm > 0) {
                lines.push('');
                lines.push('## Session Planning');
                lines.push(`- **Drafting Pace:** ${draftingWpm} wpm`);
                lines.push(`- **Total Word Count:** ${totalWords.toLocaleString()}`);
                lines.push(`- **Est. Drafting Time:** ${totalWritingHours.toFixed(1)} hours`);
                if (dailyMinutes > 0) {
                    lines.push(`- **Daily Availability:** ${dailyMinutes} mins`);
                    lines.push(`- **Est. Sessions:** ~${totalSessions} sessions`);
                }
            }
            
            return { text: lines.join('\n'), extension: 'md', label: 'Shooting schedule' };
        }
        case 'beat-sheet':
        default: {
            const lines = ['# Beat sheet', ''];
            
            if (draftingWpm > 0) {
                lines.push(`> **Planning:** ${totalWords.toLocaleString()} words · ~${totalWritingHours.toFixed(1)}h drafting`);
                lines.push('');
            }
            
            titles.forEach((title, idx) => {
                const sceneLabel = sceneNumbers[idx] || idx + 1;
                const wc = wordCounts[idx] ? ` (${wordCounts[idx]}w)` : '';
                lines.push(`${sceneLabel}. ${title}${wc}`);
                if (includeSynopsis && synopses[idx]) {
                    lines.push(`   > ${synopses[idx]}`);
                    lines.push('');
                }
            });
            return { text: lines.join('\n'), extension: 'md', label: 'Beat sheet' };
        }
    }
}

export function getExportFormatExtension(format: ExportFormat): string {
    switch (format) {
        case 'pdf':
            return 'pdf';
        case 'docx':
            return 'docx';
        case 'csv':
            return 'csv';
        case 'json':
            return 'json';
        case 'markdown':
        default:
            return 'md';
    }
}

export function getVaultAbsolutePath(plugin: Pick<RadialTimelinePlugin, 'app'>, vaultPath: string): string | null {
    return resolveVaultAbsolutePath(plugin, vaultPath);
}

/**
 * Resolve a template path to an absolute path for Pandoc.
 * Handles both vault-relative paths and absolute paths.
 * Returns the absolute path, or the original path if resolution fails.
 */
export function resolveTemplatePath(plugin: RadialTimelinePlugin, templatePath: string): string {
    if (!templatePath || !templatePath.trim()) {
        return templatePath;
    }
    
    const trimmed = templatePath.trim();
    
    // If path is already absolute, use it as-is
    if (nodePath().isAbsolute(trimmed)) {
        return trimmed;
    }
    
    const candidates = getTemplatePathCandidates(plugin, trimmed);
    for (const candidate of candidates) {
        const file = plugin.app.vault.getAbstractFileByPath(candidate);
        if (file instanceof TFile) {
            const absolutePath = resolveVaultAbsolutePath(plugin, candidate);
            return absolutePath || candidate;
        }
    }

    // Fallback: prefer the Pandoc-folder candidate when available, then original.
    const preferred = candidates[1] || candidates[0] || trimmed;
    const absolutePreferred = resolveVaultAbsolutePath(plugin, preferred);
    return absolutePreferred || preferred || trimmed;
}


/**
 * The novel PDF layout the book will export with.
 *
 * Shared by the timeline renderer (Part/Chapter placards) and the Set part…
 * modal, which both need to say what the selected layout will do. Resolution
 * order is the book's own last-used layout, then the active export profile,
 * then the book's preferred template, then the legacy global setting.
 */
export function resolveActiveNovelPandocLayout(
    settings: RadialTimelineSettings
): PandocLayoutTemplate | null {
    const layouts = Array.isArray(settings.pandocLayouts) ? settings.pandocLayouts : [];
    if (layouts.length === 0) return null;

    const activeBook = getActiveBook(settings);
    const publishingPreferences: BookPublishingPreferences | undefined =
        Array.isArray(settings.bookPublishingPreferences)
            ? settings.bookPublishingPreferences.find(entry => entry.bookId === activeBook?.id)
            : undefined;
    const exportProfiles: ExportProfile[] = Array.isArray(settings.exportProfiles)
        ? settings.exportProfiles
        : [];
    const preferredExportProfileId = publishingPreferences?.lastUsedExportProfileId
        || settings.lastUsedExportProfileId
        || publishingPreferences?.defaultExportProfileId;
    const exportProfileTemplateId = preferredExportProfileId
        ? exportProfiles.find(profile => profile.id === preferredExportProfileId)?.templateProfileId
        : undefined;

    const candidateIds = [
        activeBook?.lastUsedPandocLayoutByPreset?.novel,
        exportProfileTemplateId,
        publishingPreferences?.preferredTemplateProfileIdByContext?.novel,
        (settings as LegacyPersistedSettings).lastUsedPandocLayoutByPreset?.novel,
    ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

    for (const id of candidateIds) {
        const layout = layouts.find(candidate => candidate.id === id);
        if (layout) return layout;
    }

    return null;
}
