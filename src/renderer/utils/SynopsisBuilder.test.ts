import { describe, expect, it } from 'vitest';
import { sceneFields } from '../../synopsis/sceneDetails';
import type { RadialTimelineSettings, TimelineItem } from '../../types';

describe('beat description', () => {
    it('keeps author prose above unindexed Purpose without interpreting tags', () => {
        const beat = { itemType: 'Beat', Purpose: 'A & B < C', 'In This Book': 'The crossing' } as TimelineItem;
        const rows = sceneFields(beat, {} as RadialTimelineSettings);
        expect(rows.map(row => [row.text, row.searchable])).toEqual([['The crossing', true], ['A & B < C', false]]);
        delete beat['In This Book'];
        expect(sceneFields(beat, {} as RadialTimelineSettings)[0].text).toBe('A & B < C');
    });
});
