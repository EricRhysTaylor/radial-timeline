import { LOCAL_LLM_REVIEW_WARNING } from './safeWritePolicy';
import { describe, expect, it } from 'vitest';
import { formatFindingLine, formatGradeLine, formatPulseLines, readFindingLine, readGradeLine, readSavedGrade } from './pulseLines';
import { extractSceneNumberLabel } from './data';
import { purgePulseFields } from './Maintenance';
import { parsePulseAnalysisResponse } from './responseParsing';
import { readPulseGrade } from '../utils/sceneHelpers';
import type { PulseFinding, ScenePulse } from './types';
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

    it('preserves trailing decimal zeros in scene numbers like 1.10', () => {
        expect(extractSceneNumberLabel('01.10 Meeting.md')).toBe('1.10');
        expect(extractSceneNumberLabel('0 Prologue.md')).toBe('0');
        const lines = formatPulseLines(pulse, {
            prev: { sceneNumber: 1.9, sceneNumberLabel: '1.9' },
            current: { sceneNumber: 1.1, sceneNumberLabel: '1.10' },
            next: { sceneNumber: 2.2, sceneNumberLabel: '2.20' },
        });
        expect(lines.currentSceneAnalysis[0]).toBe(`1.10 B / ${pulse.improvement}`);
        expect(lines.nextSceneAnalysis[0]).toMatch(/^2\.20 /);
    });

    it('purges Pulse Review Warning fields alongside Pulse analysis', () => {
        const fm: Record<string, unknown> = { 'Pulse Review Warning': LOCAL_LLM_REVIEW_WARNING, Title: 'Keep' };
        expect(purgePulseFields(fm)).toBe(true);
        expect(fm).toEqual({ Title: 'Keep' });
    });
});

describe('Pulse lines read back as they were written', () => {
    const findings: Array<[number | null, PulseFinding]> = [
        [13, { title: 'Setup', sign: '+', comment: 'Introduces the letter.' }],
        [null, { title: 'Trust / betrayal', sign: '-', comment: 'Clarify motive / risk.' }],
        [null, { title: 'Cause / Effect', sign: '+', comment: '' }],
        [14.5, { title: 'Self-made man', sign: '?', comment: 'Who knows? Maybe - maybe not.' }],
        [null, { title: 'Quiet ending', sign: '+', comment: '' }],
        [null, { title: 'Cause / Effect', sign: '?', comment: '' }],
        [13, { title: 'Pourquoi / comment ?', sign: '?', comment: '' }],
        [null, { title: 'Qui le sait ? / Qui se tait ?', sign: '?', comment: '' }],
        [null, { title: 'Qui le sait ? / Le silence', sign: '+', comment: '' }],
        [null, { title: 'Le secret', sign: '?', comment: 'Pourquoi / comment le cacher ?' }],
        [2, { title: 'B', sign: '-', comment: 'A title that is a letter' }],
        [null, { title: '', sign: '-', comment: 'A finding with no title' }],
        [null, { title: '', sign: '+', comment: 'Another with no title' }]
    ];

    it.each(findings)('finding line for scene %s', (sceneNumber, finding) => {
        const read = readFindingLine(formatFindingLine(sceneNumber, finding));
        const label = [sceneNumber === null ? '' : String(sceneNumber), finding.title].filter(Boolean).join(' ');
        expect(read).toEqual({ label, sign: finding.sign, comment: finding.comment });
    });

    it.each([[24, 'A'], [4.5, 'B'], [null, 'C']] as const)('grade line for scene %s', (sceneNumber, grade) => {
        const line = formatGradeLine(sceneNumber, grade, 'Sharpen the reveal / cut the aside.');
        expect(readGradeLine(line)).toEqual({
            sceneNumber: sceneNumber === null ? '' : String(sceneNumber), grade, improvement: 'Sharpen the reveal / cut the aside.'
        });
        expect(readFindingLine(line).sign).toBeNull();
    });

    it('reads every line of a saved Pulse back to the answer it came from', () => {
        const saved = formatPulseLines(pulse, { prev: scene(23), current: scene(24), next: scene(25) });
        const current = saved.currentSceneAnalysis;
        expect(readGradeLine(current[0])).toEqual({ sceneNumber: '24', grade: 'B', improvement: pulse.improvement });
        expect(current.slice(1).map(readFindingLine)).toEqual(
            pulse.currentSceneAnalysis.map(({ title, sign, comment }) => ({ label: title, sign, comment }))
        );
        expect(readFindingLine(saved.previousSceneAnalysis[0]).label).toBe('23 First-rescue echo');
        expect(readFindingLine(saved.nextSceneAnalysis[0]).label).toBe('25 Trust and secrecy');
    });

    it('reads a grade only from a whole grade line', () => {
        expect(readSavedGrade('- 14 b / Missed beat')).toBe('B');
        expect(readSavedGrade('\n  C\n')).toBe('C');
        // A first line that merely starts with a capital letter is not a grade.
        expect(readSavedGrade('A quiet ending / No grade')).toBeUndefined();
        expect(readSavedGrade('14 Chapter B / Earlier')).toBeUndefined();
        expect(readSavedGrade('14 B + / A finding, not a grade')).toBeUndefined();
        expect(readPulseGrade({ currentSceneAnalysis: 'A quiet ending / No grade' } as TimelineItem)).toBeUndefined();
    });

    it('keeps a comment that ends in " ?", as French writes a question', () => {
        expect(readFindingLine('Le secret + / Pourquoi le cacher ?')).toEqual({ label: 'Le secret', sign: '+', comment: 'Pourquoi le cacher ?' });
        // With no comment on the line, the question mark is the sign.
        expect(readFindingLine('Implant mystery ?')).toEqual({ label: 'Implant mystery', sign: '?', comment: '' });
    });

    it('reads a line that 9.3.0 saved for a title with a slash, a "?" sign and no comment', () => {
        // Every version up to 9.3.0 wrote { title: 'Cause / Effect', sign: '?', comment: '' } as this line.
        expect(readFindingLine('Cause / Effect ?')).toEqual({ label: 'Cause / Effect', sign: '?', comment: '' });
        expect(readFindingLine('13 Pourquoi / comment ? ?')).toEqual({ label: '13 Pourquoi / comment ?', sign: '?', comment: '' });
        // The plugin always writes a sign before a comment. A line typed by hand without one reads as the same shape.
        expect(readFindingLine('Le secret / Pourquoi le cacher ?')).toEqual({ label: 'Le secret / Pourquoi le cacher', sign: '?', comment: '' });
    });

    it('writes a title with a slash, a "?" sign and no comment as 9.3.0 did', () => {
        expect(formatFindingLine(null, { title: 'Cause / Effect', sign: '?', comment: '' })).toBe('Cause / Effect ?');
    });

    it('reads a minus sign typed as "−" as "-"', () => {
        expect(readFindingLine('Lost time − / Typed with a minus sign')).toMatchObject({ label: 'Lost time', sign: '-' });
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
