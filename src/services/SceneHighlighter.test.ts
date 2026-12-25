import { expect, it, vi } from 'vitest';
import { clearExternalSpotlight, SceneHighlighter } from './SceneHighlighter';
import type RadialTimelinePlugin from '../main';

function wheel(mode: string) {
    const classes = () => {
        const names = new Set<string>();
        return { add: (name: string) => names.add(name), remove: (name: string) => names.delete(name),
            contains: (name: string) => names.has(name) };
    };
    const cell = { classList: classes(), id: 'scene' };
    const title = { classList: classes() };
    const other = { classList: classes() };
    const group = { ownerDocument: { defaultView: null },
        querySelector: (query: string) => query === '.rt-scene-path' ? cell : title };
    const scan = vi.fn((query: string) => query.startsWith('.rt-scene-group') ? [group] : [cell, title, other]);
    const svg = { classList: classes(), getAttribute: () => mode, querySelectorAll: scan,
        querySelector: () => null } as unknown as SVGSVGElement; // SAFE: only spotlight DOM calls are used
    return { svg, cell, title, other, scan };
}

it('hands off the Timetable spotlight once on the wheel taking over', () => {
    const here = wheel('narrative'), there = wheel('chronologue');
    const plugin = { getTimelineViews: () => [here, there].map(({ svg }) => ({
        contentEl: { querySelector: () => svg },
    })) } as unknown as RadialTimelinePlugin; // SAFE: only timeline discovery is used
    new SceneHighlighter(plugin).spotlight('scene.md');
    expect(here.title.classList.contains('rt-selected')).toBe(true);
    expect(here.other.classList.contains('rt-non-selected')).toBe(true);
    expect(clearExternalSpotlight(here.svg)).toBe(true);
    expect(here.svg.classList.contains('ert-scene-spotlight')).toBe(false);
    expect(here.cell.classList.contains('rt-selected')).toBe(false);
    expect(here.title.classList.contains('rt-selected')).toBe(false);
    expect(here.other.classList.contains('rt-non-selected')).toBe(false);
    expect(there.svg.classList.contains('ert-scene-spotlight')).toBe(true);
    here.scan.mockClear();
    expect(clearExternalSpotlight(here.svg)).toBe(false);
    expect(here.scan).not.toHaveBeenCalled();
});

it('leaves Gossamer muting in place', () => {
    const { svg, other } = wheel('gossamer');
    svg.classList.add('ert-scene-spotlight');
    other.classList.add('rt-non-selected');
    clearExternalSpotlight(svg);
    expect(other.classList.contains('rt-non-selected')).toBe(true);
});
