import { describe, expect, it } from 'vitest';
import { pulseHighlight, pulseProse } from '../services/pulsePassage';
import { passageFindings, passageInput, passageRequest, pulseLinesFrom, verifyPassages } from './passageLookup';

const finding = 'Continuity - / Compare the pin and the module.';
const lines = pulseLinesFrom({ currentSceneAnalysis: ['2 B / Tighten prose.', finding] });
const previous = 'She found the binding pin at his hip.';
const current = '---\r\nprivate: secret\r\n---\r\n🌙 %%private%%Then she took the module from his ear.\r\n' +
    '<!-- private -->\r\n~~~editorialist-review\r\nprivate\r\n~~~\r\nHe stared.';
const input = passageInput(passageFindings(lines), { previous, current });
const second = 'Then she took the module from his ear.';
const key = input.findings[0].key;
const response = (primary: unknown, companion: unknown = 'NONE') => JSON.stringify({ F1: primary, F1b: companion });

describe('separate passage request', () => {
    it('sends only ungraded findings and clean spans with temporary IDs and no offsets', () => {
        const request = passageRequest(input);
        expect(request).toMatchObject({ feature: 'PulseAnalysis', task: 'PulsePassageLookup', bypassRoleTemplate: true });
        expect(request.userInput).not.toMatch(/secret|private|Tighten prose|start|\.md|context/);
        expect(request.userInput).toContain(finding);
        expect(input.scenes[1].paragraphs.map(p => p.text)).toEqual([second, 'He stared.']);
        expect(lines.currentSceneAnalysis).toEqual(['2 B / Tighten prose.', finding]);
    });
    it('only requests a companion for comparisons, and limits primary IDs to the indicated scene', () => {
        const findings = passageFindings(pulseLinesFrom({ currentSceneAnalysis: [finding, 'Tension + / Great.'] }));
        const data = passageInput(findings, { previous, current });
        expect(passageRequest(data).responseSchema).toMatchObject({
            properties: { F1: { enum: ['NONE', 'C2', 'C3'] }, F2: { type: 'string' }, F1b: { type: 'string' } },
            required: ['F1', 'F2', 'F1b']
        });
        expect(verifyPassages(data, '{"F1":"C2","F1b":"P1","F2":"NONE"}')?.[findings[1].key]).toEqual([]);
    });
    it('keeps verified links when another assignment selects the wrong scene or invents a suffix', () => {
        const points = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['Pin + / Details.', 'Voice + / Tone.'] }));
        const data = passageInput(points, { previous, current });
        expect(passageRequest(data).userInput).toContain('F1 (C only)');
        for (const invalid of ['P1', 'C2.99']) {
            const links = verifyPassages(data, JSON.stringify({ F1: invalid, F2: 'C2' }));
            expect(links).toMatchObject({ [points[1].key]: [{ quote: second }] });
            expect(links).not.toHaveProperty(points[0].key);
        }
    });
    it('splits at comments, keeps offsets intact and never reveals unclosed blocks', () => {
        const markdown = 'She %%private%% turned.<!-- private -->Hello\r\n~~~editorialist-review\nhidden';
        expect(pulseProse(markdown).map(p => p.text)).toEqual(['She', 'turned.', 'Hello']);
        expect(pulseProse('---\r\nsecret')).toEqual([]);
        expect(pulseHighlight(markdown, 'She turned.')).toBeUndefined();
        expect(pulseHighlight(markdown, 'Hello')?.target?.[0]).toBe(markdown.indexOf('Hello'));
    });
    it('uses occurrence and section for identical lines and permits unlinked findings', () => {
        const points = passageFindings(pulseLinesFrom({ currentSceneAnalysis: [finding, finding], nextSceneAnalysis: finding }));
        expect(new Set(points.map(f => f.key)).size).toBe(3);
        expect(verifyPassages(input, response('NONE'))).toEqual({ [key]: [] });
    });
    it('sorts a comparison by the original run and survives inserted paragraphs', () => {
        const refs = verifyPassages(input, response('C2', 'P1'))![key];
        expect(refs.map(ref => ref.quote)).toEqual([previous, second]);
        const moved = current.replace('🌙', 'Inserted text.\r\n🌙');
        expect(pulseHighlight(moved, second, refs[1].context)?.target?.[0]).toBe(moved.indexOf(second));
        expect(pulseHighlight(moved.replace('Then she', 'Once he'), second, refs[1].context)).toBeUndefined();
    });
    it('rejects unlisted paragraphs, wrong scenes, missing results and model-supplied text', () => {
        for (const invalid of ['invalid', '{}', '{"F1":"C2"}', response('C2-C3'), '{"F1":"C2","F1b":"NONE","extra":1}',
            response('C1'), response('P1'), response('C2', 'N1'), response('NONE', 'C2'),
            response({ quote: second }), response(['C2']), response('secret.md'), response(second)]) {
            expect(verifyPassages(input, invalid)).toBeUndefined();
        }
    });
    it('keeps only unambiguous passages and deduplicates the companion', () => {
        expect(verifyPassages(input, response('C2', 'C2'))![key]).toHaveLength(1);
        const repeated = passageInput(input.findings, { previous, current: second + '\n' + second });
        expect(verifyPassages(repeated, response('C1'))).toEqual({});
        expect(verifyPassages(repeated, response('C1', 'P1'))![key]).toMatchObject([{ quote: previous }]);
    });
    it('skips headings and extracts the strongest literal sentence without changing typography', () => {
        const sentence = '“The module is gone,” she said.';
        const body = '# Draft notes\nCHAPTER XIV.\n' + 'He was waiting for her. '.repeat(12) + sentence;
        const data = passageInput(input.findings, { current: body });
        expect(data.scenes[0].paragraphs.map(p => p.id)).toEqual(['C3']);
        expect(verifyPassages(data, response('C3.13'))![key][0].quote).toEqual(sentence);
        expect(passageRequest(data).userInput).not.toMatch(/CHAPTER|Draft notes/);
    });
    it('avoids repeating long lists in the prompt and still checks IDs locally', () => {
        const data = passageInput(input.findings, { current: 'The module went dark.\n'.repeat(501) });
        expect(passageRequest(data).responseSchema?.properties).toEqual({ F1: { type: 'string' }, F1b: { type: 'string' } });
        expect(verifyPassages(data, response('C502'))).toBeUndefined();
    });
    it('only suggests a unique combination of uncommon words and keeps honorifics intact', () => {
        const sentence = 'Mr. Lin picked up the module and the broken crystal.';
        const body = 'The module was gone.\n' + 'Outside the rain fell. '.repeat(11) + sentence;
        const points = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['Mystery + / Crystal module.'] }));
        const data = passageInput(points, { current: body });
        expect(data.findings[0].clue).toBe('C2');
        const vague = passageFindings(pulseLinesFrom({ currentSceneAnalysis: ['Mystery + / Their module.'] }));
        expect(passageInput(vague, { current: 'Their module was gone.' }).findings[0].clue).toBeUndefined();
        expect(verifyPassages(data, '{"F1":"C2.12"}')![points[0].key][0].quote).toBe(sentence);
        expect(passageInput(points, { current: body + '\nAnother crystal module.' }).findings[0].clue).toBeUndefined();
    });
    it('keeps the chosen part of a long sentence contiguous and within the length limit', () => {
        const body = 'Élodie 🌙 ' + 'walked slowly '.repeat(28) + 'module ' + 'on the road '.repeat(26) + 'home.';
        const data = passageInput(input.findings, { current: body });
        const choices = data.scenes[0].paragraphs[0].choices;
        const match = choices.find(c => c.text.includes('module'))!;
        expect(choices.every(c => c.text === body.slice(c.start, c.start + c.text.length))).toBe(true);
        const { quote, context } = verifyPassages(data, response(match.id))![key][0];
        expect(quote.length).toBeLessThanOrEqual(160);
        expect(quote).toContain('module');
        expect(body).toContain(quote);
        expect(pulseHighlight(body, quote, context)?.target).toEqual([body.indexOf(quote), body.indexOf(quote) + quote.length]);
    });
    it('uses the selected action even when the setup shares more words with the finding', () => {
        const action = 'She sank down and cried for half an hour.';
        const text = '🌙 Elizabeth heard the door close as he left the house after the proposal. ' +
            'She waited in silence to hear his carriage roll away. ' + action;
        const body = '---\r\nprivate: metadata\r\n---\r\n' + text;
        const data = passageInput(passageFindings(pulseLinesFrom({
            currentSceneAnalysis: ['Aftermath + / Elizabeth breaks down after the proposal.']
        })), { current: body });
        expect(passageRequest(data).userInput).toContain('C1.3 ' + action);
        for (const id of ['C1', 'C1.4', 'P1.3']) expect(verifyPassages(data, JSON.stringify({ F1: id }))).toBeUndefined();
        const [link] = verifyPassages(data, '{"F1":"C1.3"}')![data.findings[0].key];
        expect(link.quote).toBe(action);
        expect(pulseHighlight(body, action, link.context)?.target).toEqual([body.indexOf(action), body.length]);
    });
    it('distinguishes two uses of the same sentence by their surrounding prose', () => {
        const phrase = 'It was gone.';
        const body = phrase + ' ' + 'The glass trembled. '.repeat(10) + phrase;
        const data = passageInput(input.findings, { current: body });
        const refs = verifyPassages(data, response('C1.12', 'C1.1'))![key];
        expect(refs.map(r => pulseHighlight(body, r.quote, r.context)?.target?.[0])).toEqual([0, body.lastIndexOf(phrase)]);
    });
    it('keeps the opening quote with the dialogue when splitting a long sentence', () => {
        const lead = 'After waiting for her to go away and seeing that she would stay, he turned towards the window and murmured, ';
        const dialogue = '“You should have told me that the letter was meant for somebody else.”';
        const data = passageInput(input.findings, { current: lead + dialogue });
        expect(verifyPassages(data, response('C1.2'))![key][0].quote).toEqual(dialogue);
    });
    it('prefers a clause break and skips indivisible oversized words', () => {
        const first = 'She took the binding pin out of the box and rolled it between her fingers,';
        const second = 'then she reached up to her ear and carefully removed the module concealed behind her hair.';
        const data = passageInput(input.findings, { current: first + ' ' + second + '\n' + 'x'.repeat(400) });
        expect(verifyPassages(data, response('C1.2', 'C1.1'))![key].map(r => r.quote)).toEqual([first, second]);
        expect(passageRequest(data).userInput).not.toContain('xxxx');
    });
    it('omits findings whose scene has no searchable prose instead of mismatching a neighbor prefix', () => {
        const points = passageFindings(pulseLinesFrom({
            currentSceneAnalysis: ['Pin + / Notice the pin.'],
            nextSceneAnalysis: ['Beep + / Module beeped.']
        }));
        const data = passageInput(points, {
            current: '# Chapter 1\n<!-- comment only -->\n%%hidden%%',
            next: 'The module beeped in the corridor.'
        });
        expect(data.scenes.map(s => s.scene)).toEqual(['next']);
        expect(data.findings.map(f => f.scene)).toEqual(['next']);
        expect(passageRequest(data).userInput).not.toContain('Notice the pin.');
    });
    it('preserves valid links on other findings when a comparison returns NONE with a stray companion ID', () => {
        const points = passageFindings(pulseLinesFrom({
            currentSceneAnalysis: ['Pin + / Notice the pin.', 'Continuity - / Compare pin and module.']
        }));
        const data = passageInput(points, { previous, current });
        const links = verifyPassages(data, JSON.stringify({ F1: 'C2', F2: 'NONE', F2b: 'P1' }));
        expect(links).toMatchObject({ [points[0].key]: [{ quote: second }] });
        expect(links).not.toHaveProperty(points[1].key);
    });
});
