import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../settings/defaults';
import type { TimelineItem } from '../../types';
import { computeAprLayout } from './aprLayout';
import { createAprSVG } from './AprRenderer';
import { getExportPreset } from './aprPresets';
import { statusLooks } from '../utils/statusLook';

describe('APR renderer', () => {
    it('paints scenes with the status patterns and colors, from the picture’s own tiles', () => {
        const scenes = [
            { title: 'Done', status: 'Complete', 'Publish Stage': 'Author', act: 1, actNumber: 1, subplot: 'Main Plot' },
            { title: 'Late', status: 'Todo', due: '2001-01-01', 'Publish Stage': 'Zero', act: 1, actNumber: 1, subplot: 'Main Plot' },
        ] as TimelineItem[];
        const { svgString } = createAprSVG(scenes, {
            size: 'large', bookTitle: 'Book', progressPercent: 50, stageColors: DEFAULT_SETTINGS.publishStageColors, publishStageLabel: 'Author', portableSvg: true,
            looks: statusLooks({ statusPatterns: { Completed: 'signal' }, statusColors: { Due: '#101010' } }),
        });
        const id = /<path [^>]*fill="url\(#(apr-[a-z0-9]+-plaidCompletedAuthor)\)"/.exec(svgString)?.[1];
        expect(svgString).toContain(`<pattern id="${id}"`);
        expect(svgString).toMatch(/<path [^>]*fill="#101010"/);
        expect(svgString).not.toContain('var(--rt-color');
    });

    it('publishes only the tiles the picture shows', () => {
        const scenes = [{ title: 'Done', status: 'Complete', 'Publish Stage': 'Author', act: 1, actNumber: 1, subplot: 'Main Plot' }] as TimelineItem[];
        const tiles = (showScenes: boolean) => createAprSVG(scenes, {
            size: 'large', bookTitle: 'Book', progressPercent: 50, showScenes, stageColors: DEFAULT_SETTINGS.publishStageColors, publishStageLabel: 'Author', portableSvg: true,
            looks: statusLooks({ statusPatterns: { Completed: 'signal', Due: 'polka-dots' } }),
        }).svgString.match(/plaid\w+(?="[^>]*patternUnits)/g);
        expect(tiles(true)).toEqual(['plaidCompletedAuthor']);
        expect(tiles(false)).toBeNull();
    });

    it('renders Ring-stage export outer border at the same thickness as the inner stage ring', () => {
        const exportPreset = getExportPreset('large', 'standard');
        const layout = computeAprLayout(exportPreset);
        const scenes: TimelineItem[] = [
            {
                title: 'Working Scene',
                status: 'Working',
                'Publish Stage': 'Author',
                act: 1,
                actNumber: 1,
                subplot: 'Main Plot',
            } as TimelineItem,
        ];

        const { svgString } = createAprSVG(scenes, {
            size: 'large',
            exportPreset,
            bookTitle: 'Book',
            progressPercent: 25,
            showScenes: false,
            showProgressPercent: false,
            showBranding: false,
            stageColors: DEFAULT_SETTINGS.publishStageColors,
            publishStageLabel: 'Author',
            portableSvg: true,
        });

        const outerBorder = svgString.match(new RegExp(`<circle cx="0" cy="0" r="${layout.ringOuterR}"[^>]*stroke-width="([^"]+)"`));
        const innerStageRing = svgString.match(new RegExp(`<circle cx="0" cy="0" r="${layout.ringInnerR}" fill="[^"]+" stroke="[^"]+" stroke-width="([^"]+)"`));

        expect(outerBorder?.[1]).toBe(String(layout.strokes.centerRing));
        expect(innerStageRing?.[1]).toBe(String(layout.strokes.centerRing));
    });

    it('shows the center percentage as the number alone, with no % glyph behind it', () => {
        const exportPreset = getExportPreset('large', 'standard');
        const scenes = [{ title: 'Scene', status: 'Completed', 'Publish Stage': 'Author', act: 1, actNumber: 1, subplot: 'Main Plot' } as TimelineItem];
        const { svgString } = createAprSVG(scenes, {
            size: 'large',
            exportPreset,
            bookTitle: 'Book',
            progressPercent: 96,
            showScenes: false,
            showProgressPercent: true,
            showBranding: false,
            stageColors: DEFAULT_SETTINGS.publishStageColors,
            publishStageLabel: 'Author',
            portableSvg: true,
        });

        const center = svgString.match(/<g class="apr-center-percent"[\s\S]*?<\/g>/)?.[0] ?? '';
        expect(center.match(/<text/g)).toHaveLength(1);
        expect(center).toContain('96');
        expect(center).not.toContain('%');
        expect(svgString).not.toContain('--apr-percent-symbol-color');
    });

    it('links the RT logo attribution through the counted rt-apr-logo redirect', () => {
        const exportPreset = getExportPreset('large', 'standard');
        const scenes = [{ title: 'Scene', status: 'Completed', 'Publish Stage': 'Author', act: 1, actNumber: 1, subplot: 'Main Plot' } as TimelineItem];
        const { svgString } = createAprSVG(scenes, {
            size: 'large',
            exportPreset,
            bookTitle: 'Book',
            progressPercent: 50,
            showScenes: false,
            showProgressPercent: false,
            showBranding: false,
            showRtAttribution: true,
            stageColors: DEFAULT_SETTINGS.publishStageColors,
            publishStageLabel: 'Author',
            portableSvg: true,
        });

        const attribution = svgString.match(/<a href="([^"]+)"[^>]*class="apr-rt-attribution"/);
        expect(attribution?.[1]).toBe('https://community.radialtimeline.com/go/rt-apr-logo');
    });
});
