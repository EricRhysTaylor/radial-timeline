import { describe, expect, it } from 'vitest';
import { FakeElement } from './mocks/fakeDom';
import { renderInquiryChecks } from '../src/settings/sections/inquiryTestResults';
import key from './fixtures/model-onboarding/answer-key.json';
import { continuityQuestion, inquiryQuestion, matchInquiryFaults, THREADS_ID } from '../src/ai/certification/inquiryChecks';

describe('Inquiry on The Tidewater Ledger', () => {
    it('asks two independent questions without revealing the answer key', () => {
        const threads = inquiryQuestion(THREADS_ID);
        const continuity = inquiryQuestion(continuityQuestion.id);
        expect(threads.standardPrompt).toBe('Which narrative threads appear introduced but never meaningfully resolved or transformed?');
        expect(continuity.standardPrompt).toMatch(/contradict/);
        for (const prompt of [threads.standardPrompt, continuity.standardPrompt]) {
            expect(prompt).not.toMatch(/Jonah|box 14|August|March|Elias/i);
        }
        expect(() => inquiryQuestion('invalid')).toThrow();
    });

    it('credits only abandoned threads on the first question, once per fault', () => {
        const result = matchInquiryFaults(THREADS_ID, key.faults, [
            'The brass key never pays off.', 'Box 14 is never opened.', 'The date changes from March to August.'
        ]);
        expect(result).toEqual([{ id: 'box-14-key', found: true }, { id: 'jonah-vanishes', found: false }]);
        expect(matchInquiryFaults(THREADS_ID, key.faults, ['Box 14 and Jonah disappear.'])?.every(r => r.found)).toBe(true);
    });

    it('requires both months in a single continuity finding', () => {
        const score = (texts: string[]) => matchInquiryFaults(continuityQuestion.id, key.faults, texts);
        expect(score(['Jonah died in March', 'Box 14 in August'])).toEqual([{ id: 'death-month', found: false }]);
        expect(score(['He drowned in AUGUST in scene 8 but March elsewhere.'])).toEqual([{ id: 'death-month', found: true }]);
        expect(matchInquiryFaults('setup-core', key.faults, ['March and August'])).toBeUndefined();
    });
});

it('shows the reviewed sample costs and distinguishes an unfinished answer from an unasked question', () => {
    const host = new FakeElement();
    renderInquiryChecks(host as unknown as HTMLElement);
    const table = host.children.find(el => el.tag === 'table');
    const body = table?.children.find(el => el.tag === 'tbody');
    const rows = body?.children.map(row => row.children.map(cell => cell.textContent));
    expect(rows).toEqual([
        ['Claude Opus 5.5', '2 of 2', 'Found', '$0.73'],
        ['Gemini 4 Carbon', 'Unfinished', 'Not tested', '$0.71'],
        ['Gemini 4 Hydrogen', '2 of 2', 'Found', '$0.29'],
        ['GPT-6.2 Sol', '2 of 2', 'Found', '$0.18']
    ]);
    expect(host.textContent).toContain('The Tidewater Ledger');
});
