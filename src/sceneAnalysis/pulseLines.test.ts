import { describe, expect, it } from 'vitest';
import { formatPulseLines } from './pulseLines';
import { parsePulseAnalysisResponse } from './responseParsing';
import { readPulseGrade } from '../utils/sceneHelpers';
import type { ScenePulse } from './types';
import type { TimelineItem } from '../types';

const pulse: ScenePulse = {
    previousSceneAnalysis: [
        { title: 'First-rescue echo', sign: '+', comment: 'Parallels the later desperation' },
        { title: 'Implant mystery', sign: '?', comment: 'Foreshadows the puzzle' }
    ],
    currentSceneAnalysis: [
        { title: 'Harsh environment pressure', sign: '+', comment: 'Escalates the stakes' },
        { title: 'Repeated survival beats', sign: '-', comment: 'Third setback adds little' }
    ],
    nextSceneAnalysis: [
        { title: 'Trust and secrecy', sign: '+', comment: 'Reflects earlier disclosure' }
    ],
    sceneGrade: 'B',
    improvement: 'Tighten pacing in the survival beats'
};

const scene = (sceneNumber: number | null) => ({ sceneNumber });

describe('Pulse lines saved in a scene note', () => {
    it('keeps the saved format, with the plugin\'s own scene numbers', () => {
        expect(formatPulseLines(pulse, { prev: scene(23), current: scene(24), next: scene(25) })).toEqual({
            previousSceneAnalysis: [
                '23 First-rescue echo + / Parallels the later desperation',
                'Implant mystery ? / Foreshadows the puzzle'
            ],
            currentSceneAnalysis: [
                '24 B / Tighten pacing in the survival beats',
                'Harsh environment pressure + / Escalates the stakes',
                'Repeated survival beats - / Third setback adds little'
            ],
            nextSceneAnalysis: [
                '25 Trust and secrecy + / Reflects earlier disclosure'
            ]
        });
    });

    it('writes no number for a scene that has none', () => {
        const lines = formatPulseLines(pulse, { prev: scene(null), current: scene(null), next: scene(null) });
        expect(lines.currentSceneAnalysis[0]).toBe('B / Tighten pacing in the survival beats');
        expect(lines.previousSceneAnalysis[0]).toBe('First-rescue echo + / Parallels the later desperation');
        expect(lines.nextSceneAnalysis[0]).toBe('Trust and secrecy + / Reflects earlier disclosure');
    });

    it.each([24, 4.5, null])('saves a grade line the number squares can read back (scene %s)', sceneNumber => {
        const lines = formatPulseLines(pulse, { prev: null, current: scene(sceneNumber), next: null });
        // SceneDataService joins the saved list with line breaks before the timeline reads it.
        const saved = { currentSceneAnalysis: lines.currentSceneAnalysis.join('\n') } as TimelineItem;
        expect(readPulseGrade(saved)).toBe('B');
    });

    it('saves no lines for a neighbor the scene does not have, whatever the AI sent', () => {
        const lines = formatPulseLines(pulse, { prev: null, current: scene(1), next: null });
        expect(lines.previousSceneAnalysis).toEqual([]);
        expect(lines.nextSceneAnalysis).toEqual([]);
    });

    it('keeps each pulse point on one line when its text has line breaks', () => {
        const lines = formatPulseLines({
            ...pulse,
            currentSceneAnalysis: [{ title: 'Two\nlines', sign: '-', comment: 'First part\r\n\r\nsecond   part' }],
            improvement: 'Cut the\nsecond flashback'
        }, { prev: null, current: scene(7), next: null });
        expect(lines.currentSceneAnalysis).toEqual([
            '7 B / Cut the second flashback',
            'Two lines - / First part second part'
        ]);
    });
});

describe('Pulse answer parsing', () => {
    const answer = (patch: Record<string, unknown> = {}) => JSON.stringify({ ...pulse, ...patch });

    it('returns the answer as typed data', () => {
        expect(parsePulseAnalysisResponse(answer())).toEqual(pulse);
    });

    it('reads an answer wrapped in a code fence', () => {
        expect(parsePulseAnalysisResponse('```json\n' + answer() + '\n```')).toEqual(pulse);
    });

    it.each([
        ['a sign where the grade belongs', { sceneGrade: '+' }],
        ['a letter where a sign belongs', { currentSceneAnalysis: [{ title: 'Stakes', sign: 'A', comment: 'Clear' }] }],
        ['a property the schema does not have', { scene: '24' }]
    ])('fails on %s and never rewrites it', (_name, patch) => {
        expect(() => parsePulseAnalysisResponse(answer(patch))).toThrow(/schema/i);
    });

    it('fails on text that is not JSON', () => {
        expect(() => parsePulseAnalysisResponse('Here is my analysis of the scene.')).toThrow(/json/i);
    });
});
