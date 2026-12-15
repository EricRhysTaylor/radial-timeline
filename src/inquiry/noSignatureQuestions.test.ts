import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Every Inquiry question is the same kind (Eric, 2026-12-15): there are no
 * free questions and bonus Pro "signature" questions. The Inquiry view draws
 * every question number alike, so nothing may mark slots 5–9 apart again.
 */
describe('Inquiry draws every question alike', () => {
    const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

    it('gives no question button a signature class or a magenta number', () => {
        expect(read('src/inquiry/components/InquiryGlyph.ts')).not.toMatch(/is-signature|tier/);
        expect(read('src/styles/inquiry.css')).not.toMatch(/is-signature|muted-signature/);
    });

    it('no longer splits a zone into core slots 1–4 and signature slots 5–9', () => {
        expect(read('src/inquiry/InquiryView.ts')).not.toMatch(/'signature'|resolveSlotTier/);
        expect(read('src/settings/sections/inquiry/questionLibrary.ts')).not.toMatch(/INNER_RING_SLOTS|ringLegend|ringDivider/);
    });
});
