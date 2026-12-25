import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TimelineItem } from '../../types';
import type { PluginRendererFacade } from '../../utils/sceneHelpers';
import { getFillForScene, isPulseHeatmapOn, PULSE_GRADE_FILLS, PULSE_UNGRADED_FILL } from './SceneFill';
import { updateSceneFills } from '../dom/SceneDOMUpdater';

/*
 * Narrative heatmap (Reader Feedback Wave 1, piece D): with the Heatmap chip
 * on, a scene wedge wears its Pulse grade instead of its status and subplot
 * colours. Off, nothing changes. The colours are the plugin's CSS variables,
 * the same ones the scene number uses.
 */

const STAGES = { Zero: '#9E70CF', Author: '#5E85CF', House: '#DA7847', Press: '#6FB971' };
const subplotColor = () => 'var(--rt-subplot-colors-0)';

function scene(analysis: string | undefined, extra: Partial<TimelineItem> = {}): TimelineItem {
    return {
        title: '8 Netherfield Dinner',
        path: 'Book/8 Netherfield Dinner.md',
        subplot: 'Main Plot',
        status: 'Complete',
        'Publish Stage': 'Author',
        currentSceneAnalysis: analysis,
        ...extra,
    } as TimelineItem;
}

/** Narrative mode's own call: outer ring, subplot colours forced. */
function narrativeFill(item: TimelineItem, heatmap: boolean): string {
    return getFillForScene(item, STAGES, subplotColor, true, true, false, heatmap);
}

describe('Narrative heatmap: Pulse grade → wedge fill', () => {
    it.each([
        ['8 A / Netherfield dinner lands', PULSE_GRADE_FILLS.A],
        ['- 8 B / Pace sags after the toast', PULSE_GRADE_FILLS.B],
        ['8 c / The letter arrives too early', PULSE_GRADE_FILLS.C],
    ])('fills a scene graded "%s" with %s', (analysis, fill) => {
        expect(narrativeFill(scene(analysis), true)).toBe(fill);
    });

    it('fills a scene with no grade with the quiet gray', () => {
        expect(narrativeFill(scene(undefined), true)).toBe(PULSE_UNGRADED_FILL);
        expect(narrativeFill(scene('Needs a second pass'), true)).toBe(PULSE_UNGRADED_FILL);
    });

    it('leaves beat notes as they are', () => {
        const beat = scene('8 A / ignored', { itemType: 'Beat', title: 'Midpoint' });
        expect(narrativeFill(beat, true)).toBe(narrativeFill(beat, false));
    });

    it('off, a graded scene keeps its subplot colour', () => {
        expect(narrativeFill(scene('8 A / Netherfield dinner lands'), false)).toBe('var(--rt-subplot-colors-0)');
    });

    it('is on only in Narrative mode, and only when chosen', () => {
        expect(isPulseHeatmapOn('narrative', { pulseHeatmap: true })).toBe(true);
        expect(isPulseHeatmapOn('narrative', { pulseHeatmap: false })).toBe(false);
        expect(isPulseHeatmapOn('narrative', {})).toBe(false);
        expect(isPulseHeatmapOn('chronologue', { pulseHeatmap: true })).toBe(false);
        expect(isPulseHeatmapOn('progress', { pulseHeatmap: true })).toBe(false);
    });
});

describe('Narrative heatmap: the quick redraw after an edit', () => {
    /** The one wedge the quick redraw touches, with just the DOM calls it makes. */
    function wedgeSvg() {
        const attrs = new Map<string, string>([['fill', 'var(--rt-subplot-colors-0)']]);
        const arc = { getAttribute: (k: string) => attrs.get(k) ?? null, setAttribute: (k: string, v: string) => attrs.set(k, v) };
        const title = { setAttribute: (k: string, v: string) => attrs.set('title-' + k, v) };
        const group = {
            querySelector: (sel: string) => sel === '.rt-scene-title' ? title : arc,
            getAttribute: (key: string) => {
                if (key === 'data-path') return encodeURIComponent('Book/8 Netherfield Dinner.md');
                return key === 'data-subplot-color' ? 'var(--rt-subplot-colors-0)' : null;
            }
        };
        const svg = { querySelectorAll: (sel: string) => (sel.startsWith('.rt-scene-group') ? [group] : []), ownerDocument: undefined };
        return { svg: svg as unknown as SVGSVGElement, ink: () => attrs.get('title-color'), fill: () => attrs.get('fill') }; // SAFE: stub carries only what updateSceneFills reads
    }

    it('updates the title and background together when a stage changes', () => {
        const { svg, ink, fill } = wedgeSvg();
        const settings = { currentMode: 'progress', publishStageColors: { ...STAGES, Author: '#14214e' } };
        const plugin = { settings } as unknown as PluginRendererFacade; // SAFE: the quick redraw reads only settings
        const notes = [scene(undefined)];
        updateSceneFills(svg, plugin, notes, 'progress');
        expect([fill(), ink()]).toEqual(['#14214e', 'var(--ert-color-white)']);
        settings.publishStageColors.Author = '#f9e784';
        updateSceneFills(svg, plugin, notes, 'progress');
        expect([fill(), ink()]).toEqual(['#f9e784', 'var(--ert-color-near-black)']);
    });

    it.each([
        [true, PULSE_GRADE_FILLS.B],
        [false, 'var(--rt-subplot-colors-0)'],
    ])('a status edit with the heatmap %s leaves the wedge at %s', (heatmap, fill) => {
        const { svg, fill: currentFill } = wedgeSvg();
        const plugin = { settings: { currentMode: 'narrative', pulseHeatmap: heatmap, publishStageColors: STAGES } } as unknown as PluginRendererFacade; // SAFE: the quick redraw reads only these settings
        updateSceneFills(svg, plugin, [scene('8 B / Pace sags', { status: 'Working' })], 'narrative');
        expect(currentFill()).toBe(fill);
    });

    it.each([
        ['narrative', 'chronologue', PULSE_GRADE_FILLS.B],
        ['chronologue', 'narrative', 'var(--rt-subplot-colors-0)'],
    ])('follows its own timeline, in %s, when another was last put in %s', (own, lastChosen, fill) => {
        const { svg, fill: currentFill } = wedgeSvg();
        const plugin = { settings: { currentMode: lastChosen, pulseHeatmap: true, publishStageColors: STAGES } } as unknown as PluginRendererFacade; // SAFE: the quick redraw reads only these settings
        updateSceneFills(svg, plugin, [scene('8 B / Pace sags')], own);
        expect(currentFill()).toBe(fill);
    });
});

describe('the Heatmap button when the settings cannot be saved', () => {
    it('goes back to the saved choice and still redraws, so button and wheel agree', () => {
        const view = readFileSync(resolve(process.cwd(), 'src/view/TimeLineView.ts'), 'utf8');
        const body = view.slice(view.indexOf('private async setPulseHeatmap'), view.indexOf('public showNarrativeSubNav'));
        expect(body).toMatch(/catch \{[\s\S]*this\.plugin\.settings\.pulseHeatmap = !on;[\s\S]*\} finally \{[\s\S]*this\.syncHeatmapChip\(\);[\s\S]*refreshTimeline\(\)/);
    });
});
