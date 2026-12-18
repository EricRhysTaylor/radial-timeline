import { describe, expect, it } from 'vitest';
import { canvasChanges, carryCanvasEdits } from './storyMapProvenance';

describe('Story map updates', () => {
    const card = Object.freeze({ id: 'a', type: 'text', text: 'Keep this', x: 0, y: 0 });

    it('carries a card at the origin from a map without edges and preserves the original', () => {
        const current = { nodes: [card] };
        expect(canvasChanges({}, current)).toMatchObject({ addedNodes: 1, addedEdges: 0 });
        const result = carryCanvasEdits({}, current, {});
        expect(result.data.nodes).toEqual([{ ...card, x: 180 }]);
        expect(current.nodes[0].x).toBe(0);
    });

    it('stops before copying cards with unusable positions or a malformed collection', () => {
        const current = { nodes: [card] };
        expect(() => carryCanvasEdits({}, { nodes: [{ ...card, y: NaN }] }, {})).toThrow('invalid coordinates');
        expect(() => carryCanvasEdits({}, current, { nodes: [{ ...card, id: 'b', width: 'bad' }] })).toThrow('invalid Canvas');
        expect(() => canvasChanges({}, JSON.parse('{"edges":false}'))).toThrow('Invalid Canvas edges');
    });
});
