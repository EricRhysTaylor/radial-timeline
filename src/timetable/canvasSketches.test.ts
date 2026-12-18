import { describe, expect, it } from 'vitest';
import { canvasEdges, canvasNodes, canvasTextCards, linkSketches, sketchTitle } from './canvasSketches';

describe('Canvas sketches', () => {
    it('reads missing collections without mutating a partial Canvas and rejects malformed collections', () => {
        const data = Object.freeze({});
        expect(canvasNodes(data)).toEqual([]);
        expect(canvasEdges(data)).toEqual([]);
        expect(() => canvasNodes(JSON.parse('{"nodes":false}'))).toThrow('Invalid Canvas nodes');
        expect(() => canvasEdges(JSON.parse('{"edges":"unexpected"}'))).toThrow('Invalid Canvas edges');
    });

    it('offers only nonempty text cards and makes a safe name from the first line', () => {
        const nodes = [
            { id: 'a', type: 'text', text: '# A / new scene\n\nBody' },
            { id: 'b', type: 'text', text: '  ' },
            { id: 'c', type: 'file', file: 'scene.md' },
            { id: 'acportal||portal||remote', type: 'text', text: 'Another canvas' },
            { id: 'act', type: 'text', text: '# Act 1' },
            { id: 'act2', type: 'text', text: 'Act 2 · 1–5\nLines show narrative order within each subplot.' },
        ];
        expect(canvasTextCards({ nodes }).map(node => node.id)).toEqual(['a']);
        expect(sketchTitle(nodes[0].text!)).toBe('A new scene');
    });

    it('links selected cards without changing positions, edges, or unrelated nodes', () => {
        const original = { nodes: [
            { id: 'a', type: 'text', text: 'Original', x: 20, y: 30, color: '1', extension: true },
            { id: 'b', type: 'text', text: 'Another' },
        ], edges: [{ id: 'edge', fromNode: 'a', toNode: 'b' }] };
        const result = linkSketches(original, new Map([['a', { id: 'new-a', path: 'Book/Original.md' }]]));
        expect(result.nodes?.[0]).toEqual({ id: 'new-a', type: 'file', file: 'Book/Original.md', x: 20, y: 30, color: '1', extension: true });
        expect(result.nodes?.[1]).toEqual(original.nodes[1]);
        expect(result.edges).toEqual([{ id: 'edge', fromNode: 'new-a', toNode: 'b' }]);
        expect(original.nodes[0].text).toBe('Original');
    });
});
