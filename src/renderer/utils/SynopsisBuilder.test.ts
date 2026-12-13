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

it('shows a backdrop’s shared Context and synopsis once and keeps the text searchable', () => {
    const backdrop = { itemType: 'Backdrop', Context: 'A visit', synopsis: 'A visit' } as TimelineItem;
    const settings = { hoverMetadataFields: [{ key: 'Context', label: 'Context', enabled: true, icon: 'map' }] } as RadialTimelineSettings;
    const rows = sceneFields(backdrop, settings);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ text: 'A visit', searchable: true });
});
