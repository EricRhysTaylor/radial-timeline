import { describe, expect, it, vi } from 'vitest';
import type { TimelineItem } from '../../types';
import { handleDominantSubplotSelection } from './DominantSubplotHandler';

describe('Opening a scene on a wheel with All Scenes', () => {
    it('only saves a changed choice made on a subplot ring', async () => {
        const element = (attrs: Record<string, string>) => ({
            getAttribute: (key: string) => attrs[key] ?? null
        }) as unknown as Element; // SAFE: only the rendered ring metadata is read.
        const labels = ['Main Plot', 'Letters'].map((name, i) => element({
            'data-ring': String(1 - i), 'data-subplot-index': String(i), 'data-subplot-name': name
        }));
        const svg = { querySelectorAll: () => labels } as unknown as SVGSVGElement;
        const scenes = ['Main Plot', 'Letters'].map(subplot => ({ path: 'a.md', subplot })) as TimelineItem[];
        const saveSettings = vi.fn(async () => {});
        const plugin = { settings: { dominantSubplots: {} }, saveSettings };
        const click = (ring: string) => handleDominantSubplotSelection({ plugin }, element({
            'data-ring': ring, 'data-subplot-index': '1', 'data-path': 'a.md'
        }), svg, scenes);
        await click('1');
        expect(saveSettings).not.toHaveBeenCalled();
        expect(plugin.settings.dominantSubplots).toEqual({});
        await click('0');
        expect(plugin.settings.dominantSubplots).toEqual({ 'a.md': 'Letters' });
        await click('0');
        expect(saveSettings).toHaveBeenCalledTimes(1);
    });
});
