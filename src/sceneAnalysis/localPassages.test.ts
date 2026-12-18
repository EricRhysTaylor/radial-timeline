import { describe, expect, it } from 'vitest';
import { pulseHighlight } from '../services/pulsePassage';
import { localPassages } from './localPassages';
import { passageFindings, passageInput, pulseLinesFrom } from './passageLookup';

function search(current: string, text: string) {
    const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: [text] }));
    return localPassages(passageInput(findings, { current }))[findings[0].key]?.[0];
}

describe('conservative local passage search', () => {
    it('requires two distinct roots in one paragraph even with repetition, phrases and variants', () => {
        const finding = 'Walks + / She walked, walking through forests.';
        expect(search('She walked, walking alone.\nThe forest was quiet.', finding)).toBeUndefined();
        expect(search('She walked in the forest.', finding)?.quote).toBe('She walked in the forest.');
        expect(search('Mr. Bennet was there.', 'Bennet + / Mr. Bennet was there.')).toBeUndefined();
    });

    it('finds the strongest sentence in the top paragraph and verifies its exact editor position', () => {
        const sentence = '“My temper would perhaps be called resentful.”';
        const body = '---\r\nnotes: resentful temper\r\n---\r\n%% resentful temper %%\r\n' +
            '🌙 Mr. Li looked away. ' + 'The clock struck. '.repeat(10) + sentence + '\r\nHe lost his temper.\r\nThe clock stopped.';
        const ref = search(body, 'Self-awareness + / His admission of a resentful temper.');
        expect(ref?.quote).toBe(sentence);
        expect(pulseHighlight(body, sentence, ref?.context)?.target?.[0]).toBe(body.indexOf(sentence));
    });

    it('skips a weak top match even when a lower ranked paragraph contains two roots', () => {
        const long = 'The clock struck. '.repeat(20) + 'His temper was resentful.';
        expect(search(long + '\nHe lost his temper.', 'Temper + / Resentful.')).toBeUndefined();
    });

    it('rejects ambiguous, hidden and unsupported matches', () => {
        const line = 'Silver bells rang.';
        const finding = 'Sound + / Silver bells.';
        expect(search(line + '\n' + line, finding)).toBeUndefined();
        expect(search('# Silver bells\n<!-- Silver bells -->\n%%Silver bells%%', finding)).toBeUndefined();
        expect(search('She opened the door.', finding)).toBeUndefined();
    });

    it('leaves a finding unlinked when another paragraph shares the same words', () => {
        const scene = 'Anna and Ben crossed the yard together.\nBen looked back at Anna and said nothing.\nThe rain started.';
        expect(search(scene, 'Anna and Ben avoid naming the betrayal + / The silence carries the scene.')).toBeUndefined();
        // A word only one of them has settles it.
        const told = 'Anna and Ben crossed the yard together.\nBen looked back at Anna in silence.\nThe rain started.';
        expect(search(told, 'Anna and Ben avoid naming the betrayal + / The silence carries the scene.')?.quote).toBe('Ben looked back at Anna in silence.');
        // So does a phrase only one of them has.
        const lamp = 'She lit the silver lantern by the door.\nThe lantern was dull, the spoons silver.\nThe rain started.';
        expect(search(lamp, 'Light + / The silver lantern glows.')?.quote).toBe('She lit the silver lantern by the door.');
    });

    it('keeps each finding in its scene, skips the grade and leaves unmatched findings untouched', () => {
        const lines = pulseLinesFrom({
            previousSceneAnalysis: ['Arrival + / Lantern glows.'],
            currentSceneAnalysis: ['A / Lantern glows.', 'Missing ? / River crossing.'],
            nextSceneAnalysis: ['Return + / Lantern glows.']
        });
        const findings = passageFindings(lines);
        const input = passageInput(findings, {
            previous: 'A lantern glowed faintly.',
            current: 'The lantern glows.',
            next: 'A lantern glows again after the river crossing.'
        });
        expect(localPassages(input)).toEqual({
            [findings[0].key]: [{ scene: 'previous', quote: 'A lantern glowed faintly.', context: expect.any(String) }],
            [findings[2].key]: [{ scene: 'next', quote: 'A lantern glows again after the river crossing.', context: expect.any(String) }]
        });
    });
});
