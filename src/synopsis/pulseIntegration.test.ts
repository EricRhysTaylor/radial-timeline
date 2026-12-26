import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { makeFile } from '../../tests/helpers/obsidianFixtures';
import type RadialTimelinePlugin from '../main';
import { ChangeType, createSnapshot, detectChanges } from '../renderer/ChangeDetection';
import { getFillForScene, PULSE_GRADE_FILLS } from '../renderer/utils/SceneFill';
import { LOCAL_LLM_REVIEW_WARNING } from '../sceneAnalysis/safeWritePolicy';
import { setSceneAnalysisReviewWarning, updateSceneAnalysis } from '../sceneAnalysis/FileUpdater';
import { formatPulseLines } from '../sceneAnalysis/pulseLines';
import { parsePulseAnalysisResponse } from '../sceneAnalysis/responseParsing';
import { SceneDataService } from '../services/SceneDataService';
import { createSearchState } from '../services/searchState';
import { DEFAULT_SETTINGS } from '../settings/defaults';
import { extractGradeFromScene, readPulseGrade } from '../utils/sceneHelpers';
import { pulseRow, selectSavedPulseBlocks } from './SynopsisData';

vi.mock('../utils/logVaultOps', () => ({ snapshotFrontmatterFields: vi.fn() }));

vi.mock('../services/VersionCheckService', () => ({ getVersionCheckService: () => ({ isUpdateAvailable: () => false }) }));

const answer = {
    sceneGrade: 'A', improvement: 'Sharpen the reveal.',
    previousSceneAnalysis: [{ title: 'Setup', sign: '+', comment: 'Introduces the letter.' }],
    currentSceneAnalysis: [{ title: 'Trust / betrayal', sign: '-', comment: 'Clarify motive / risk.' }],
    nextSceneAnalysis: [{ title: 'Aftermath', sign: '?', comment: 'Who knows?' }]
};

function fixture() {
    const file = makeFile('Story/14 The Villa.md');
    const frontmatter: Record<string, unknown> = { Class: 'Scene', Act: 1, Subplot: ['Main Plot'] };
    // Exercise the real writer and timeline ingest against the same in-memory note.
    const app = {
        vault: { getMarkdownFiles: () => [file] },
        metadataCache: { getFileCache: () => ({ frontmatter }) },
        fileManager: { processFrontMatter: async (_file: unknown, edit: (fm: typeof frontmatter) => void) => edit(frontmatter) }
    } as unknown as App;
    const settings = { ...DEFAULT_SETTINGS, aiUpdateTimestamps: {}, sourcePath: 'Story', showFullTripletAnalysis: true };
    const plugin = { app, settings } as unknown as RadialTimelinePlugin;
    const service = new SceneDataService(app, settings);
    const read = async () => (await service.getSceneData())[0];
    const snapshot = async () => createSnapshot([await read()], new Set(), createSearchState(), 'narrative', settings, null);
    async function write(grade: string, sceneNumber: number | null = 14) {
        const parsed = parsePulseAnalysisResponse(JSON.stringify({ ...answer, sceneGrade: grade }));
        const lines = formatPulseLines(parsed, {
            prev: { sceneNumber: 13 }, current: { sceneNumber }, next: { sceneNumber: 15 }
        });
        expect(await updateSceneAnalysis(app.vault, file, lines, plugin, 'test')).toBe(true);
        return read();
    }
    return { app, file, plugin, frontmatter, read, snapshot, write };
}

describe('Pulse JSON through scene notes and timeline details', () => {
    it.each([['A', 14], ['B', 14.5], ['C', null]] as const)('agrees on grade %s for scene %s', async (grade, number) => {
        const { write, plugin } = fixture();
        const scene = await write(grade, number);
        const squares = new Map<string, string>();
        extractGradeFromScene(scene, 'key', squares, plugin);
        expect(squares.get('key')).toBe(grade);
        expect(getFillForScene(scene, {}, undefined, true, false, false, true)).toBe(PULSE_GRADE_FILLS[grade]);
        const hover = selectSavedPulseBlocks(scene, false);
        const pinned = selectSavedPulseBlocks(scene, true);
        expect(hover).toEqual([pinned[1]]);
        const lead = hover[0].text.split('\n')[0];
        expect(pulseRow(lead, true)).toEqual({
            label: number === null ? '' : String(number), symbol: grade, comment: answer.improvement, graded: true
        });
        expect(pulseRow(pinned[0].text)).toMatchObject({ label: '13 Setup', symbol: '+' });
        expect(pulseRow(pinned[2].text)).toMatchObject({ label: '15 Aftermath', symbol: '?' });
    });

    it('preserves the sign even when a finding title and comment both contain slashes', async () => {
        const scene = await fixture().write('B');
        expect(pulseRow(scene.currentSceneAnalysis!.split('\n')[1])).toEqual({
            label: 'Trust / betrayal', symbol: '−', comment: 'Clarify motive / risk.', graded: false
        });
    });

    it('refreshes a warning without losing the old grade, and clears it after a successful retry', async () => {
        const { write, read, snapshot, app, file, plugin } = fixture();
        await write('A');
        const initial = await snapshot();
        await expect(write('+')).rejects.toThrow(/schema/i);
        await setSceneAnalysisReviewWarning(app.vault, file, plugin, LOCAL_LLM_REVIEW_WARNING);
        expect(readPulseGrade(await read())).toBe('A');
        const failed = await snapshot();
        expect(detectChanges(initial, failed).updateStrategy).toBe('selective');
        const saved = await write('A');
        expect(saved.rawFrontmatter?.['Pulse Review Warning']).toBeUndefined();
        expect(detectChanges(failed, await snapshot()).changeTypes.has(ChangeType.SYNOPSIS)).toBe(true);
        await write('C');
        expect(detectChanges(initial, await snapshot()).updateStrategy).toBe('full');
    });

    it('refreshes neighboring notes and the context switch while the grade stays the same', async () => {
        const { write, snapshot, frontmatter, plugin } = fixture();
        await write('B');
        const initial = await snapshot();
        delete frontmatter.previousSceneAnalysis;
        const first = await snapshot();
        expect(detectChanges(initial, first).updateStrategy).toBe('selective');
        frontmatter.nextSceneAnalysis = ['15 Another ending ? / Check this'];
        const edited = await snapshot();
        expect(detectChanges(first, edited).updateStrategy).toBe('selective');
        plugin.settings.showFullTripletAnalysis = false;
        expect(detectChanges(edited, await snapshot()).updateStrategy).toBe('selective');
    });
});
