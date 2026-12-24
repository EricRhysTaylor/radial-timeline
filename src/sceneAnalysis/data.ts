/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under a Source-Available, Non-Commercial License. See LICENSE file for details.
 */

import { extractBodyAfterFrontmatter } from '../utils/frontmatterDocument';
import { getFrontMatterInfo, parseYaml, type Vault, type TFile } from 'obsidian';
import { getActiveFrontmatterMappings, normalizeFrontmatterKeys } from '../utils/frontmatter';
import { cleanEvidenceBody } from '../inquiry/utils/evidenceCleaning';
import { normalizeBooleanValue } from '../utils/sceneHelpers';
import type RadialTimelinePlugin from '../main';
import type { ProcessingMode } from '../modals/SceneAnalysisProcessingModal';
import type { SceneData } from './types';
import { isPathInExplicitFolderScope } from '../utils/pathScope';
import { compareSubplotOrder } from '../renderer/utils/Precompute';
import { sha256Hex } from '../utils/sha256';

export function sceneSourceRevision(content: string): string {
    return sha256Hex(content);
}

/** Prevent a late AI response from overwriting analysis of an edited or replaced scene. */
export type SceneSourceSnapshot = Pick<SceneData, 'file' | 'body' | 'sourceRevision' | 'sourcePath'>;

export async function assertSceneSourcesUnchanged(vault: Vault, scenes: SceneSourceSnapshot[]): Promise<() => void> {
    const revisions: Array<{ scene: SceneSourceSnapshot; mtime?: number }> = [];
    for (const scene of scenes) {
        if (scene.sourcePath !== undefined && scene.file.path !== scene.sourcePath) throw new Error(`Scene source was moved during analysis: "${scene.sourcePath}". Run the analysis again.`);
        const file = vault.getAbstractFileByPath(scene.file.path);
        if (!file || file !== scene.file) throw new Error(`Scene source changed or was replaced: "${scene.file.path}". Run the analysis again.`);
        const raw = await vault.read(scene.file);
        const unchanged = scene.sourceRevision
            ? sceneSourceRevision(raw) === scene.sourceRevision
            : cleanEvidenceBody(raw) === scene.body;
        if (!unchanged) throw new Error(`Scene source changed during analysis: "${scene.file.path}". Run the analysis again.`);
        revisions.push({ scene, mtime: scene.file.stat?.mtime });
    }
    // Called inside the synchronous frontmatter mutation, after backup I/O.
    return () => {
        for (const { scene, mtime } of revisions) {
            if (vault.getAbstractFileByPath(scene.file.path) !== scene.file || scene.file.stat?.mtime !== mtime) {
                throw new Error(`Scene source changed before write-back: "${scene.file.path}". Run the analysis again.`);
            }
        }
    };
}

function extractSceneNumber(filename: string): number | null {
    const match = filename.match(/^(\d+(\.\d+)?)/);
    return match ? parseFloat(match[1]) : null;
}

/** Exact scene number label from filename, preserving trailing decimal zeros ("01.10" -> "1.10"). */
export function extractSceneNumberLabel(filename: string): string | null {
    const match = filename.match(/^(\d+)(?:\.(\d+))?/);
    if (!match) return null;
    const major = String(parseInt(match[1], 10));
    return typeof match[2] !== 'undefined' ? `${major}.${match[2]}` : major;
}

export function compareScenesByOrder(a: SceneData, b: SceneData): number {
    const parse = (name: string) => {
        const m = name.match(/^(\d+)(?:\.(\d+))?/);
        if (!m) return { major: Number.POSITIVE_INFINITY, minor: Number.POSITIVE_INFINITY };
        const major = parseInt(m[1], 10);
        const minor = typeof m[2] !== 'undefined' ? parseInt(m[2], 10) : -1;
        return { major, minor };
    };
    const A = parse(a.file.name);
    const B = parse(b.file.name);
    if (A.major !== B.major) return A.major - B.major;
    return A.minor - B.minor;
}

export function getSubplotNamesFromFM(fm: Record<string, unknown>): string[] {
    const value = (fm?.Subplot ?? fm?.subplot);
    if (typeof value === 'string' && value.trim()) {
        return [value.trim()];
    }
    if (Array.isArray(value)) {
        return (value as unknown[]).map(v => String(v).trim()).filter(Boolean);
    }
    return [];
}

/** Every spelling of the Pulse Update property a scene note may carry, current name first. */
export const PULSE_UPDATE_KEYS = [
    'Pulse Update',
    'PulseUpdate',
    'pulseupdate',
    'Beats Update',
    'BeatsUpdate',
    'beatsupdate',
    'Review Update',
    'ReviewUpdate',
    'reviewupdate'
];

export function getPulseUpdateFlag(fm: Record<string, unknown> | undefined): unknown {
    if (!fm) return undefined;
    for (const key of PULSE_UPDATE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(fm, key)) {
            return (fm)[key];
        }
    }
    return undefined;
}

/**
 * The stamp a finished run leaves in Pulse Update, "<date and time> by <model>",
 * as opposed to the author's flag or words. The date is in the author's
 * language, so this checks its parts: a four-digit year, a clock time, and no
 * more than one word (the month). "Redo by Friday" is the author's. In doubt
 * it is the author's: a stamp left behind does no harm, lost words do.
 */
export function isPulseStamp(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const by = value.indexOf(' by ');
    if (by < 0) return false;
    const date = value.slice(0, by);
    const year = /(?<!\p{Nd})\p{Nd}{4}(?!\p{Nd})/u;
    const clock = /(?<!\p{Nd}|\p{Nd}\.)\p{Nd}{1,2}\s?[:.h]\s?\p{Nd}{2}(?!\.?\p{Nd})/u;
    return year.test(date) && clock.test(date) && (date.match(/\p{Script=Latin}{3,}/gu) ?? []).length <= 1;
}

/** Whether a Pulse Update value is a flag or a stamp (or empty), so replacing it loses none of the author's words. */
export function isPulseFlagOrStamp(value: unknown): boolean {
    if (value === null || value === undefined || typeof value === 'boolean' || value === 0 || value === 1) return true;
    return typeof value === 'string' && (/^\s*(yes|no|true|false|0|1)?\s*$/i.test(value) || isPulseStamp(value));
}

/**
 * When each scene's Pulse was last written, kept in the plugin's settings as
 * an ISO time (like Summary's). The stamp in the note is for the author and
 * is written in their language, so it is never read back as a date.
 */
type PulseTimestamps = Pick<RadialTimelinePlugin['settings'], 'aiUpdateTimestamps'>;

export function recordPulseUpdated(settings: PulseTimestamps, path: string, at: Date = new Date()): void {
    const timestamps = settings.aiUpdateTimestamps ?? (settings.aiUpdateTimestamps = {});
    timestamps[path] = { ...timestamps[path], pulseUpdated: at.toISOString() };
}

export function clearPulseUpdated(settings: PulseTimestamps, path: string): void {
    const sceneTimestamps = settings.aiUpdateTimestamps?.[path];
    if (sceneTimestamps) delete sceneTimestamps.pulseUpdated;
}

/**
 * Get the Summary Update flag from frontmatter (separate from Pulse).
 * Checks Summary Update first, then falls back to legacy Synopsis Update for migration.
 */
export function getSummaryUpdateFlag(fm: Record<string, unknown> | undefined): unknown {
    if (!fm) return undefined;
    const keys = [
        'Summary Update',
        'SummaryUpdate',
        'summaryupdate',
        // Legacy fallback — scenes may still have Synopsis Update from before the rename
        'Synopsis Update',
        'SynopsisUpdate',
        'synopsisupdate'
    ];
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(fm, key)) {
            return (fm)[key];
        }
    }
    return undefined;
}

function hasWordsContent(fm: Record<string, unknown>): boolean {
    const w1 = fm?.words;
    const w2 = (fm)['Words'];

    const parseWords = (val: unknown): number | undefined => {
        if (typeof val === 'number') return val;
        if (typeof val === 'string') {
            const cleaned = val.replace(/,/g, '');
            const parsed = parseFloat(cleaned);
            return isNaN(parsed) ? undefined : parsed;
        }
        return undefined;
    };

    const n1 = parseWords(w1);
    const n2 = parseWords(w2);
    const n = typeof n1 === 'number' ? n1 : (typeof n2 === 'number' ? n2 : undefined);
    return typeof n === 'number' && n > 0;
}

export function hasProcessableContent(fm: Record<string, unknown> | undefined): boolean {
    if (!fm) return false;

    const status = fm.Status || fm.status;
    const statusArray = Array.isArray(status) ? status : [status];
    const normalizedStatus = statusArray.map(value => typeof value === 'string' ? value.toLowerCase() : '').filter(Boolean);
    if (normalizedStatus.some(s => s === 'working' || s === 'complete')) return true;
    if (hasWordsContent(fm)) return true;
    return false;
}

/** A scene that already has Pulse: saved analysis, or a timestamp from before the stamp moved into Pulse Update. */
export function hasBeenProcessedForBeats(frontmatter: Record<string, unknown> | undefined): boolean {
    if (!frontmatter) return false;

    const hasTimestamp = !!(frontmatter['Pulse Last Updated'] ?? frontmatter['Beats Last Updated']);
    const hasAnalysis =
        !!frontmatter['previousSceneAnalysis'] ||
        !!frontmatter['currentSceneAnalysis'] ||
        !!frontmatter['nextSceneAnalysis'];

    return hasTimestamp || hasAnalysis;
}

export interface SceneDataQueryOptions {
    files?: TFile[];
}

export async function getAllSceneData(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    options: SceneDataQueryOptions = {}
): Promise<SceneData[]> {
    const scopedFiles = options.files;
    const sourcePath = plugin.settings.sourcePath.trim();
    const filesInPath = scopedFiles
        ? scopedFiles
        : vault.getMarkdownFiles().filter(file => isPathInExplicitFolderScope(file.path, sourcePath));

    const sceneDataPromises = filesInPath.map(async (file): Promise<SceneData | null> => {
        try {
            const content = await vault.read(file);
            const fmInfo = getFrontMatterInfo(content);
            if (!fmInfo || !(fmInfo as { exists?: boolean }).exists) {
                return null;
            }

            let frontmatter: Record<string, unknown> = {};
            try {
                const fmText = (fmInfo as { frontmatter?: string }).frontmatter ?? '';
                const parsed: unknown = fmText ? parseYaml(fmText) : {};
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected YAML mapping.');
                const rawFrontmatter = parsed as Record<string, unknown>;
                const mappings = getActiveFrontmatterMappings(plugin.settings);
                frontmatter = normalizeFrontmatterKeys(rawFrontmatter, mappings);
            } catch { // SAFE: unparseable frontmatter YAML — null excludes the file from scene data instead of guessing at fields
                return null;
            }

            const fileClass = frontmatter?.Class;
            if (typeof fileClass !== 'string' || fileClass.toLowerCase() !== 'scene') {
                return null;
            }

            const sceneNumber = extractSceneNumber(file.name);
            const sceneNumberLabel = extractSceneNumberLabel(file.name);
            const body = cleanEvidenceBody(
                extractBodyAfterFrontmatter(content, fmInfo).trim()
            );
            return { file, frontmatter, sceneNumber, sceneNumberLabel, body, sourceRevision: sceneSourceRevision(content), sourcePath: file.path };
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`Unable to read scene source "${file.path}": ${reason}`);
        }
    });

    const results = await Promise.all(sceneDataPromises);
    return results.filter((item): item is SceneData => item !== null);
}

export async function calculateSceneCount(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    mode: ProcessingMode
): Promise<number> {
    return (await pulseScenePaths(plugin, vault, mode)).length;
}

export async function pulseScenePaths(plugin: RadialTimelinePlugin, vault: Vault, mode: ProcessingMode): Promise<string[]> {
    const allScenes = await getAllSceneData(plugin, vault);
    allScenes.sort(compareScenesByOrder);

    const processableScenes = allScenes.filter(scene => {
        if (mode === 'flagged') {
            const pulseUpdateFlag = getPulseUpdateFlag(scene.frontmatter);
            return normalizeBooleanValue(pulseUpdateFlag) && hasProcessableContent(scene.frontmatter);
        }
        if (mode === 'open') {
            return plugin.openScenePaths.has(scene.file.path) && hasProcessableContent(scene.frontmatter);
        }
        return hasProcessableContent(scene.frontmatter);
    });

    if (mode === 'flagged' || mode === 'open' || mode === 'force-all') {
        return processableScenes.map(scene => scene.file.path);
    }

    if (mode === 'unprocessed') {
        return processableScenes.filter(scene => !hasBeenProcessedForBeats(scene.frontmatter))
            .map(scene => scene.file.path);
    }
    return [];
}

export async function calculateFlaggedCount(
    plugin: RadialTimelinePlugin,
    vault: Vault,
    mode: ProcessingMode
): Promise<number> {
    const allScenes = await getAllSceneData(plugin, vault);
    allScenes.sort(compareScenesByOrder);
    const isFlagged = (scene: SceneData) =>
        normalizeBooleanValue(getPulseUpdateFlag(scene.frontmatter));

    if (mode === 'flagged') {
        return allScenes.filter(isFlagged).length;
    }
    if (mode === 'force-all') return allScenes.length;
    if (mode === 'unprocessed') {
        return allScenes.filter(s => hasProcessableContent(s.frontmatter) && !hasBeenProcessedForBeats(s.frontmatter)).length;
    }
    return 0;
}

export async function getDistinctSubplotNames(
    plugin: RadialTimelinePlugin,
    vault: Vault
): Promise<string[]> {
    const scenes = await getAllSceneData(plugin, vault);
    const subplotCounts = new Map<string, number>();

    scenes.forEach(scene => {
        const subplotList = getSubplotNamesFromFM(scene.frontmatter);
        subplotList.forEach(subplot => {
            if (subplot) {
                subplotCounts.set(subplot, (subplotCounts.get(subplot) || 0) + 1);
            }
        });
    });

    const subplotArray = Array.from(subplotCounts.entries()).map(([subplot, count]) => ({
        subplot,
        count
    }));

    subplotArray.sort(compareSubplotOrder);

    return subplotArray.map(item => item.subplot);
}
