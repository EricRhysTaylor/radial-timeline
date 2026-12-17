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
        expect(verifyPassages(data, response('C3'))![key][0].quote).toEqual(sentence);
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
        expect(verifyPassages(data, '{"F1":"C2"}')![points[0].key][0].quote).toBe(sentence);
        expect(passageInput(points, { current: body + '\nAnother crystal module.' }).findings[0].clue).toBeUndefined();
    });
    it('keeps a long-sentence highlight contiguous and centered on distinctive evidence', () => {
        const body = 'Élodie 🌙 ' + 'walked slowly '.repeat(28) + 'module ' + 'on the road '.repeat(26) + 'home.';
        const data = passageInput(input.findings, { current: body });
        const { quote, context } = verifyPassages(data, response('C1'))![key][0];
        expect(quote.length).toBeLessThanOrEqual(160);
        expect(quote).toContain(' module ');
        expect(body).toContain(quote);
        expect(pulseHighlight(body, quote, context)?.target).toEqual([body.indexOf(quote), body.indexOf(quote) + quote.length]);
    });
});
