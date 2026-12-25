import { afterEach, expect, it, vi } from 'vitest';
import { ringSubplotForGroup, type SceneMenuHost } from './SceneContextMenu';

afterEach(() => { vi.unstubAllGlobals(); });

it("reads the clicked ring by its own timeline's mode, not the mode chosen last in another", () => {
    vi.stubGlobal('SVGElement', class {});
    const svg = { querySelectorAll: () => [{ getAttribute: () => '1' }], querySelector: () => ({ getAttribute: () => 'Main Plot' }) };
    const group = { instanceOf: () => true, ownerSVGElement: svg, getAttribute: () => '1' } as unknown as Element; // SAFE: a scene on the outer ring
    const view = (currentMode: string, lastChosen: string) => ({ currentMode, plugin: { settings: { currentMode: lastChosen } } }) as unknown as SceneMenuHost; // SAFE: the two modes are all this reads
    // Progress shows Main Plot alone on its outer ring; Narrative shows every scene there.
    expect(ringSubplotForGroup(view('progress', 'narrative'), group)).toBe('Main Plot');
    expect(ringSubplotForGroup(view('narrative', 'progress'), group)).toBeNull();
});
