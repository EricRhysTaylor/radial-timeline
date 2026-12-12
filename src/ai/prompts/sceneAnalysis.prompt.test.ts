import { describe, expect, it } from 'vitest';
import { buildSceneAnalysisPrompt, getSceneAnalysisJsonSchema, type SceneAnalysisPromptScenes } from './sceneAnalysis';
import { validateJsonResponse } from '../runtime/jsonValidator';

const prev = { body: 'Previous scene body', sceneNumber: 23 };
const current = { body: 'Current scene body', sceneNumber: 24 };
const next = { body: 'Next scene body', sceneNumber: 25 };

const cases: Array<{ name: string; scenes: SceneAnalysisPromptScenes }> = [
    { name: 'single scene', scenes: { prev: null, current, next: null } },
    { name: 'first scene', scenes: { prev: null, current, next } },
    { name: 'last scene', scenes: { prev, current, next: null } },
    { name: 'middle scene', scenes: { prev, current, next } }
];

/** The example answer a prompt shows the model. */
function exampleIn(prompt: string): string {
    const start = prompt.indexOf('{\n');
    const end = prompt.indexOf('\n}\n', start);
    return prompt.slice(start, end + 2);
}

describe('Scene analysis prompt boundaries', () => {
    it('includes empty boundary arrays for a single-scene prompt', () => {
        const prompt = buildSceneAnalysisPrompt({ prev: null, current, next: null });
        expect(prompt).toContain('"previousSceneAnalysis": []');
        expect(prompt).toContain('"nextSceneAnalysis": []');
    });

    it('includes an empty previous array for first-scene prompts', () => {
        const prompt = buildSceneAnalysisPrompt({ prev: null, current, next });
        expect(prompt).toContain('"previousSceneAnalysis": []');
        expect(prompt).not.toContain('"nextSceneAnalysis": []');
    });

    it('includes an empty next array for last-scene prompts', () => {
        const prompt = buildSceneAnalysisPrompt({ prev, current, next: null });
        expect(prompt).toContain('"nextSceneAnalysis": []');
        expect(prompt).not.toContain('"previousSceneAnalysis": []');
    });
});

describe.each(cases)('Scene analysis prompt: $name', ({ scenes }) => {
    const prompt = buildSceneAnalysisPrompt(scenes);

    it('explains the grade and every sign, whatever the position', () => {
        expect(prompt).toContain('A = nearly perfect, C = needs improvement');
        expect(prompt).toContain('"+" positive');
        expect(prompt).toContain('"-" negative');
        expect(prompt).toContain('"?" neutral');
    });

    it('shows an example that the Pulse schema accepts', () => {
        const validation = validateJsonResponse(exampleIn(prompt), getSceneAnalysisJsonSchema());
        expect(validation.ok).toBe(true);
    });

    it('includes only the scenes it has, each under its own heading', () => {
        expect(prompt.includes('Previous scene (23):\nPrevious scene body')).toBe(scenes.prev !== null);
        expect(prompt).toContain('Current scene (24):\nCurrent scene body');
        expect(prompt.includes('Next scene (25):\nNext scene body')).toBe(scenes.next !== null);
    });
});

describe('Scene analysis prompt scene numbers', () => {
    it('leaves the number out of the heading of a scene that has none', () => {
        const prompt = buildSceneAnalysisPrompt({ prev: null, current: { body: 'Body', sceneNumber: null }, next: null });
        expect(prompt).toContain('Current scene:\nBody');
        expect(prompt).not.toContain('N/A');
    });
});

describe('Pulse schema', () => {
    const valid = {
        previousSceneAnalysis: [],
        currentSceneAnalysis: [{ title: 'Stakes', sign: '+', comment: 'Clear' }],
        nextSceneAnalysis: [],
        sceneGrade: 'B',
        improvement: 'Tighten the middle'
    };
    const check = (answer: unknown) => validateJsonResponse(JSON.stringify(answer), getSceneAnalysisJsonSchema()).ok;

    it('accepts a grade of A, B or C and a sign of +, - or ?', () => {
        expect(check(valid)).toBe(true);
    });

    it('rejects a letter where a sign belongs, and a sign where the grade belongs', () => {
        expect(check({ ...valid, currentSceneAnalysis: [{ title: 'Stakes', sign: 'A', comment: 'Clear' }] })).toBe(false);
        expect(check({ ...valid, sceneGrade: '+' })).toBe(false);
    });

    it('rejects an answer with no grade', () => {
        const { sceneGrade: _sceneGrade, ...noGrade } = valid;
        expect(check(noGrade)).toBe(false);
    });
});
