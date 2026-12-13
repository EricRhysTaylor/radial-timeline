import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pulseRow, selectSavedPulseBlocks } from './SynopsisData';

describe('saved pulse in the scene hover', () => {
    const scene = {
        previousSceneAnalysis: '7 Mr Collins Proposes + / Sets up the refusal',
        currentSceneAnalysis: 'A / Netherfield dinner lands',
        nextSceneAnalysis: '9 Mrs Bennet Visits ? / Pays off the dinner'
    };

    it('shows the full saved triplet in reading order', () => {
        expect(selectSavedPulseBlocks(scene, true).map(block => block.key))
            .toEqual(['previousSceneAnalysis', 'currentSceneAnalysis', 'nextSceneAnalysis']);
    });

    it('shows only the scene itself when the full triplet is off', () => {
        expect(selectSavedPulseBlocks(scene, false)).toEqual([{ key: 'currentSceneAnalysis', text: scene.currentSceneAnalysis }]);
    });

    it('skips blocks the scene has no saved pulse for', () => {
        expect(selectSavedPulseBlocks({ currentSceneAnalysis: scene.currentSceneAnalysis }, true).map(block => block.key))
            .toEqual(['currentSceneAnalysis']);
        expect(selectSavedPulseBlocks({}, true)).toEqual([]);
        expect(selectSavedPulseBlocks({ currentSceneAnalysis: '  ', nextSceneAnalysis: '\n' }, true)).toEqual([]);
    });

    it('draws saved pulse without reading the AI switch', () => {
        // Saved results are the writer's data; only a new analysis needs AI.
        const source = readFileSync(resolve(process.cwd(), 'src/synopsis/SceneDetailsPanel.ts'), 'utf8');
        expect(source).toContain('selectSavedPulseBlocks(scene, showTripletNeighbors)');
        expect(source).not.toContain('enableAiSceneAnalysis');
    });
});

describe('Pulse rows in the scene hover', () => {
    it('uses the saved sign and preserves the comment', () => {
        expect(pulseRow('13 The call + / A setup / payoff')).toEqual({
            label: '13 The call', symbol: '+', comment: 'A setup / payoff', graded: false
        });
        expect(pulseRow('Lost time - / The journey is missing.').symbol).toBe('−');
        expect(pulseRow('Pacing ? / Hard to tell.').symbol).toBe('?');
    });

    it('reads a grade only on the current scene\'s first line, and keeps its scene number', () => {
        expect(pulseRow('- 14.2 b / Missed beat', true)).toEqual({ label: '14.2', symbol: 'B', comment: 'Missed beat', graded: true });
        expect(pulseRow('A / The call', true)).toEqual({ label: '', symbol: 'A', comment: 'The call', graded: true });
        expect(pulseRow('A quiet ending / No grade', true)).toMatchObject({ label: 'A quiet ending', graded: false });
        expect(pulseRow('13 Chapter B / Earlier').symbol).toBe('');
        expect(pulseRow('14 B / A neighbor never takes a grade').graded).toBe(false);
    });

    it('keeps unsigned notes and letter grades neutral even if a comment ends in a sign', () => {
        expect(pulseRow('14 B / An open question?').symbol).toBe('');
        expect(pulseRow('Quiet ending')).toEqual({ label: 'Quiet ending', symbol: '', comment: '', graded: false });
    });
});
