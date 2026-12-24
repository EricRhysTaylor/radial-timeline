import { expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import { sceneKey } from '../../utils/sceneHelpers';
import { renderChronologueTimelineArc } from './ChronologueTimeline';

it('draws a duration arc for every scene, however thin its slice', () => {
    // Chronologue's time scale can give a scene a slice under four pixels.
    for (const count of [100, 1000, 3000]) {
        const slice = 2 * Math.PI / count;
        const scenes = Array.from({ length: count }, (_, i) => ({
            title: `${i + 1} Scene`, path: `Book/${i + 1}.md`, Duration: '2 hours', when: new Date(2026, 0, 1, i * 5),
        } as unknown as TimelineItem)); // SAFE: the arc reads only these fields
        const positions = new Map(scenes.map((scene, i) => [sceneKey(scene), { startAngle: i * slice, endAngle: (i + 1) * slice }]));
        const svg = renderChronologueTimelineArc(scenes, 750, positions);
        expect(svg.match(/class="rt-duration-arc/g)).toHaveLength(count);
    }
});
