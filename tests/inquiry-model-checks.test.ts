import { describe, expect, it } from 'vitest';
import { FakeElement } from './mocks/fakeDom';
import { renderTestTable } from '../src/settings/sections/modelTestResults';
import { checkGroups, modelChecks } from '../src/ai/certification/modelChecks';
import { BUILTIN_MODELS } from '../src/ai/registry/builtinModels';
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

describe('Model test results', () => {
    it('dates every recorded test, including unfinished runs, with no duplicate or unavailable models', () => {
        for (const check of Object.values(modelChecks)) {
            expect(new Set(check.runs.map(r => r.model)).size).toBe(check.runs.length);
            for (const row of check.runs) {
                expect(BUILTIN_MODELS.some(m => m.id === row.model)).toBe(true);
                expect(new Date(row.tested).toISOString().slice(0, 10)).toBe(row.tested);
                expect(row.cost).toBeGreaterThan(0);
                if (row.result !== null) expect(row.result >= 0 && row.result <= check.total).toBe(true);
            }
        }
    });

    it('keeps both dates on separate questions and omits dates for questions never run', () => {
        const host = new FakeElement();
        renderTestTable(host as unknown as HTMLElement, 'inquiry');
        const rows = host.all().find(e => e.tag === 'tbody')!.children;
        const dates = (name: string) => rows.find(row => row.textContent.includes(name))!
            .all().filter(el => el.tag === 'time').map(el => el.attributes.datetime);
        expect(dates('Sol')).toEqual(['2026-12-19', '2026-12-20']);
        expect(dates('Carbon')).toEqual(['2026-12-19']);
        expect(dates('Astra')).toEqual(['2026-12-11']);
        expect(rows.find(row => row.textContent.includes('Carbon'))!.textContent).toContain('Unfinished');
        expect(rows.find(row => row.textContent.includes('Carbon'))!.textContent).toContain('Not tested');
        expect(rows.find(row => row.textContent.includes('Sol'))!.textContent).toContain('$0.18');
    });

    it('replaces the table for each task and keeps small sample costs distinct from zero', () => {
        const host = new FakeElement();
        for (const task of [...checkGroups.basic, ...checkGroups.advanced]) {
            renderTestTable(host as unknown as HTMLElement, task);
            expect(host.all().filter(el => el.tag === 'table')).toHaveLength(1);
            if (task === 'claude') {
                expect(host.all().find(el => el.tag === 'time')?.attributes.datetime).toBe('2026-12-21');
                const rows = host.all().filter(el => el.tag === 'tr').slice(1);
                expect(rows.map(row => row.children.map(c => c.textContent))).toEqual([
                    ['Opus 5.6', '3 · 3 · 3', '95 s', '$0.66'],
                    ['Opus 5.5', '3 · 3 · 3', '133 s', '$0.69'],
                    ['Sonnet 5.6', '3 · 3 · 3', '122 s', '$0.40'],
                    ['Sonnet 5.5', '3 · 2 · 2', '66 s', '$0.29']
                ]);
                continue;
            }
            if (task === 'gossamer') {
                expect(host.textContent).toMatch(/Sonnet 5\.6/);
                expect(host.textContent).toMatch(/Opus 5\.6/);
                expect(host.textContent).toMatch(/Opus 5\.5/);
            }
            expect(host.all().filter(el => el.tag === 'time')).toHaveLength(
                modelChecks[task].runs.length + (task === 'inquiry' ? modelChecks.continuity.runs.length : 0));
            expect(host.all().some(el => el.text === '$0.00')).toBe(false);
            expect(host.textContent).not.toContain('settings.ai.');
            if (task === 'pulse') {
                const rows = host.all().filter(el => el.tag === 'tr').map(el => el.textContent);
                expect(rows.filter(r => r.includes('2 of 2'))).toHaveLength(1);
                expect(rows.find(r => r.includes('Opus'))).toContain('2 of 2');
                expect(rows.filter(r => r.includes('1 of 2'))).toHaveLength(3);
            }
            if (task === 'links') {
                expect(host.textContent).toContain('47 of 53');
                expect(host.textContent).toContain('38 of 53');
                expect(host.textContent).toContain('$0.0076');
            }
        }
    });
});
