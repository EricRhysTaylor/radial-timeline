import { describe, expect, it } from 'vitest';
import { pulseHighlight, pulseProse } from '../services/pulsePassage';
import { passageFindings, passageInput, passageRequest, pulseLinesFrom, verifyPassages } from './passageLookup';

const finding = 'Continuity - / Compare the pin and the module.';
const lines = pulseLinesFrom({ currentSceneAnalysis: ['2 B / Tighten prose.', finding] });
const previous = 'She found the binding pin at his hip.';
const current = '---\r\nprivate: secret\r\n---\r\n🌙 %%private%%Then she took the module from his ear.\r\n' +
    '<!-- private -->\r\n~~~editorialist-review\r\nprivate\r\n~~~\r\nHe stared.';
const input = passageInput(passageFindings(lines), { previous, current });
const first = { scene: 'previous', paragraph: 'P1', quote: 'the binding pin at his hip' };
const second = { scene: 'current', paragraph: 'C2', quote: 'the module from his ear' };
const key = input.findings[0].key;
const response = (passages: unknown[], id = 'F1') => JSON.stringify({ links: [{ finding: id, passages }] });

describe('separate passage request', () => {
    it('sends only ungraded findings and clean spans with temporary IDs and no offsets', () => {
        const request = passageRequest(input);
        expect(request).toMatchObject({ feature: 'PulseAnalysis', task: 'PulsePassageLookup', bypassRoleTemplate: true });
        expect(request.userInput).not.toMatch(/secret|private|Tighten prose|start|\.md|context/);
        expect(request.userInput).toContain(finding);
        expect(input.scenes[1].paragraphs.map(p => p.text)).toEqual(['🌙', 'Then she took the module from his ear.', 'He stared.']);
        expect(lines.currentSceneAnalysis).toEqual(['2 B / Tighten prose.', finding]);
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
        expect(verifyPassages(input, response([]))).toEqual({ [key]: [] });
    });
    it('sorts a comparison by the original run and survives inserted paragraphs', () => {
        const refs = verifyPassages(input, response([second, first]))![key];
        expect(refs.map(ref => ref.quote)).toEqual([first.quote, second.quote]);
        const moved = current.replace('🌙', 'Inserted text.\r\n🌙');
        expect(pulseHighlight(moved, second.quote, refs[1].context)?.target?.[0]).toBe(moved.indexOf(second.quote));
        expect(pulseHighlight(moved.replace('Then she', 'Once he'), second.quote, refs[1].context)).toBeUndefined();
    });
    it('rejects unknown IDs, extra properties, missing results, invalid JSON and conflicting assignments', () => {
        for (const invalid of ['invalid', '{}', '{"links":[]}', response([], 'F0'), response([first, second, first]),
            response([{ ...first, scene: 'next' }]), response([{ ...first, paragraph: 'C2' }]),
            response([{ ...first, path: 'secret.md' }]), response([{ ...first, quote: 1 }])]) {
            expect(verifyPassages(input, invalid)).toBeUndefined();
        }
        const two = passageInput(passageFindings(pulseLinesFrom({ currentSceneAnalysis: [finding, finding] })), { previous });
        expect(verifyPassages(two, JSON.stringify({ links: Array(2).fill({ finding: 'F1', passages: [first] }) }))).toBeUndefined();
    });
    it('keeps a verified companion and rejects repeated or overlapping spans', () => {
        for (const bad of ['a fabricated passage', 'the', 'x'.repeat(161), '     ']) {
            expect(verifyPassages(input, response([first, { ...second, quote: bad }]))![key]).toHaveLength(1);
        }
        expect(verifyPassages(input, response([first, first]))![key]).toHaveLength(1);
        const repeated = passageInput(input.findings, { previous: previous + '\n' + previous });
        expect(verifyPassages(repeated, response([first]))).toEqual({});
    });
});
