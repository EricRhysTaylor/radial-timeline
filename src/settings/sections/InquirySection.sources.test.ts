/**
 * Settings → Inquiry scans the vault for classes on every draw of Settings.
 * It used to save the result every time, with a new scan time, so every draw
 * rewrote data.json (and Obsidian could then draw Settings again). It now
 * saves only what the scan found that is new.
 */

import { describe, expect, it } from 'vitest';
import type { InquirySourcesSettings } from '../../types/settings';
import { inquirySourcesContent } from './InquirySection';

const saved: InquirySourcesSettings = {
    preset: 'default',
    scanRoots: ['Characters'],
    bookInclusion: {},
    classScope: ['/'],
    classes: [{ className: 'scene', enabled: true, bookScope: 'full', sagaScope: 'summary', referenceScope: 'excluded' }],
    classCounts: { scene: 15, character: 6 },
    resolvedScanRoots: ['Characters'],
    lastScanAt: '2026-12-06T20:00:00.000Z'
} as InquirySourcesSettings;

describe('Inquiry sources: a scan that found nothing new', () => {
    it('reads the same with a new scan time and keys in another order', () => {
        const rescanned = {
            lastScanAt: '2026-12-06T21:00:00.000Z',
            resolvedScanRoots: ['Characters'],
            classCounts: { character: 6, scene: 15 },
            classes: saved.classes,
            classScope: ['/'],
            bookInclusion: {},
            scanRoots: ['Characters'],
            preset: 'default'
        } as InquirySourcesSettings;
        expect(inquirySourcesContent(rescanned)).toBe(inquirySourcesContent(saved));
    });

    it('reads differently when the scan found a new class, a new count, or the author changed a class', () => {
        expect(inquirySourcesContent({ ...saved, classCounts: { scene: 15, character: 7 } })).not.toBe(inquirySourcesContent(saved));
        expect(inquirySourcesContent({ ...saved, classes: [...saved.classes, { ...saved.classes[0], className: 'place' }] }))
            .not.toBe(inquirySourcesContent(saved));
        expect(inquirySourcesContent({ ...saved, classes: [{ ...saved.classes[0], enabled: false }] })).not.toBe(inquirySourcesContent(saved));
        expect(inquirySourcesContent(undefined)).not.toBe(inquirySourcesContent(saved));
    });
});
