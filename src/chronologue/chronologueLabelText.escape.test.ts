import { describe, expect, it, vi } from 'vitest';
import * as obsidian from 'obsidian';
import type { ChronologueLabel } from '../renderer/utils/Chronologue';

// A time word with characters SVG must escape, to see how often they are escaped.
vi.mock('../i18n', async importOriginal => {
    const original = await importOriginal<typeof import('../i18n')>();
    return { ...original, t: (key: string, vars?: Record<string, unknown>) => key === 'ui.date.noon' ? 'Noon & "high"' : original.t(key, vars as never) };
});

// Code fixes 2026-11-18 (CODEFIX-2026-11-18): Chronologue labels were escaped here and again by the renderer, so a
// character such as & showed as &amp;.
describe('Chronologue label text', () => {
    it('is plain text; the renderer escapes it once', async () => {
        vi.spyOn(obsidian, 'getLanguage').mockReturnValue('en');
        const { contextualChronologueLabels } = await import('./chronologueLabelText');
        const label = (date: Date, extra: Partial<ChronologueLabel> = {}): ChronologueLabel => ({
            name: '', shortName: '', angle: 0, isMajor: true, earthDate: date.toISOString(), precision: 'time', ...extra,
        });
        const out = contextualChronologueLabels([label(new Date(1812, 11, 31, 10), { isFirst: true }), label(new Date(1812, 11, 31, 12))]);
        expect(out[1].name).toBe('Noon & "high"');
        // Run twice over, as the fitting pass does, it stays the same.
        expect(contextualChronologueLabels(out)[1].name).toBe('Noon & "high"');
    });
});
