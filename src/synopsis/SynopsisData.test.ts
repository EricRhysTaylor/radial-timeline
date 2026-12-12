import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pulseFinding, selectSavedPulseBlocks } from './SynopsisData';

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

describe('Pulse finding labels', () => {
    it('uses the saved sign and preserves the comment', () => {
        expect(pulseFinding('13 The call + / A setup / payoff')).toEqual({
            label: '13 The call', symbol: '+', comment: 'A setup / payoff'
        });
        expect(pulseFinding('Lost time - / The journey is missing.').symbol).toBe('−');
        expect(pulseFinding('Pacing ? / Hard to tell.').symbol).toBe('?');
    });

    it('separates only the current grade and keeps a saved scene number', () => {
        expect(pulseFinding('- 14.2 b / Missed beat', 'B')).toEqual({ label: '14.2', symbol: 'B', comment: 'Missed beat' });
        expect(pulseFinding('A / The call', 'A')).toEqual({ label: '', symbol: 'A', comment: 'The call' });
        expect(pulseFinding('A quiet ending / No grade', 'A').label).toBe('A quiet ending');
        expect(pulseFinding('13 Chapter B / Earlier').symbol).toBe('');
    });

    it('keeps unsigned notes and letter grades neutral even if a comment ends in a sign', () => {
        expect(pulseFinding('14 B / An open question?').symbol).toBe('');
        expect(pulseFinding('Quiet ending')).toEqual({ label: 'Quiet ending', symbol: '', comment: '' });
    });
});
